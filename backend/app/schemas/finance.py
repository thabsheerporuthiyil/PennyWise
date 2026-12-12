"""External request and response contracts for personal finance data."""

import re
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

AccountType = Literal["checking", "savings", "cash", "credit_card", "investment", "loan", "other"]
CategoryType = Literal["income", "expense"]
TransactionType = Literal["income", "expense", "transfer"]


class FinanceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AccountCreate(FinanceRequest):
    name: str = Field(min_length=1, max_length=80)
    account_type: AccountType = "checking"
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    opening_balance: Decimal = Field(default=Decimal("0.00"), max_digits=18, decimal_places=2)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Account name must not be blank")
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


class AccountUpdate(FinanceRequest):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    account_type: AccountType | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    opening_balance: Decimal | None = Field(default=None, max_digits=18, decimal_places=2)
    is_archived: bool | None = None

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return value
        value = value.strip()
        if not value:
            raise ValueError("Account name must not be blank")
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

    @model_validator(mode="after")
    def require_update_fields(self) -> "AccountUpdate":
        if not self.model_fields_set:
            raise ValueError("Provide at least one account field to update")
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Account fields cannot be null")
        return self


class CategoryCreate(FinanceRequest):
    name: str = Field(min_length=1, max_length=64)
    category_type: CategoryType

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Category name must not be blank")
        return value


class CategoryUpdate(FinanceRequest):
    name: str | None = Field(default=None, min_length=1, max_length=64)
    is_archived: bool | None = None

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return value
        value = value.strip()
        if not value:
            raise ValueError("Category name must not be blank")
        return value

    @model_validator(mode="after")
    def require_update_fields(self) -> "CategoryUpdate":
        if not self.model_fields_set:
            raise ValueError("Provide at least one category field to update")
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Category fields cannot be null")
        return self


class TransactionCreate(FinanceRequest):
    transaction_type: TransactionType
    account_id: UUID
    to_account_id: UUID | None = None
    category_id: UUID | None = None
    amount: Decimal = Field(gt=0, max_digits=18, decimal_places=2)
    transaction_date: date
    description: str | None = Field(default=None, max_length=240)

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @model_validator(mode="after")
    def validate_transfer_fields(self) -> "TransactionCreate":
        if self.transaction_type == "transfer":
            if self.to_account_id is None:
                raise ValueError("A transfer must include a destination account")
            if self.to_account_id == self.account_id:
                raise ValueError("A transfer must use two different accounts")
            if self.category_id is not None:
                raise ValueError("A transfer cannot have an income or expense category")
        elif self.to_account_id is not None:
            raise ValueError("Only transfers can include a destination account")
        return self


class TransactionUpdate(FinanceRequest):
    transaction_type: TransactionType | None = None
    account_id: UUID | None = None
    to_account_id: UUID | None = None
    category_id: UUID | None = None
    amount: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=2)
    transaction_date: date | None = None
    description: str | None = Field(default=None, max_length=240)

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @model_validator(mode="after")
    def require_update_fields(self) -> "TransactionUpdate":
        if not self.model_fields_set:
            raise ValueError("Provide at least one transaction field to update")
        return self


class AccountResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    account_type: str
    currency: str
    opening_balance: Decimal
    current_balance: Decimal
    is_archived: bool
    created_at: datetime
    updated_at: datetime


class AccountListResponse(BaseModel):
    items: list[AccountResponse]
    total: int
    limit: int
    offset: int


class CategoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    category_type: str
    is_archived: bool
    created_at: datetime
    updated_at: datetime


class CategoryListResponse(BaseModel):
    items: list[CategoryResponse]
    total: int
    limit: int
    offset: int


class TransactionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    transaction_type: str
    account_id: UUID
    to_account_id: UUID | None
    category_id: UUID | None
    amount: Decimal
    currency: str
    transaction_date: date
    description: str | None
    created_at: datetime
    updated_at: datetime


class TransactionListResponse(BaseModel):
    items: list[TransactionResponse]
    total: int
    limit: int
    offset: int


class AnalyticsMonth(BaseModel):
    year: int
    month: int
    income: Decimal
    expenses: Decimal
    net: Decimal


class AnalyticsCategory(BaseModel):
    name: str
    amount: Decimal
    share_percent: Decimal


class AnalyticsOverviewResponse(BaseModel):
    currency: str
    months: int
    start_date: date
    end_date: date
    income_total: Decimal
    expense_total: Decimal
    net_total: Decimal
    transaction_count: int
    monthly_cash_flow: list[AnalyticsMonth]
    expenses_by_category: list[AnalyticsCategory]
