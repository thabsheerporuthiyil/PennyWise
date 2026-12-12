"""Finance business workflows with explicit user ownership and ledger rules."""

import hashlib
import json
from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.finance_errors import (
    FinanceConflict,
    FinanceNotFound,
    FinanceValidationError,
)
from app.database.models.finance import Account, Category, Transaction
from app.database.repositories.finance import FinanceRepository
from app.schemas.finance import (
    AccountCreate,
    AccountUpdate,
    CategoryCreate,
    CategoryUpdate,
    TransactionCreate,
    TransactionUpdate,
)


class FinanceService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.repository = FinanceRepository(session)

    async def list_accounts(
        self, *, include_archived: bool, limit: int, offset: int
    ) -> tuple[list[tuple[Account, Decimal]], int]:
        accounts, total = await self.repository.list_accounts(
            self.user_id, include_archived=include_archived, limit=limit, offset=offset
        )
        balances = await self.repository.account_balances(
            self.user_id, [account.id for account in accounts]
        )
        result = [
            (account, account.opening_balance + balances.get(account.id, Decimal("0.00")))
            for account in accounts
        ]
        return result, total

    async def create_account(self, payload: AccountCreate, *, default_currency: str) -> Account:
        currency = (payload.currency or default_currency).strip().upper()
        if len(currency) != 3 or not currency.isascii() or not currency.isalpha():
            raise FinanceValidationError("The user's default currency is invalid.")
        account = Account(
            id=uuid4(),
            user_id=self.user_id,
            name=payload.name,
            account_type=payload.account_type,
            currency=currency,
            opening_balance=payload.opening_balance,
        )
        self.session.add(account)
        await self.session.commit()
        await self.session.refresh(account)
        return account

    async def update_account(self, account_id: UUID, payload: AccountUpdate) -> Account:
        account = await self.repository.account(self.user_id, account_id, for_update=True)
        if account is None:
            raise FinanceNotFound("Account")
        changes = payload.model_dump(exclude_unset=True)
        if "currency" in changes and changes["currency"] != account.currency:
            if await self.repository.account_transaction_exists(self.user_id, account.id):
                raise FinanceConflict(
                    "An account's currency cannot change after it has transactions."
                )
        for field, value in changes.items():
            setattr(account, field, value)
        await self.session.commit()
        await self.session.refresh(account)
        return account

    async def delete_account(self, account_id: UUID) -> None:
        account = await self.repository.account(self.user_id, account_id, for_update=True)
        if account is None:
            raise FinanceNotFound("Account")
        if await self.repository.account_transaction_exists(self.user_id, account.id):
            raise FinanceConflict(
                "This account has transaction history and cannot be deleted. Delete its transactions first."
            )
        await self.session.delete(account)
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise FinanceConflict(
                "This account has transaction history and cannot be deleted. Delete its transactions first."
            ) from exc

    async def account(self, account_id: UUID) -> tuple[Account, Decimal]:
        account = await self.repository.account(self.user_id, account_id)
        if account is None:
            raise FinanceNotFound("Account")
        balances = await self.repository.account_balances(self.user_id, [account.id])
        return account, account.opening_balance + balances.get(account.id, Decimal("0.00"))

    async def list_categories(
        self,
        *,
        include_archived: bool,
        category_type: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Category], int]:
        return await self.repository.list_categories(
            self.user_id,
            include_archived=include_archived,
            category_type=category_type,
            limit=limit,
            offset=offset,
        )

    async def category(self, category_id: UUID) -> Category:
        category = await self.repository.category(self.user_id, category_id)
        if category is None:
            raise FinanceNotFound("Category")
        return category

    async def create_category(self, payload: CategoryCreate) -> Category:
        normalized_name = payload.name.casefold()
        if len(normalized_name) > 64:
            raise FinanceValidationError("Category name is too long after normalization.")
        if await self.repository.category_by_normalized_name(
            self.user_id, payload.category_type, normalized_name
        ):
            raise FinanceConflict("A category with this name and type already exists.")
        category = Category(
            id=uuid4(),
            user_id=self.user_id,
            name=payload.name,
            normalized_name=normalized_name,
            category_type=payload.category_type,
        )
        self.session.add(category)
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise FinanceConflict("A category with this name and type already exists.") from exc
        await self.session.refresh(category)
        return category

    async def update_category(self, category_id: UUID, payload: CategoryUpdate) -> Category:
        category = await self.repository.category(self.user_id, category_id, for_update=True)
        if category is None:
            raise FinanceNotFound("Category")
        changes = payload.model_dump(exclude_unset=True)
        if "name" in changes:
            normalized_name = changes["name"].casefold()
            if len(normalized_name) > 64:
                raise FinanceValidationError("Category name is too long after normalization.")
            existing = await self.repository.category_by_normalized_name(
                self.user_id, category.category_type, normalized_name
            )
            if existing is not None and existing.id != category.id:
                raise FinanceConflict("A category with this name and type already exists.")
            category.name = changes["name"]
            category.normalized_name = normalized_name
        if "is_archived" in changes:
            category.is_archived = changes["is_archived"]
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise FinanceConflict("A category with this name and type already exists.") from exc
        await self.session.refresh(category)
        return category

    async def delete_category(self, category_id: UUID) -> None:
        category = await self.repository.category(self.user_id, category_id, for_update=True)
        if category is None:
            raise FinanceNotFound("Category")
        if await self.repository.category_transaction_exists(self.user_id, category.id):
            raise FinanceConflict(
                "This category is used by transactions and cannot be deleted. Remove or change its transaction assignments first."
            )
        await self.session.delete(category)
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise FinanceConflict(
                "This category is used by transactions and cannot be deleted. Remove or change its transaction assignments first."
            ) from exc

    async def list_transactions(
        self,
        *,
        account_id: UUID | None,
        category_id: UUID | None,
        transaction_type: str | None,
        start_date: date | None,
        end_date: date | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Transaction], int]:
        if start_date is not None and end_date is not None and start_date > end_date:
            raise FinanceValidationError("start_date must be on or before end_date.")
        if (
            account_id is not None
            and await self.repository.account(self.user_id, account_id) is None
        ):
            raise FinanceNotFound("Account")
        if (
            category_id is not None
            and await self.repository.category(self.user_id, category_id) is None
        ):
            raise FinanceNotFound("Category")
        return await self.repository.list_transactions(
            self.user_id,
            account_id=account_id,
            category_id=category_id,
            transaction_type=transaction_type,
            start_date=start_date,
            end_date=end_date,
            limit=limit,
            offset=offset,
        )

    async def analytics_overview(
        self, *, currency: str, months: int, timezone_name: str
    ) -> dict[str, object]:
        try:
            local_today = datetime.now(ZoneInfo(timezone_name)).date()
        except (ZoneInfoNotFoundError, ValueError):
            local_today = datetime.now(UTC).date()
        current_month_index = local_today.year * 12 + local_today.month - 1
        start_month_index = current_month_index - months + 1
        start_date = date(start_month_index // 12, start_month_index % 12 + 1, 1)

        monthly_rows = await self.repository.analytics_monthly_totals(
            self.user_id, currency, start_date, local_today
        )
        monthly_values: dict[tuple[int, int], dict[str, Decimal]] = {}
        transaction_count = 0
        for offset in range(months):
            month_index = start_month_index + offset
            monthly_values[(month_index // 12, month_index % 12 + 1)] = {
                "income": Decimal("0.00"),
                "expenses": Decimal("0.00"),
            }
        for year, month, transaction_type, amount, count in monthly_rows:
            transaction_count += count
            if transaction_type == "transfer":
                continue
            value = monthly_values[(year, month)]
            key = "income" if transaction_type == "income" else "expenses"
            value[key] += amount

        monthly_cash_flow = []
        for (year, month), value in monthly_values.items():
            income = value["income"].quantize(Decimal("0.01"))
            expenses = value["expenses"].quantize(Decimal("0.01"))
            monthly_cash_flow.append(
                {
                    "year": year,
                    "month": month,
                    "income": income,
                    "expenses": expenses,
                    "net": (income - expenses).quantize(Decimal("0.01")),
                }
            )

        income_total = sum((item["income"] for item in monthly_cash_flow), Decimal("0.00"))
        expense_total = sum((item["expenses"] for item in monthly_cash_flow), Decimal("0.00"))
        category_rows = await self.repository.analytics_expenses_by_category(
            self.user_id, currency, start_date, local_today
        )
        visible_categories = category_rows[:7]
        remaining_categories = category_rows[7:]
        if remaining_categories:
            visible_categories.append(
                (
                    "Other",
                    sum((amount for _, amount in remaining_categories), Decimal("0.00")),
                )
            )
        expenses_by_category = [
            {
                "name": name,
                "amount": amount.quantize(Decimal("0.01")),
                "share_percent": (
                    (amount * 100 / expense_total).quantize(Decimal("0.1"))
                    if expense_total
                    else Decimal("0.0")
                ),
            }
            for name, amount in visible_categories
        ]
        return {
            "currency": currency,
            "months": months,
            "start_date": start_date,
            "end_date": local_today,
            "income_total": income_total.quantize(Decimal("0.01")),
            "expense_total": expense_total.quantize(Decimal("0.01")),
            "net_total": (income_total - expense_total).quantize(Decimal("0.01")),
            "transaction_count": transaction_count,
            "monthly_cash_flow": monthly_cash_flow,
            "expenses_by_category": expenses_by_category,
        }

    async def transaction(self, transaction_id: UUID) -> Transaction:
        transaction = await self.repository.transaction(self.user_id, transaction_id)
        if transaction is None:
            raise FinanceNotFound("Transaction")
        return transaction

    async def create_transaction(
        self, payload: TransactionCreate, *, idempotency_key: str
    ) -> Transaction:
        request_hash = self._transaction_request_hash(payload)
        existing = await self.repository.transaction_by_idempotency_key(
            self.user_id, idempotency_key
        )
        if existing is not None:
            return self._idempotent_result(existing, request_hash)

        account, destination, category, currency = await self._validate_transaction_references(
            transaction_type=payload.transaction_type,
            account_id=payload.account_id,
            to_account_id=payload.to_account_id,
            category_id=payload.category_id,
        )
        transaction = Transaction(
            id=uuid4(),
            user_id=self.user_id,
            account_id=account.id,
            to_account_id=destination.id if destination is not None else None,
            category_id=category.id if category is not None else None,
            transaction_type=payload.transaction_type,
            amount=payload.amount,
            currency=currency,
            transaction_date=payload.transaction_date,
            description=payload.description,
            idempotency_key=idempotency_key,
            request_hash=request_hash,
        )
        self.session.add(transaction)
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            existing = await self.repository.transaction_by_idempotency_key(
                self.user_id, idempotency_key
            )
            if existing is not None:
                return self._idempotent_result(existing, request_hash)
            raise FinanceConflict(
                "The account or category changed while saving. "
                "Review the transaction and try again."
            ) from exc
        await self.session.refresh(transaction)
        return transaction

    async def update_transaction(
        self, transaction_id: UUID, payload: TransactionUpdate
    ) -> Transaction:
        transaction = await self.repository.transaction(
            self.user_id, transaction_id, for_update=True
        )
        if transaction is None:
            raise FinanceNotFound("Transaction")
        changes = payload.model_dump(exclude_unset=True)
        current = {
            "transaction_type": transaction.transaction_type,
            "account_id": transaction.account_id,
            "to_account_id": transaction.to_account_id,
            "category_id": transaction.category_id,
            "amount": transaction.amount,
            "transaction_date": transaction.transaction_date,
            "description": transaction.description,
        }
        current.update(changes)
        required_fields = ("transaction_type", "account_id", "amount", "transaction_date")
        if any(current[field] is None for field in required_fields):
            raise FinanceValidationError("Required transaction fields cannot be null.")
        if current["transaction_type"] == "transfer":
            if current["to_account_id"] is None:
                raise FinanceValidationError("A transfer must include a destination account.")
            if current["to_account_id"] == current["account_id"]:
                raise FinanceValidationError("A transfer must use two different accounts.")
            if current["category_id"] is not None:
                raise FinanceValidationError(
                    "A transfer cannot have an income or expense category."
                )
        elif current["to_account_id"] is not None:
            raise FinanceValidationError("Only transfers can include a destination account.")

        archived_accounts_that_remain_referenced: set[UUID | None] = set()
        if current["account_id"] == transaction.account_id:
            archived_accounts_that_remain_referenced.add(transaction.account_id)
        if (
            current["transaction_type"] == "transfer"
            and transaction.transaction_type == "transfer"
            and current["to_account_id"] == transaction.to_account_id
            and transaction.to_account_id is not None
        ):
            archived_accounts_that_remain_referenced.add(transaction.to_account_id)
        account, destination, category, currency = await self._validate_transaction_references(
            transaction_type=current["transaction_type"],
            account_id=current["account_id"],
            to_account_id=current["to_account_id"],
            category_id=current["category_id"],
            allow_archived_accounts=archived_accounts_that_remain_referenced,
            allow_archived_category=transaction.category_id,
        )
        if transaction.account_id != account.id and transaction.currency != currency:
            raise FinanceValidationError(
                "Transactions cannot be moved between accounts with different currencies."
            )
        transaction.account_id = account.id
        transaction.to_account_id = destination.id if destination is not None else None
        transaction.category_id = category.id if category is not None else None
        transaction.transaction_type = current["transaction_type"]
        transaction.amount = current["amount"]
        transaction.currency = currency
        transaction.transaction_date = current["transaction_date"]
        transaction.description = current["description"]
        try:
            await self.session.commit()
        except IntegrityError as exc:
            await self.session.rollback()
            raise FinanceConflict("The transaction references are no longer valid.") from exc
        await self.session.refresh(transaction)
        return transaction

    async def delete_transaction(self, transaction_id: UUID) -> None:
        transaction = await self.repository.transaction(
            self.user_id, transaction_id, for_update=True
        )
        if transaction is None:
            raise FinanceNotFound("Transaction")
        await self.session.delete(transaction)
        await self.session.commit()

    async def _validate_transaction_references(
        self,
        *,
        transaction_type: str,
        account_id: UUID,
        to_account_id: UUID | None,
        category_id: UUID | None,
        allow_archived_accounts: set[UUID | None] | None = None,
        allow_archived_category: UUID | None = None,
    ) -> tuple[Account, Account | None, Category | None, str]:
        account = await self.repository.account(self.user_id, account_id, for_update=True)
        if account is None:
            raise FinanceNotFound("Account")
        allowed_archived = allow_archived_accounts or set()
        if account.is_archived and account.id not in allowed_archived:
            raise FinanceConflict("Archived accounts cannot be used for new transactions.")

        destination = None
        if transaction_type == "transfer":
            if to_account_id is None:
                raise FinanceValidationError("A transfer must include a destination account.")
            if to_account_id == account_id:
                raise FinanceValidationError("A transfer must use two different accounts.")
            destination = await self.repository.account(
                self.user_id, to_account_id, for_update=True
            )
            if destination is None:
                raise FinanceNotFound("Destination account")
            if destination.is_archived and destination.id not in allowed_archived:
                raise FinanceConflict("Archived accounts cannot be used for new transactions.")
            if destination.currency != account.currency:
                raise FinanceValidationError("Transfers must use accounts with the same currency.")
        elif to_account_id is not None:
            raise FinanceValidationError("Only transfers can include a destination account.")

        category = None
        if category_id is not None:
            if transaction_type == "transfer":
                raise FinanceValidationError(
                    "A transfer cannot have an income or expense category."
                )
            category = await self.repository.category(self.user_id, category_id, for_update=True)
            if category is None:
                raise FinanceNotFound("Category")
            if category.is_archived and category.id != allow_archived_category:
                raise FinanceConflict("Archived categories cannot be used for new transactions.")
            if category.category_type != transaction_type:
                raise FinanceValidationError(
                    f"A {category.category_type} category cannot be used for "
                    f"a {transaction_type} transaction."
                )
        return account, destination, category, account.currency

    def _transaction_request_hash(self, payload: TransactionCreate) -> str:
        body = {
            "transaction_type": payload.transaction_type,
            "account_id": str(payload.account_id),
            "to_account_id": str(payload.to_account_id) if payload.to_account_id else None,
            "category_id": str(payload.category_id) if payload.category_id else None,
            "amount": format(payload.amount, ".2f"),
            "transaction_date": payload.transaction_date.isoformat(),
            "description": payload.description,
        }
        encoded = json.dumps(body, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(encoded).hexdigest()

    @staticmethod
    def _idempotent_result(transaction: Transaction, request_hash: str) -> Transaction:
        if transaction.request_hash != request_hash:
            raise FinanceConflict(
                "This Idempotency-Key was already used with a different transaction."
            )
        return transaction
