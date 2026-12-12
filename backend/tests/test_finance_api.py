"""Integration tests for owner-scoped finance APIs and ledger behavior."""

import asyncio
from collections.abc import Iterator
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Settings
from app.database.base import Base
from app.database.models import AuthActionToken, AuthRateLimit, AuthSession, User  # noqa: F401
from app.main import create_app


class FakeEmailSender:
    @property
    def is_configured(self) -> bool:
        return True

    async def send_verification(self, email: str, code: str, ttl_minutes: int) -> None:
        self.code = code

    async def send_password_reset(self, email: str, token: str) -> None:
        self.token = token


@pytest.fixture
def client(tmp_path: Path) -> Iterator[tuple[TestClient, FakeEmailSender]]:
    database_url = f"sqlite+aiosqlite:///{tmp_path / 'finance.db'}"
    engine = create_async_engine(database_url)

    @event.listens_for(engine.sync_engine, "connect")
    def enable_sqlite_foreign_keys(connection, _record) -> None:
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    async def create_schema() -> None:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)

    asyncio.run(create_schema())
    asyncio.run(engine.dispose())

    settings = Settings(
        _env_file=None,
        database_url=database_url,
        jwt_secret_key="test-only-signing-secret-with-more-than-32-bytes",
        cors_origins=["http://testserver"],
    )
    mailer = FakeEmailSender()
    with TestClient(create_app(settings, mailer)) as api:
        yield api, mailer


