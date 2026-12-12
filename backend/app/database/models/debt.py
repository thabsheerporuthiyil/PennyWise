"""User-owned personal debts and their independent settlement history."""

from datetime import date, datetime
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
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin


class Debt(TimestampMixin, Base):
    __tablename__ = "debts"
    __table_args__ = (
        CheckConstraint("direction IN ('owed_to_me', 'i_owe')", name="ck_debts_direction"),
        CheckConstraint("amount > 0", name="ck_debts_amount_positive"),
        CheckConstraint(
            "length(currency) = 3 AND currency = upper(currency)", name="ck_debts_currency_code"
        ),
        UniqueConstraint("user_id", "id", name="uq_debts_user_id_id"),
        Index("ix_debts_user_archived_direction", "user_id", "is_archived", "direction"),
        Index("ix_debts_user_due_date", "user_id", "due_date"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    person_name: Mapped[str] = mapped_column(String(120), nullable=False)
    direction: Mapped[str] = mapped_column(String(16), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    debt_date: Mapped[date] = mapped_column(Date, nullable=False, default=date.today)
    due_date: Mapped[date | None] = mapped_column(Date)
    description: Mapped[str | None] = mapped_column(String(240))
    notes: Mapped[str | None] = mapped_column(String(1000))
    is_archived: Mapped[bool] = mapped_column(nullable=False, default=False, server_default="false")


class DebtPayment(TimestampMixin, Base):
    __tablename__ = "debt_payments"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_debt_payments_amount_positive"),
        ForeignKeyConstraint(
            ["user_id", "debt_id"],
            ["debts.user_id", "debts.id"],
            name="fk_debt_payments_owner_debt",
            ondelete="CASCADE",
        ),
        UniqueConstraint("user_id", "idempotency_key", name="uq_debt_payments_user_idempotency"),
        Index("ix_debt_payments_user_debt_date", "user_id", "debt_id", "payment_date"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    debt_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    payment_date: Mapped[date] = mapped_column(Date, nullable=False, default=date.today)
    note: Mapped[str | None] = mapped_column(String(240))
    is_voided: Mapped[bool] = mapped_column(nullable=False, default=False, server_default="false")
    voided_at: Mapped[datetime | None] = mapped_column()
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
