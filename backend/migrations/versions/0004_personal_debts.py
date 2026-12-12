"""Add independent personal debt ledger and payment history.

Revision ID: 0004_personal_debts
Revises: 0003_finance_core
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_personal_debts"
down_revision: str | None = "0003_finance_core"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "debts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("person_name", sa.String(length=120), nullable=False),
        sa.Column("direction", sa.String(length=16), nullable=False),
        sa.Column("amount", sa.Numeric(precision=18, scale=2), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("debt_date", sa.Date(), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("description", sa.String(length=240), nullable=True),
        sa.Column("notes", sa.String(length=1000), nullable=True),
        sa.Column("is_archived", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("direction IN ('owed_to_me', 'i_owe')", name="ck_debts_direction"),
        sa.CheckConstraint("amount > 0", name="ck_debts_amount_positive"),
        sa.CheckConstraint(
            "length(currency) = 3 AND currency = upper(currency)", name="ck_debts_currency_code"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_debts"),
        sa.UniqueConstraint("user_id", "id", name="uq_debts_user_id_id"),
    )
    op.create_index(
        "ix_debts_user_archived_direction", "debts", ["user_id", "is_archived", "direction"]
    )
    op.create_index("ix_debts_user_due_date", "debts", ["user_id", "due_date"])

    op.create_table(
        "debt_payments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("debt_id", sa.Uuid(), nullable=False),
        sa.Column("amount", sa.Numeric(precision=18, scale=2), nullable=False),
        sa.Column("payment_date", sa.Date(), nullable=False),
        sa.Column("note", sa.String(length=240), nullable=True),
        sa.Column("is_voided", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("request_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("amount > 0", name="ck_debt_payments_amount_positive"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["user_id", "debt_id"],
            ["debts.user_id", "debts.id"],
            name="fk_debt_payments_owner_debt",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_debt_payments"),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_debt_payments_user_idempotency"),
    )
    op.create_index(
        "ix_debt_payments_user_debt_date", "debt_payments", ["user_id", "debt_id", "payment_date"]
    )


def downgrade() -> None:
    op.drop_index("ix_debt_payments_user_debt_date", table_name="debt_payments")
    op.drop_table("debt_payments")
    op.drop_index("ix_debts_user_due_date", table_name="debts")
    op.drop_index("ix_debts_user_archived_direction", table_name="debts")
    op.drop_table("debts")
