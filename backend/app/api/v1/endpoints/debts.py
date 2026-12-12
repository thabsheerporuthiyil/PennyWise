"""Authenticated endpoints for the independent personal-debt ledger."""

from datetime import date
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status

from app.api.dependencies import get_current_user, get_debt_service
from app.database.models import User
from app.database.models.debt import Debt, DebtPayment
from app.schemas.debt import (
    DebtCreate,
    DebtDetailResponse,
    DebtDirection,
    DebtListResponse,
    DebtPaymentCreate,
    DebtPaymentResponse,
    DebtResponse,
    DebtStatus,
    DebtSummaryCurrency,
    DebtSummaryResponse,
    DebtUpdate,
)
from app.services.debts import DebtService

router = APIRouter(prefix="/debts", tags=["debts"])


def _debt_response(debt: Debt, paid: Decimal) -> DebtResponse:
    return DebtResponse(**DebtService.response_data(debt, paid))


@router.get("/summary", response_model=DebtSummaryResponse)
async def debt_summary(
    service: Annotated[DebtService, Depends(get_debt_service)],
) -> DebtSummaryResponse:
    return DebtSummaryResponse(
        currencies=[DebtSummaryCurrency(**item) for item in await service.summary()]
    )


@router.get("", response_model=DebtListResponse)
async def list_debts(
    service: Annotated[DebtService, Depends(get_debt_service)],
    direction: DebtDirection | None = None,
    status_filter: Annotated[DebtStatus | None, Query(alias="status")] = None,
    include_archived: bool = False,
    person: Annotated[str | None, Query(min_length=1, max_length=120)] = None,
    due_before: date | None = None,
    due_after: date | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> DebtListResponse:
    if due_before is not None and due_after is not None and due_after > due_before:
        raise HTTPException(status_code=422, detail="due_after must be on or before due_before.")
    items, total = await service.list_debts(
        direction=direction,
        status_filter=status_filter,
        include_archived=include_archived,
        person=person,
        due_before=due_before,
        due_after=due_after,
        limit=limit,
        offset=offset,
    )
    return DebtListResponse(
        items=[DebtResponse(**item) for item in items], total=total, limit=limit, offset=offset
    )


@router.post("", response_model=DebtResponse, status_code=status.HTTP_201_CREATED)
async def create_debt(
    payload: DebtCreate,
    service: Annotated[DebtService, Depends(get_debt_service)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> DebtResponse:
    debt, paid = await service.create_debt(payload, default_currency=current_user.default_currency)
    return _debt_response(debt, paid)


@router.get("/{debt_id}", response_model=DebtDetailResponse)
async def get_debt(
    debt_id: UUID,
    service: Annotated[DebtService, Depends(get_debt_service)],
) -> DebtDetailResponse:
    debt, paid, payments = await service.debt(debt_id)
    return DebtDetailResponse(
        **DebtService.response_data(debt, paid),
        payments=[DebtPaymentResponse.model_validate(payment) for payment in payments],
    )


@router.patch("/{debt_id}", response_model=DebtResponse)
async def update_debt(
    debt_id: UUID,
    payload: DebtUpdate,
    service: Annotated[DebtService, Depends(get_debt_service)],
) -> DebtResponse:
    debt, paid = await service.update_debt(debt_id, payload)
    return _debt_response(debt, paid)


@router.delete("/{debt_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_debt(
    debt_id: UUID,
    service: Annotated[DebtService, Depends(get_debt_service)],
) -> Response:
    await service.delete_debt(debt_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{debt_id}/payments",
    response_model=DebtPaymentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_debt_payment(
    debt_id: UUID,
    payload: DebtPaymentCreate,
    service: Annotated[DebtService, Depends(get_debt_service)],
    idempotency_key: Annotated[
        str,
        Header(
            alias="Idempotency-Key",
            min_length=8,
            max_length=128,
            pattern=r"^[A-Za-z0-9._:-]+$",
        ),
    ],
) -> DebtPayment:
    payment, _, _ = await service.create_payment(debt_id, payload, idempotency_key=idempotency_key)
    return payment


@router.delete("/{debt_id}/payments/{payment_id}", response_model=DebtDetailResponse)
async def delete_debt_payment(
    debt_id: UUID,
    payment_id: UUID,
    service: Annotated[DebtService, Depends(get_debt_service)],
) -> DebtDetailResponse:
    debt, paid, payments = await service.delete_payment(debt_id, payment_id)
    return DebtDetailResponse(
        **DebtService.response_data(debt, paid),
        payments=[DebtPaymentResponse.model_validate(payment) for payment in payments],
    )
