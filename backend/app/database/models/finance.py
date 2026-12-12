"""User-owned finance accounts, categories, and ledger transactions."""

from datetime import date
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin


class Account(TimestampMixin, Base):
    __tablename__ = "accounts"
    __table_args__ = (
        CheckConstraint(
            "account_type IN ('checking', 'savings', 'cash', 'credit_card', "
            "'investment', 'loan', 'other')",
            name="ck_accounts_account_type",
        ),
        CheckConstraint(
            "length(currency) = 3 AND currency = upper(currency)",
            name="ck_accounts_currency_code",
        ),
        UniqueConstraint("user_id", "id", "currency", name="uq_accounts_user_id_id_currency"),
        Index("ix_accounts_user_archived_name", "user_id", "is_archived", "name"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    account_type: Mapped[str] = mapped_column(String(24), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    opening_balance: Mapped[Decimal] = mapped_column(
        Numeric(18, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0.00"),
    )
    is_archived: Mapped[bool] = mapped_column(nullable=False, default=False, server_default="false")


class Category(TimestampMixin, Base):
    __tablename__ = "categories"
    __table_args__ = (
        CheckConstraint("category_type IN ('income', 'expense')", name="ck_categories_type"),
        UniqueConstraint("user_id", "id", name="uq_categories_user_id_id"),
        UniqueConstraint(
            "user_id", "category_type", "normalized_name", name="uq_categories_user_type_name"
        ),
        Index("ix_categories_user_archived_type", "user_id", "is_archived", "category_type"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    normalized_name: Mapped[str] = mapped_column(String(64), nullable=False)
    category_type: Mapped[str] = mapped_column(String(8), nullable=False)
    is_archived: Mapped[bool] = mapped_column(nullable=False, default=False, server_default="false")


class Transaction(TimestampMixin, Base):
    __tablename__ = "transactions"
    __table_args__ = (
        CheckConstraint(
            "transaction_type IN ('income', 'expense', 'transfer')",
            name="ck_transactions_type",
        ),
        CheckConstraint("amount > 0", name="ck_transactions_amount_positive"),
        CheckConstraint(
            "length(currency) = 3 AND currency = upper(currency)",
            name="ck_transactions_currency_code",
        ),
        CheckConstraint(
            "(transaction_type = 'transfer' AND to_account_id IS NOT NULL "
            "AND category_id IS NULL AND account_id <> to_account_id) OR "
            "(transaction_type IN ('income', 'expense') AND to_account_id IS NULL)",
            name="ck_transactions_transfer_shape",
        ),
        CheckConstraint(
            "(idempotency_key IS NULL AND request_hash IS NULL) OR "
            "(idempotency_key IS NOT NULL AND request_hash IS NOT NULL)",
            name="ck_transactions_idempotency_pair",
        ),
        ForeignKeyConstraint(
            ["user_id", "account_id", "currency"],
            ["accounts.user_id", "accounts.id", "accounts.currency"],
            name="fk_transactions_owner_account_currency",
        ),
        ForeignKeyConstraint(
            ["user_id", "to_account_id", "currency"],
            ["accounts.user_id", "accounts.id", "accounts.currency"],
            name="fk_transactions_owner_destination_currency",
        ),
        ForeignKeyConstraint(
            ["user_id", "category_id"],
            ["categories.user_id", "categories.id"],
            name="fk_transactions_owner_category",
        ),
        UniqueConstraint("user_id", "idempotency_key", name="uq_transactions_user_idempotency_key"),
        Index("ix_transactions_user_date", "user_id", "transaction_date", "id"),
        Index("ix_transactions_user_account_date", "user_id", "account_id", "transaction_date"),
        Index("ix_transactions_user_category_date", "user_id", "category_id", "transaction_date"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    account_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    to_account_id: Mapped[UUID | None] = mapped_column(Uuid(as_uuid=True))
    category_id: Mapped[UUID | None] = mapped_column(Uuid(as_uuid=True))
    transaction_type: Mapped[str] = mapped_column(String(8), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    transaction_date: Mapped[date] = mapped_column(Date, nullable=False)
    description: Mapped[str | None] = mapped_column(String(240))
    idempotency_key: Mapped[str | None] = mapped_column(String(128))
    request_hash: Mapped[str | None] = mapped_column(String(64))
