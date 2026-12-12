"""Authenticated APIs for accounts, categories, and ledger transactions."""

from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Response, status

from app.api.dependencies import get_current_user, get_finance_service
from app.database.models import User
from app.database.models.finance import Account, Category, Transaction
from app.schemas.finance import (
    AccountCreate,
    AccountListResponse,
    AccountResponse,
    AccountUpdate,
    AnalyticsOverviewResponse,
    CategoryCreate,
    CategoryListResponse,
    CategoryResponse,
    CategoryUpdate,
    TransactionCreate,
    TransactionListResponse,
    TransactionResponse,
    TransactionUpdate,
)
from app.services.finance import FinanceService

router = APIRouter(tags=["finance"])


@router.get("/analytics/overview", response_model=AnalyticsOverviewResponse)
async def get_analytics_overview(
    service: Annotated[FinanceService, Depends(get_finance_service)],
    current_user: Annotated[User, Depends(get_current_user)],
    months: int = Query(default=6, ge=3, le=12),
    currency: str | None = Query(default=None, pattern=r"^[A-Za-z]{3}$"),
) -> AnalyticsOverviewResponse:
    return await service.analytics_overview(
        currency=(currency or current_user.default_currency).upper(),
        months=months,
        timezone_name=current_user.timezone,
    )


def _account_response(account: Account, current_balance) -> AccountResponse:
    return AccountResponse(
        id=account.id,
        name=account.name,
        account_type=account.account_type,
        currency=account.currency,
        opening_balance=account.opening_balance,
        current_balance=current_balance,
        is_archived=account.is_archived,
        created_at=account.created_at,
        updated_at=account.updated_at,
    )


def _category_response(category: Category) -> CategoryResponse:
    return CategoryResponse(
        id=category.id,
        name=category.name,
        category_type=category.category_type,
        is_archived=category.is_archived,
        created_at=category.created_at,
        updated_at=category.updated_at,
    )


@router.get("/accounts", response_model=AccountListResponse)
async def list_accounts(
    service: Annotated[FinanceService, Depends(get_finance_service)],
    include_archived: bool = False,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> AccountListResponse:
    accounts, total = await service.list_accounts(
        include_archived=include_archived, limit=limit, offset=offset
    )
    return AccountListResponse(
        items=[_account_response(account, balance) for account, balance in accounts],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("/accounts", response_model=AccountResponse, status_code=status.HTTP_201_CREATED)
async def create_account(
    payload: AccountCreate,
    service: Annotated[FinanceService, Depends(get_finance_service)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> AccountResponse:
    account = await service.create_account(payload, default_currency=current_user.default_currency)
    return _account_response(account, account.opening_balance)


@router.get("/accounts/{account_id}", response_model=AccountResponse)
async def get_account(
    account_id: UUID,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> AccountResponse:
    account, balance = await service.account(account_id)
    return _account_response(account, balance)


@router.patch("/accounts/{account_id}", response_model=AccountResponse)
async def update_account(
    account_id: UUID,
    payload: AccountUpdate,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> AccountResponse:
    account = await service.update_account(account_id, payload)
    _, balance = await service.account(account_id)
    return _account_response(account, balance)


@router.delete("/accounts/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(
    account_id: UUID,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> Response:
    await service.delete_account(account_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/categories", response_model=CategoryListResponse)
async def list_categories(
    service: Annotated[FinanceService, Depends(get_finance_service)],
    include_archived: bool = False,
    category_type: str | None = Query(default=None, pattern="^(income|expense)$"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> CategoryListResponse:
    categories, total = await service.list_categories(
        include_archived=include_archived,
        category_type=category_type,
        limit=limit,
        offset=offset,
    )
    return CategoryListResponse(
        items=[_category_response(category) for category in categories],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("/categories", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED)
async def create_category(
    payload: CategoryCreate,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> CategoryResponse:
    return _category_response(await service.create_category(payload))


@router.get("/categories/{category_id}", response_model=CategoryResponse)
async def get_category(
    category_id: UUID,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> CategoryResponse:
    return _category_response(await service.category(category_id))


@router.patch("/categories/{category_id}", response_model=CategoryResponse)
async def update_category(
    category_id: UUID,
    payload: CategoryUpdate,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> CategoryResponse:
    return _category_response(await service.update_category(category_id, payload))


@router.delete("/categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_category(
    category_id: UUID,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> Response:
    await service.delete_category(category_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/transactions", response_model=TransactionListResponse)
async def list_transactions(
    service: Annotated[FinanceService, Depends(get_finance_service)],
    account_id: UUID | None = None,
    category_id: UUID | None = None,
    transaction_type: str | None = Query(default=None, pattern="^(income|expense|transfer)$"),
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> TransactionListResponse:
    transactions, total = await service.list_transactions(
        account_id=account_id,
        category_id=category_id,
        transaction_type=transaction_type,
        start_date=start_date,
        end_date=end_date,
        limit=limit,
        offset=offset,
    )
    return TransactionListResponse(
        items=[TransactionResponse.model_validate(item) for item in transactions],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/transactions",
    response_model=TransactionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_transaction(
    payload: TransactionCreate,
    service: Annotated[FinanceService, Depends(get_finance_service)],
    idempotency_key: Annotated[
        str,
        Header(
            alias="Idempotency-Key",
            min_length=8,
            max_length=128,
            pattern=r"^[A-Za-z0-9._:-]+$",
        ),
    ],
) -> Transaction:
    return await service.create_transaction(payload, idempotency_key=idempotency_key)


@router.get("/transactions/{transaction_id}", response_model=TransactionResponse)
async def get_transaction(
    transaction_id: UUID,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> Transaction:
    return await service.transaction(transaction_id)


@router.patch("/transactions/{transaction_id}", response_model=TransactionResponse)
async def update_transaction(
    transaction_id: UUID,
    payload: TransactionUpdate,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> Transaction:
    return await service.update_transaction(transaction_id, payload)


@router.delete("/transactions/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_transaction(
    transaction_id: UUID,
    service: Annotated[FinanceService, Depends(get_finance_service)],
) -> Response:
    await service.delete_transaction(transaction_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
