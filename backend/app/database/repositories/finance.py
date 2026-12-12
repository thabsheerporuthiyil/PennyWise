"""Owner-scoped finance persistence operations."""

from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy import and_, case, extract, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.models.finance import Account, Category, Transaction


class FinanceRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_accounts(
        self, user_id: UUID, *, include_archived: bool, limit: int, offset: int
    ) -> tuple[list[Account], int]:
        statement = select(Account).where(Account.user_id == user_id)
        count_statement = (
            select(func.count()).select_from(Account).where(Account.user_id == user_id)
        )
        if not include_archived:
            statement = statement.where(Account.is_archived.is_(False))
            count_statement = count_statement.where(Account.is_archived.is_(False))
        total = (await self.session.execute(count_statement)).scalar_one()
        result = await self.session.execute(
            statement.order_by(Account.name, Account.id).limit(limit).offset(offset)
        )
        return list(result.scalars()), total

    async def account(
        self, user_id: UUID, account_id: UUID, *, for_update: bool = False
    ) -> Account | None:
        statement = select(Account).where(Account.id == account_id, Account.user_id == user_id)
        if for_update:
            statement = statement.with_for_update()
        result = await self.session.execute(statement)
        return result.scalar_one_or_none()

    async def account_transaction_exists(self, user_id: UUID, account_id: UUID) -> bool:
        statement = (
            select(Transaction.id)
            .where(
                Transaction.user_id == user_id,
                or_(Transaction.account_id == account_id, Transaction.to_account_id == account_id),
            )
            .limit(1)
        )
        return (await self.session.execute(statement)).scalar_one_or_none() is not None

    async def account_balances(self, user_id: UUID, account_ids: list[UUID]) -> dict[UUID, Decimal]:
        if not account_ids:
            return {}
        outgoing = await self.session.execute(
            select(
                Transaction.account_id,
                func.sum(
                    case(
                        (Transaction.transaction_type == "income", Transaction.amount),
                        else_=-Transaction.amount,
                    )
                ),
            )
            .where(Transaction.user_id == user_id, Transaction.account_id.in_(account_ids))
            .group_by(Transaction.account_id)
        )
        incoming = await self.session.execute(
            select(Transaction.to_account_id, func.sum(Transaction.amount))
            .where(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "transfer",
                Transaction.to_account_id.in_(account_ids),
            )
            .group_by(Transaction.to_account_id)
        )
        balances: dict[UUID, Decimal] = {}
        for account_id, amount in outgoing:
            balances[account_id] = amount
        for account_id, amount in incoming:
            balances[account_id] = balances.get(account_id, 0) + amount
        return balances

    async def list_categories(
        self,
        user_id: UUID,
        *,
        include_archived: bool,
        category_type: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Category], int]:
        statement = select(Category).where(Category.user_id == user_id)
        count_statement = (
            select(func.count()).select_from(Category).where(Category.user_id == user_id)
        )
        if not include_archived:
            statement = statement.where(Category.is_archived.is_(False))
            count_statement = count_statement.where(Category.is_archived.is_(False))
        if category_type is not None:
            statement = statement.where(Category.category_type == category_type)
            count_statement = count_statement.where(Category.category_type == category_type)
        total = (await self.session.execute(count_statement)).scalar_one()
        result = await self.session.execute(
            statement.order_by(Category.category_type, Category.name, Category.id)
            .limit(limit)
            .offset(offset)
        )
        return list(result.scalars()), total

    async def category(
        self, user_id: UUID, category_id: UUID, *, for_update: bool = False
    ) -> Category | None:
        statement = select(Category).where(Category.id == category_id, Category.user_id == user_id)
        if for_update:
            statement = statement.with_for_update()
        result = await self.session.execute(statement)
        return result.scalar_one_or_none()

    async def category_transaction_exists(self, user_id: UUID, category_id: UUID) -> bool:
        statement = (
            select(Transaction.id)
            .where(Transaction.user_id == user_id, Transaction.category_id == category_id)
            .limit(1)
        )
        return (await self.session.execute(statement)).scalar_one_or_none() is not None

    async def category_by_normalized_name(
        self, user_id: UUID, category_type: str, normalized_name: str
    ) -> Category | None:
        result = await self.session.execute(
            select(Category).where(
                Category.user_id == user_id,
                Category.category_type == category_type,
                Category.normalized_name == normalized_name,
            )
        )
        return result.scalar_one_or_none()

    async def list_transactions(
        self,
        user_id: UUID,
        *,
        account_id: UUID | None,
        category_id: UUID | None,
        transaction_type: str | None,
        start_date: date | None,
        end_date: date | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Transaction], int]:
        conditions = [Transaction.user_id == user_id]
        if account_id is not None:
            conditions.append(
                or_(Transaction.account_id == account_id, Transaction.to_account_id == account_id)
            )
        if category_id is not None:
            conditions.append(Transaction.category_id == category_id)
        if transaction_type is not None:
            conditions.append(Transaction.transaction_type == transaction_type)
        if start_date is not None:
            conditions.append(Transaction.transaction_date >= start_date)
        if end_date is not None:
            conditions.append(Transaction.transaction_date <= end_date)
        statement = select(Transaction, func.count().over().label("total")).where(*conditions)
        result = await self.session.execute(
            statement.order_by(
                Transaction.transaction_date.desc(),
                Transaction.created_at.desc(),
                Transaction.id.desc(),
            )
            .limit(limit)
            .offset(offset)
        )
        rows = result.all()
        if rows:
            return [transaction for transaction, _ in rows], rows[0].total
        if offset == 0:
            return [], 0
        # A window count returns no row when the requested offset is beyond the end.
        total = (
            await self.session.execute(
                select(func.count()).select_from(Transaction).where(*conditions)
            )
        ).scalar_one()
        return [], total

    async def transaction(
        self, user_id: UUID, transaction_id: UUID, *, for_update: bool = False
    ) -> Transaction | None:
        statement = select(Transaction).where(
            Transaction.id == transaction_id, Transaction.user_id == user_id
        )
        if for_update:
            statement = statement.with_for_update()
        result = await self.session.execute(statement)
        return result.scalar_one_or_none()

    async def transaction_by_idempotency_key(self, user_id: UUID, key: str) -> Transaction | None:
        result = await self.session.execute(
            select(Transaction).where(
                Transaction.user_id == user_id, Transaction.idempotency_key == key
            )
        )
        return result.scalar_one_or_none()

    async def analytics_monthly_totals(
        self, user_id: UUID, currency: str, start_date: date, end_date: date
    ) -> list[tuple[int, int, str, Decimal, int]]:
        year = extract("year", Transaction.transaction_date)
        month = extract("month", Transaction.transaction_date)
        result = await self.session.execute(
            select(
                year,
                month,
                Transaction.transaction_type,
                func.sum(Transaction.amount),
                func.count(Transaction.id),
            )
            .where(
                Transaction.user_id == user_id,
                Transaction.currency == currency,
                Transaction.transaction_date >= start_date,
                Transaction.transaction_date <= end_date,
            )
            .group_by(year, month, Transaction.transaction_type)
        )
        return [
            (int(row_year), int(row_month), kind, amount, count)
            for row_year, row_month, kind, amount, count in result
        ]

    async def analytics_expenses_by_category(
        self, user_id: UUID, currency: str, start_date: date, end_date: date
    ) -> list[tuple[str, Decimal]]:
        result = await self.session.execute(
            select(func.coalesce(Category.name, "Uncategorized"), func.sum(Transaction.amount))
            .outerjoin(
                Category,
                and_(Category.id == Transaction.category_id, Category.user_id == user_id),
            )
            .where(
                Transaction.user_id == user_id,
                Transaction.currency == currency,
                Transaction.transaction_type == "expense",
                Transaction.transaction_date >= start_date,
                Transaction.transaction_date <= end_date,
            )
            .group_by(Category.id, Category.name)
            .order_by(
                func.sum(Transaction.amount).desc(),
                func.coalesce(Category.name, "Uncategorized"),
            )
        )
        return [(name, amount) for name, amount in result]
