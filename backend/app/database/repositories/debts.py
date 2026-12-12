"""Owner-scoped persistence for debts and recorded settlements."""

from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.models.debt import Debt, DebtPayment


class DebtRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    @staticmethod
    def _paid_totals(user_id: UUID):
        return (
            select(DebtPayment.debt_id.label("debt_id"), func.sum(DebtPayment.amount).label("paid"))
            .where(DebtPayment.user_id == user_id, DebtPayment.is_voided.is_(False))
            .group_by(DebtPayment.debt_id)
            .subquery()
        )

    async def list_debts(
        self,
        user_id: UUID,
        *,
        direction: str | None,
        status_filter: str | None,
        include_archived: bool,
        person: str | None,
        due_before: date | None,
        due_after: date | None,
        limit: int,
        offset: int,
    ) -> tuple[list[tuple[Debt, Decimal]], int]:
        paid = self._paid_totals(user_id)
        conditions = [Debt.user_id == user_id]
        if not include_archived:
            conditions.append(Debt.is_archived.is_(False))
        if direction is not None:
            conditions.append(Debt.direction == direction)
        if person:
            conditions.append(Debt.person_name.ilike(f"%{person}%"))
        if due_before is not None:
            conditions.append(Debt.due_date <= due_before)
        if due_after is not None:
            conditions.append(Debt.due_date >= due_after)
        if status_filter == "settled":
            conditions.append(func.coalesce(paid.c.paid, 0) >= Debt.amount)
        elif status_filter == "partially_settled":
            conditions.extend(
                (func.coalesce(paid.c.paid, 0) > 0, func.coalesce(paid.c.paid, 0) < Debt.amount)
            )
        elif status_filter == "open":
            conditions.append(func.coalesce(paid.c.paid, 0) == 0)

        count_query = (
            select(func.count(Debt.id))
            .outerjoin(paid, paid.c.debt_id == Debt.id)
            .where(*conditions)
        )
        total = (await self.session.execute(count_query)).scalar_one()
        query = (
            select(Debt, func.coalesce(paid.c.paid, Decimal("0.00")))
            .outerjoin(paid, paid.c.debt_id == Debt.id)
            .where(*conditions)
            .order_by(
                Debt.is_archived,
                Debt.due_date.is_(None),
                Debt.due_date,
                Debt.created_at.desc(),
                Debt.id,
            )
            .limit(limit)
            .offset(offset)
        )
        result = await self.session.execute(query)
        return [(debt, amount_paid) for debt, amount_paid in result.all()], total

    async def debt(self, user_id: UUID, debt_id: UUID, *, for_update: bool = False) -> Debt | None:
        query = select(Debt).where(Debt.id == debt_id, Debt.user_id == user_id)
        if for_update:
            query = query.with_for_update()
        result = await self.session.execute(query)
        return result.scalar_one_or_none()

    async def paid_amount(self, user_id: UUID, debt_id: UUID) -> Decimal:
        result = await self.session.execute(
            select(func.coalesce(func.sum(DebtPayment.amount), 0)).where(
                DebtPayment.user_id == user_id,
                DebtPayment.debt_id == debt_id,
                DebtPayment.is_voided.is_(False),
            )
        )
        return result.scalar_one()

    async def payments(self, user_id: UUID, debt_id: UUID) -> list[DebtPayment]:
        result = await self.session.execute(
            select(DebtPayment)
            .where(DebtPayment.user_id == user_id, DebtPayment.debt_id == debt_id)
            .order_by(
                DebtPayment.payment_date.desc(), DebtPayment.created_at.desc(), DebtPayment.id
            )
        )
        return list(result.scalars())

    async def payment(self, user_id: UUID, debt_id: UUID, payment_id: UUID) -> DebtPayment | None:
        result = await self.session.execute(
            select(DebtPayment).where(
                DebtPayment.user_id == user_id,
                DebtPayment.debt_id == debt_id,
                DebtPayment.id == payment_id,
            )
        )
        return result.scalar_one_or_none()

    async def has_payments(self, user_id: UUID, debt_id: UUID) -> bool:
        result = await self.session.execute(
            select(DebtPayment.id)
            .where(DebtPayment.user_id == user_id, DebtPayment.debt_id == debt_id)
            .limit(1)
        )
        return result.scalar_one_or_none() is not None

    async def payment_by_idempotency_key(self, user_id: UUID, key: str) -> DebtPayment | None:
        result = await self.session.execute(
            select(DebtPayment).where(
                DebtPayment.user_id == user_id, DebtPayment.idempotency_key == key
            )
        )
        return result.scalar_one_or_none()

    async def summary(self, user_id: UUID) -> list[tuple[str, str, Decimal]]:
        paid = (
            select(DebtPayment.debt_id.label("debt_id"), func.sum(DebtPayment.amount).label("paid"))
            .where(DebtPayment.user_id == user_id, DebtPayment.is_voided.is_(False))
            .group_by(DebtPayment.debt_id)
            .subquery()
        )
        result = await self.session.execute(
            select(
                Debt.currency,
                Debt.direction,
                func.sum(Debt.amount - func.coalesce(paid.c.paid, 0)),
            )
            .outerjoin(paid, paid.c.debt_id == Debt.id)
            .where(Debt.user_id == user_id, Debt.is_archived.is_(False))
            .group_by(Debt.currency, Debt.direction)
            .having(func.sum(Debt.amount - func.coalesce(paid.c.paid, 0)) > 0)
            .order_by(Debt.currency, Debt.direction)
        )
        return [(currency, direction, amount) for currency, direction, amount in result.all()]
