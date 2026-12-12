"""Business rules for the personal-debt ledger, independent of finance accounts."""

import hashlib
import json
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.finance_errors import FinanceConflict, FinanceNotFound, FinanceValidationError
from app.database.models.debt import Debt, DebtPayment
from app.database.repositories.debts import DebtRepository
from app.schemas.debt import DebtCreate, DebtPaymentCreate, DebtUpdate


class DebtService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.repository = DebtRepository(session)

    @staticmethod
    def status(amount: Decimal, paid: Decimal) -> str:
        if paid >= amount:
            return "settled"
        return "partially_settled" if paid > 0 else "open"

    @classmethod
    def response_data(cls, debt: Debt, paid: Decimal) -> dict:
        return {
            "id": debt.id,
            "person_name": debt.person_name,
            "direction": debt.direction,
            "amount": debt.amount,
            "paid_amount": paid,
            "remaining_amount": debt.amount - paid,
            "currency": debt.currency,
            "debt_date": debt.debt_date,
            "due_date": debt.due_date,
            "description": debt.description,
            "notes": debt.notes,
            "status": cls.status(debt.amount, paid),
            "is_archived": debt.is_archived,
            "created_at": debt.created_at,
            "updated_at": debt.updated_at,
        }

    async def list_debts(
        self,
        *,
        direction: str | None,
        status_filter: str | None,
        include_archived: bool,
        person: str | None,
        due_before,
        due_after,
        limit: int,
        offset: int,
    ) -> tuple[list[dict], int]:
        rows, total = await self.repository.list_debts(
            self.user_id,
            direction=direction,
            status_filter=status_filter,
            include_archived=include_archived,
            person=person,
            due_before=due_before,
            due_after=due_after,
            limit=limit,
            offset=offset,
        )
        return [self.response_data(debt, paid) for debt, paid in rows], total

    async def create_debt(
        self, payload: DebtCreate, *, default_currency: str
    ) -> tuple[Debt, Decimal]:
        currency = (payload.currency or default_currency).strip().upper()
        if len(currency) != 3 or not currency.isascii() or not currency.isalpha():
            raise FinanceValidationError("The user's default currency is invalid.")
        debt = Debt(
            id=uuid4(),
            user_id=self.user_id,
            person_name=payload.person_name,
            direction=payload.direction,
            amount=payload.amount,
            currency=currency,
            debt_date=payload.debt_date,
            due_date=payload.due_date,
            description=payload.description,
            notes=payload.notes,
        )
        self.session.add(debt)
        await self.session.commit()
        await self.session.refresh(debt)
        return debt, Decimal("0.00")

    async def debt(self, debt_id: UUID) -> tuple[Debt, Decimal, list[DebtPayment]]:
        debt = await self.repository.debt(self.user_id, debt_id)
        if debt is None:
            raise FinanceNotFound("Debt")
        paid = await self.repository.paid_amount(self.user_id, debt.id)
        payments = await self.repository.payments(self.user_id, debt.id)
        return debt, paid, payments

    async def delete_debt(self, debt_id: UUID) -> None:
        debt = await self.repository.debt(self.user_id, debt_id, for_update=True)
        if debt is None:
            raise FinanceNotFound("Debt")
        await self.session.execute(
            delete(DebtPayment).where(
                DebtPayment.user_id == self.user_id,
                DebtPayment.debt_id == debt.id,
            )
        )
        await self.session.delete(debt)
        await self.session.commit()

    async def update_debt(self, debt_id: UUID, payload: DebtUpdate) -> tuple[Debt, Decimal]:
        debt = await self.repository.debt(self.user_id, debt_id, for_update=True)
        if debt is None:
            raise FinanceNotFound("Debt")
        changes = payload.model_dump(exclude_unset=True)
        for required in (
            "person_name",
            "direction",
            "amount",
            "currency",
            "debt_date",
            "is_archived",
        ):
            if required in changes and changes[required] is None:
                raise FinanceValidationError(
                    f"{required.replace('_', ' ').capitalize()} cannot be null."
                )
        paid = await self.repository.paid_amount(self.user_id, debt.id)
        if "amount" in changes and changes["amount"] < paid:
            raise FinanceConflict("The amount cannot be lower than the amount already settled.")
        changing_locked_fields = (
            ("direction" in changes and changes["direction"] != debt.direction)
            or ("currency" in changes and changes["currency"] != debt.currency)
        )
        if changing_locked_fields and await self.repository.has_payments(self.user_id, debt.id):
            raise FinanceConflict(
                "Direction and currency cannot change after a settlement is recorded."
            )
        for field, value in changes.items():
            setattr(debt, field, value)
        await self.session.commit()
        await self.session.refresh(debt)
        return debt, paid

    async def create_payment(
        self, debt_id: UUID, payload: DebtPaymentCreate, *, idempotency_key: str
    ) -> tuple[DebtPayment, Debt, Decimal]:
        debt = await self.repository.debt(self.user_id, debt_id, for_update=True)
        if debt is None:
            raise FinanceNotFound("Debt")
        request_hash = hashlib.sha256(
            json.dumps(
                {
                    "debt_id": str(debt_id),
                    "amount": str(payload.amount),
                    "date": payload.payment_date.isoformat(),
                    "note": payload.note,
                },
                sort_keys=True,
                separators=(",", ":"),
            ).encode()
        ).hexdigest()
        existing = await self.repository.payment_by_idempotency_key(self.user_id, idempotency_key)
        if existing is not None:
            if existing.debt_id == debt_id and existing.request_hash == request_hash:
                if existing.is_voided:
                    raise FinanceConflict(
                        "This idempotency key belongs to a corrected payment. Use a new key."
                    )
                paid = await self.repository.paid_amount(self.user_id, debt_id)
                return existing, debt, paid
            raise FinanceConflict("This idempotency key was already used for a different payment.")
        if debt.is_archived:
            raise FinanceConflict("Restore this debt before recording a settlement.")
        paid_before = await self.repository.paid_amount(self.user_id, debt.id)
        remaining = debt.amount - paid_before
        if payload.amount > remaining:
            raise FinanceConflict("A settlement cannot exceed the remaining debt amount.")
        payment = DebtPayment(
            id=uuid4(),
            user_id=self.user_id,
            debt_id=debt.id,
            amount=payload.amount,
            payment_date=payload.payment_date,
            note=payload.note,
            idempotency_key=idempotency_key,
            request_hash=request_hash,
        )
        self.session.add(payment)
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            existing = await self.repository.payment_by_idempotency_key(
                self.user_id, idempotency_key
            )
            if (
                existing is not None
                and existing.debt_id == debt_id
                and existing.request_hash == request_hash
            ):
                if existing.is_voided:
                    raise FinanceConflict(
                        "This idempotency key belongs to a corrected payment. Use a new key."
                    ) from exc
                debt = await self.repository.debt(self.user_id, debt_id)
                paid = await self.repository.paid_amount(self.user_id, debt_id)
                return existing, debt, paid
            raise FinanceConflict(
                "This payment could not be recorded. Retry with a new idempotency key."
            ) from exc
        await self.session.refresh(payment)
        paid = paid_before + payment.amount
        return payment, debt, paid

    async def delete_payment(
        self, debt_id: UUID, payment_id: UUID
    ) -> tuple[Debt, Decimal, list[DebtPayment]]:
        debt = await self.repository.debt(self.user_id, debt_id, for_update=True)
        if debt is None:
            raise FinanceNotFound("Debt")
        payment = await self.repository.payment(self.user_id, debt_id, payment_id)
        if payment is None or payment.is_voided:
            raise FinanceNotFound("Debt payment")
        payment.is_voided = True
        payment.voided_at = datetime.now(UTC)
        await self.session.commit()
        paid = await self.repository.paid_amount(self.user_id, debt_id)
        payments = await self.repository.payments(self.user_id, debt_id)
        return debt, paid, payments

    async def summary(self) -> list[dict]:
        grouped = await self.repository.summary(self.user_id)
        result: dict[str, dict] = {}
        for currency, direction, amount in grouped:
            result.setdefault(
                currency,
                {"currency": currency, "owed_to_me": Decimal("0.00"), "i_owe": Decimal("0.00")},
            )[direction] = amount
        return list(result.values())