def register_user(api: TestClient, mailer: FakeEmailSender, email: str) -> dict[str, str]:
    response = api.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "Correct horse 123!", "display_name": "Penny User"},
    )
    assert response.status_code == 202
    verified = api.post("/api/v1/auth/verify-email", json={"email": email, "code": mailer.code})
    assert verified.status_code == 200
    login = api.post("/api/v1/auth/login", json={"email": email, "password": "Correct horse 123!"})
    assert login.status_code == 200
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def create_account(api: TestClient, headers: dict[str, str], name: str, **fields) -> dict:
    response = api.post("/api/v1/accounts", headers=headers, json={"name": name, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def create_category(
    api: TestClient, headers: dict[str, str], name: str, category_type: str
) -> dict:
    response = api.post(
        "/api/v1/categories",
        headers=headers,
        json={"name": name, "category_type": category_type},
    )
    assert response.status_code == 201, response.text
    return response.json()


def create_transaction(
    api: TestClient, headers: dict[str, str], *, idempotency_key: str | None = None, **payload
):
    request_headers = dict(headers)
    request_headers["Idempotency-Key"] = idempotency_key or str(uuid4())
    return api.post("/api/v1/transactions", headers=request_headers, json=payload)


def test_finance_endpoints_require_auth_and_scope_accounts_to_owner(client) -> None:
    api, mailer = client
    assert api.get("/api/v1/accounts").status_code == 401
    owner_headers = register_user(api, mailer, "owner@example.com")
    other_headers = register_user(api, mailer, "other@example.com")

    account = create_account(
        api,
        owner_headers,
        "  Daily spending  ",
        account_type="cash",
        opening_balance="125.25",
        currency="inr",
    )
    assert account["name"] == "Daily spending"
    assert account["currency"] == "INR"
    assert account["current_balance"] == "125.25"

    assert api.get(f"/api/v1/accounts/{account['id']}", headers=other_headers).status_code == 404
    assert (
        api.patch(
            f"/api/v1/accounts/{account['id']}",
            headers=other_headers,
            json={"name": "Stolen"},
        ).status_code
        == 404
    )
    assert api.delete(f"/api/v1/accounts/{account['id']}", headers=other_headers).status_code == 404
    assert api.get("/api/v1/accounts?limit=101", headers=owner_headers).status_code == 422

    invalid = api.post(
        "/api/v1/accounts",
        headers=owner_headers,
        json={"name": "Bad scale", "opening_balance": "1.234"},
    )
    assert invalid.status_code == 422
    invalid_currency = api.post(
        "/api/v1/accounts",
        headers=owner_headers,
        json={"name": "Bad currency", "currency": "US"},
    )
    assert invalid_currency.status_code == 422


def test_categories_are_owner_scoped_unique_normalized_and_archiveable(client) -> None:
    api, mailer = client
    owner_headers = register_user(api, mailer, "category-owner@example.com")
    other_headers = register_user(api, mailer, "category-other@example.com")

    food = create_category(api, owner_headers, " Food ", "expense")
    assert api.get(f"/api/v1/categories/{food['id']}", headers=owner_headers).status_code == 200
    assert api.get(f"/api/v1/categories/{food['id']}", headers=other_headers).status_code == 404
    duplicate = api.post(
        "/api/v1/categories",
        headers=owner_headers,
        json={"name": "food", "category_type": "expense"},
    )
    assert duplicate.status_code == 409
    assert (
        api.get("/api/v1/categories?category_type=expense", headers=owner_headers).json()["total"]
        == 1
    )

    other_food = create_category(api, other_headers, "Food", "expense")
    assert other_food["id"] != food["id"]
    assert (
        api.patch(
            f"/api/v1/categories/{food['id']}",
            headers=other_headers,
            json={"name": "Mine"},
        ).status_code
        == 404
    )

    archived = api.patch(
        f"/api/v1/categories/{food['id']}", headers=owner_headers, json={"is_archived": True}
    )
    assert archived.status_code == 200 and archived.json()["is_archived"] is True
    assert api.get("/api/v1/categories", headers=owner_headers).json()["total"] == 0
    assert (
        api.get("/api/v1/categories?include_archived=true", headers=owner_headers).json()["total"]
        == 1
    )
    assert api.delete(f"/api/v1/categories/{food['id']}", headers=owner_headers).status_code == 204


def test_transaction_crud_transfers_balances_filters_and_idempotency(client) -> None:
    api, mailer = client
    headers = register_user(api, mailer, "ledger@example.com")
    bank = create_account(api, headers, "Main bank", opening_balance="1000.00")
    wallet = create_account(api, headers, "Wallet", account_type="cash", opening_balance="100.00")
    salary = create_category(api, headers, "Salary", "income")
    food = create_category(api, headers, "Food", "expense")

    income_payload = {
        "transaction_type": "income",
        "account_id": bank["id"],
        "category_id": salary["id"],
        "amount": "500.00",
        "transaction_date": "2026-12-01",
        "description": "December salary",
    }
    income = create_transaction(api, headers, idempotency_key="salary-2026-12", **income_payload)
    assert income.status_code == 201, income.text
    assert (
        api.get(f"/api/v1/transactions/{income.json()['id']}", headers=headers).status_code == 200
    )
    repeated = create_transaction(api, headers, idempotency_key="salary-2026-12", **income_payload)
    assert repeated.status_code == 201
    assert repeated.json()["id"] == income.json()["id"]

    conflicting_replay = create_transaction(
        api,
        headers,
        idempotency_key="salary-2026-12",
        **{**income_payload, "amount": "501.00"},
    )
    assert conflicting_replay.status_code == 409

    expense = create_transaction(
        api,
        headers,
        transaction_type="expense",
        account_id=bank["id"],
        category_id=food["id"],
        amount="50.00",
        transaction_date="2026-12-02",
        description="Groceries",
    )
    assert expense.status_code == 201, expense.text

    transfer_payload = {
        "transaction_type": "transfer",
        "account_id": bank["id"],
        "to_account_id": wallet["id"],
        "amount": "200.00",
        "transaction_date": "2026-12-03",
        "description": "Cash withdrawal",
    }
    transfer = create_transaction(api, headers, idempotency_key="transfer-1", **transfer_payload)
    assert transfer.status_code == 201, transfer.text

    bank_after = api.get(f"/api/v1/accounts/{bank['id']}", headers=headers).json()
    wallet_after = api.get(f"/api/v1/accounts/{wallet['id']}", headers=headers).json()
    assert bank_after["current_balance"] == "1250.00"
    assert wallet_after["current_balance"] == "300.00"

    by_wallet = api.get(
        f"/api/v1/transactions?account_id={wallet['id']}&start_date=2026-12-03&end_date=2026-12-03",
        headers=headers,
    )
    assert by_wallet.status_code == 200
    assert by_wallet.json()["total"] == 1
    assert by_wallet.json()["items"][0]["id"] == transfer.json()["id"]

    page = api.get("/api/v1/transactions?limit=2&offset=0", headers=headers)
    assert page.status_code == 200
    assert page.json()["total"] == 3 and len(page.json()["items"]) == 2
    assert (
        api.get(
            "/api/v1/transactions?start_date=2026-12-04&end_date=2026-12-03", headers=headers
        ).status_code
        == 422
    )

    updated = api.patch(
        f"/api/v1/transactions/{expense.json()['id']}",
        headers=headers,
        json={"amount": "60.00", "description": "Weekly groceries"},
    )
    assert updated.status_code == 200
    assert updated.json()["amount"] == "60.00"
    bank_after_update = api.get(f"/api/v1/accounts/{bank['id']}", headers=headers).json()
    assert bank_after_update["current_balance"] == "1240.00"

    assert api.delete(f"/api/v1/accounts/{bank['id']}", headers=headers).status_code == 409
    assert api.delete(f"/api/v1/categories/{food['id']}", headers=headers).status_code == 409
    assert (
        api.patch(
            f"/api/v1/categories/{food['id']}", headers=headers, json={"is_archived": True}
        ).status_code
        == 200
    )
    assert (
        api.delete(f"/api/v1/transactions/{expense.json()['id']}", headers=headers).status_code
        == 204
    )
    bank_after_delete = api.get(f"/api/v1/accounts/{bank['id']}", headers=headers).json()
    assert bank_after_delete["current_balance"] == "1300.00"


def test_transaction_references_and_ledger_rules_reject_invalid_or_foreign_data(client) -> None:
    api, mailer = client
    first_headers = register_user(api, mailer, "first@example.com")
    second_headers = register_user(api, mailer, "second@example.com")
    first_account = create_account(api, first_headers, "First account")
    second_account = create_account(api, second_headers, "Second account")
    usd_account = create_account(api, first_headers, "USD account", currency="USD")
    expense_category = create_category(api, first_headers, "Bills", "expense")
    income_category = create_category(api, first_headers, "Income", "income")

    missing_idempotency_key = api.post(
        "/api/v1/transactions",
        headers=first_headers,
        json={
            "transaction_type": "expense",
            "account_id": first_account["id"],
            "amount": "1.00",
            "transaction_date": "2026-12-01",
        },
    )
    assert missing_idempotency_key.status_code == 422

    foreign_reference = create_transaction(
        api,
        first_headers,
        transaction_type="expense",
        account_id=second_account["id"],
        amount="10.00",
        transaction_date="2026-12-01",
    )
    assert foreign_reference.status_code == 404

    bad_transfer = create_transaction(
        api,
        first_headers,
        transaction_type="transfer",
        account_id=first_account["id"],
        to_account_id=first_account["id"],
        amount="10.00",
        transaction_date="2026-12-01",
    )
    assert bad_transfer.status_code == 422
    currency_transfer = create_transaction(
        api,
        first_headers,
        transaction_type="transfer",
        account_id=first_account["id"],
        to_account_id=usd_account["id"],
        amount="10.00",
        transaction_date="2026-12-01",
    )
    assert currency_transfer.status_code == 422

    bad_category = create_transaction(
        api,
        first_headers,
        transaction_type="expense",
        account_id=first_account["id"],
        category_id=income_category["id"],
        amount="10.00",
        transaction_date="2026-12-01",
    )
    assert bad_category.status_code == 422
    bad_amount = create_transaction(
        api,
        first_headers,
        transaction_type="expense",
        account_id=first_account["id"],
        category_id=expense_category["id"],
        amount="0.00",
        transaction_date="2026-12-01",
    )
    assert bad_amount.status_code == 422
    overprecision = create_transaction(
        api,
        first_headers,
        transaction_type="expense",
        account_id=first_account["id"],
        category_id=expense_category["id"],
        amount="1.001",
        transaction_date="2026-12-01",
    )
    assert overprecision.status_code == 422

    transaction = create_transaction(
        api,
        first_headers,
        transaction_type="expense",
        account_id=first_account["id"],
        category_id=expense_category["id"],
        amount="10.00",
        transaction_date="2026-12-01",
    )
    assert transaction.status_code == 201, transaction.text
    transaction_id = transaction.json()["id"]
    currency_change = api.patch(
        f"/api/v1/accounts/{first_account['id']}",
        headers=first_headers,
        json={"currency": "USD"},
    )
    assert currency_change.status_code == 409
    assert (
        api.get(
            f"/api/v1/transactions?account_id={first_account['id']}", headers=second_headers
        ).status_code
        == 404
    )
    assert (
        api.patch(
            f"/api/v1/transactions/{transaction_id}",
            headers=second_headers,
            json={"description": "Unauthorized"},
        ).status_code
        == 404
    )
    assert (
        api.delete(f"/api/v1/transactions/{transaction_id}", headers=second_headers).status_code
        == 404
    )
    assert (
        api.get(f"/api/v1/transactions/{transaction_id}", headers=second_headers).status_code == 404
    )

    archived_account = api.patch(
        f"/api/v1/accounts/{first_account['id']}",
        headers=first_headers,
        json={"is_archived": True},
    )
    assert archived_account.status_code == 200
    archived_use = create_transaction(
        api,
        first_headers,
        transaction_type="expense",
        account_id=first_account["id"],
        amount="1.00",
        transaction_date="2026-12-02",
    )
    assert archived_use.status_code == 409
    existing_edit = api.patch(
        f"/api/v1/transactions/{transaction_id}",
        headers=first_headers,
        json={"description": "Still editable"},
    )
    assert existing_edit.status_code == 200

    archived_category = api.patch(
        f"/api/v1/categories/{expense_category['id']}",
        headers=first_headers,
        json={"is_archived": True},
    )
    assert archived_category.status_code == 200
    archived_category_use = create_transaction(
        api,
        first_headers,
        transaction_type="expense",
        account_id=usd_account["id"],
        category_id=expense_category["id"],
        amount="1.00",
        transaction_date="2026-12-02",
    )
    assert archived_category_use.status_code == 409
