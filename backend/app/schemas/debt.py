"""Request and response contracts for the standalone personal-debt ledger."""

import re
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

DebtDirection = Literal["owed_to_me", "i_owe"]
DebtStatus = Literal["open", "partially_settled", "settled"]


class DebtRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DebtCreate(DebtRequest):
    person_name: str = Field(min_length=1, max_length=120)
    direction: DebtDirection
    amount: Decimal = Field(gt=0, max_digits=18, decimal_places=2)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    debt_date: date = Field(default_factory=date.today)
    due_date: date | None = None
    description: str | None = Field(default=None, max_length=240)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("person_name")
    @classmethod
    def clean_person_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Person name must not be blank")
        return value

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is None:
            return value
        value = value.strip().upper()
        if not re.fullmatch(r"[A-Z]{3}", value):
            raise ValueError("Currency must be a three-letter ISO code")
        return value

    @field_validator("description", "notes")
    @classmethod
    def clean_optional_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class DebtUpdate(DebtRequest):
    person_name: str | None = Field(default=None, min_length=1, max_length=120)
    direction: DebtDirection | None = None
    amount: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=2)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    debt_date: date | None = None
    due_date: date | None = None
    description: str | None = Field(default=None, max_length=240)
    notes: str | None = Field(default=None, max_length=1000)
    is_archived: bool | None = None

    @field_validator("person_name")
    @classmethod
    def clean_person_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Person name must not be blank")
        return value

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip().upper()
        if not re.fullmatch(r"[A-Z]{3}", value):
            raise ValueError("Currency must be a three-letter ISO code")
        return value

    @field_validator("description", "notes")
    @classmethod
    def clean_optional_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @model_validator(mode="after")
    def require_changes(self) -> "DebtUpdate":
        if not self.model_fields_set:
            raise ValueError("Provide at least one debt field to update")
        return self


class DebtPaymentCreate(DebtRequest):
    amount: Decimal = Field(gt=0, max_digits=18, decimal_places=2)
    payment_date: date = Field(default_factory=date.today)
    note: str | None = Field(default=None, max_length=240)

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class DebtPaymentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    debt_id: UUID
    amount: Decimal
    payment_date: date
    note: str | None
    is_voided: bool
    voided_at: datetime | None
    created_at: datetime


class DebtResponse(BaseModel):
    id: UUID
    person_name: str
    direction: DebtDirection
    amount: Decimal
    paid_amount: Decimal
    remaining_amount: Decimal
    currency: str
    debt_date: date
    due_date: date | None
    description: str | None
    notes: str | None
    status: DebtStatus
    is_archived: bool
    created_at: datetime
    updated_at: datetime


class DebtDetailResponse(DebtResponse):
    payments: list[DebtPaymentResponse]


class DebtListResponse(BaseModel):
    items: list[DebtResponse]
    total: int
    limit: int
    offset: int


class DebtSummaryCurrency(BaseModel):
    currency: str
    owed_to_me: Decimal
    i_owe: Decimal


class DebtSummaryResponse(BaseModel):
    currencies: list[DebtSummaryCurrency]
