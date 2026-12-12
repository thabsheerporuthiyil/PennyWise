"""Integration tests for the separate, owner-scoped personal-debt ledger."""

import asyncio
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Settings
from app.database.base import Base
from app.database.models import User  # noqa: F401
from app.main import create_app


class FakeEmailSender:
    is_configured = True

    async def send_verification(self, email: str, code: str, ttl_minutes: int) -> None:
        self.code = code

    async def send_password_reset(self, email: str, token: str) -> None:
        self.token = token


@pytest.fixture
def client(tmp_path: Path) -> Iterator[tuple[TestClient, FakeEmailSender]]:
    database_url = f"sqlite+aiosqlite:///{tmp_path / 'debts.db'}"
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


def create_debt(api: TestClient, headers: dict[str, str], **fields) -> dict:
    response = api.post(
        "/api/v1/debts",
        headers=headers,
        json={
            "person_name": "  Alex  ",
            "direction": "owed_to_me",
            "amount": "100.00",
            "debt_date": "2026-12-01",
            **fields,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def add_payment(
    api: TestClient,
    headers: dict[str, str],
    debt_id: str,
    amount: str,
    key: str,
):
    return api.post(
        f"/api/v1/debts/{debt_id}/payments",
        headers={**headers, "Idempotency-Key": key},
        json={"amount": amount, "payment_date": "2026-12-08", "note": "Cash received"},
    )


def test_debts_are_authenticated_and_scoped_to_the_owner(client) -> None:
    api, mailer = client
    assert api.get("/api/v1/debts").status_code == 401
    owner = register_user(api, mailer, "debt-owner@example.com")
    other = register_user(api, mailer, "debt-other@example.com")
    debt = create_debt(api, owner, currency="inr", due_date="2027-01-15", description="Dinner")

    assert debt["person_name"] == "Alex"
    assert debt["currency"] == "INR"
    assert debt["status"] == "open"
    assert debt["paid_amount"] == "0.00"
    assert debt["remaining_amount"] == "100.00"
    assert api.get(f"/api/v1/debts/{debt['id']}", headers=other).status_code == 404
    assert (
        api.patch(f"/api/v1/debts/{debt['id']}", headers=other, json={"amount": "5"}).status_code
        == 404
    )
    assert api.get("/api/v1/debts/summary", headers=other).json() == {"currencies": []}


def test_partial_settlement_idempotency_and_reopening_on_correction(client) -> None:
    api, mailer = client
    headers = register_user(api, mailer, "debt-payments@example.com")
    debt = create_debt(api, headers, amount="100.00")
    debt_id = debt["id"]

    first = add_payment(api, headers, debt_id, "40.00", "payment-key-0001")
    assert first.status_code == 201, first.text
    replay = add_payment(api, headers, debt_id, "40.00", "payment-key-0001")
    assert replay.status_code == 201
    assert replay.json()["id"] == first.json()["id"]
    assert add_payment(api, headers, debt_id, "41.00", "payment-key-0001").status_code == 409

    detail = api.get(f"/api/v1/debts/{debt_id}", headers=headers).json()
    assert detail["status"] == "partially_settled"
    assert detail["remaining_amount"] == "60.00"
    assert len(detail["payments"]) == 1
    assert add_payment(api, headers, debt_id, "61.00", "payment-key-0002").status_code == 409

    final = add_payment(api, headers, debt_id, "60.00", "payment-key-0003")
    assert final.status_code == 201, final.text
    assert api.get(f"/api/v1/debts/{debt_id}", headers=headers).json()["status"] == "settled"
    assert api.get("/api/v1/debts/summary", headers=headers).json() == {"currencies": []}

    corrected = api.delete(
        f"/api/v1/debts/{debt_id}/payments/{final.json()['id']}", headers=headers
    )
    assert corrected.status_code == 200, corrected.text
    assert corrected.json()["status"] == "partially_settled"
    assert corrected.json()["remaining_amount"] == "60.00"
    assert len(corrected.json()["payments"]) == 2
    voided = next(
        payment for payment in corrected.json()["payments"] if payment["id"] == final.json()["id"]
    )
    assert voided["is_voided"] is True
    assert add_payment(api, headers, debt_id, "60.00", "payment-key-0003").status_code == 409
    assert (
        api.patch(f"/api/v1/debts/{debt_id}", headers=headers, json={"amount": "39.00"}).status_code
        == 409
    )
    assert (
        api.patch(
            f"/api/v1/debts/{debt_id}", headers=headers, json={"direction": "i_owe"}
        ).status_code
        == 409
    )
    unchanged = api.patch(
        f"/api/v1/debts/{debt_id}",
        headers=headers,
        json={"direction": "owed_to_me", "currency": "INR"},
    )
    assert unchanged.status_code == 200, unchanged.text


def test_validation_filters_archive_and_summary_by_currency(client) -> None:
    api, mailer = client
    headers = register_user(api, mailer, "debt-rules@example.com")
    assert (
        api.post(
            "/api/v1/debts",
            headers=headers,
            json={"person_name": "  ", "direction": "owed_to_me", "amount": "1"},
        ).status_code
        == 422
    )
    assert (
        api.post(
            "/api/v1/debts",
            headers=headers,
            json={"person_name": "A", "direction": "i_owe", "amount": "0"},
        ).status_code
        == 422
    )

    owed = create_debt(api, headers, due_date="2027-02-01", amount="100.00")
    i_owe = create_debt(
        api, headers, person_name="Sam", direction="i_owe", amount="50.00", currency="USD"
    )
    filtered = api.get("/api/v1/debts?direction=i_owe&status=open&person=Sam", headers=headers)
    assert filtered.status_code == 200
    assert [item["id"] for item in filtered.json()["items"]] == [i_owe["id"]]
    summary = api.get("/api/v1/debts/summary", headers=headers).json()["currencies"]
    assert summary == [
        {"currency": "INR", "owed_to_me": "100.00", "i_owe": "0.00"},
        {"currency": "USD", "owed_to_me": "0.00", "i_owe": "50.00"},
    ]
    assert (
        api.patch(
            f"/api/v1/debts/{owed['id']}", headers=headers, json={"is_archived": True}
        ).status_code
        == 200
    )
    assert (
        add_payment(api, headers, owed["id"], "1.00", "archived-debt-key-0001").status_code == 409
    )
    assert api.get("/api/v1/debts", headers=headers).json()["total"] == 1
    assert api.get("/api/v1/debts?include_archived=true", headers=headers).json()["total"] == 2


def test_delete_debt_removes_its_settlement_history_and_is_owner_scoped(client) -> None:
    api, mailer = client
    owner = register_user(api, mailer, "debt-delete-owner@example.com")
    other = register_user(api, mailer, "debt-delete-other@example.com")
    debt = create_debt(api, owner, amount="80.00")
    payment = add_payment(api, owner, debt["id"], "20.00", "debt-delete-payment-0001")
    assert payment.status_code == 201, payment.text

    denied = api.delete(f"/api/v1/debts/{debt['id']}", headers=other)
    assert denied.status_code == 404
    assert api.get(f"/api/v1/debts/{debt['id']}", headers=owner).status_code == 200

    deleted = api.delete(f"/api/v1/debts/{debt['id']}", headers=owner)
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert api.get(f"/api/v1/debts/{debt['id']}", headers=owner).status_code == 404
    assert api.get("/api/v1/debts", headers=owner).json()["total"] == 0
    assert api.get("/api/v1/debts/summary", headers=owner).json() == {"currencies": []}
    assert api.delete(f"/api/v1/debts/{debt['id']}", headers=owner).status_code == 404


def test_debt_records_never_change_finance_balances_or_analytics(client) -> None:
    api, mailer = client
    headers = register_user(api, mailer, "debt-isolation@example.com")
    account_response = api.post(
        "/api/v1/accounts",
        headers=headers,
        json={"name": "Wallet", "account_type": "cash", "opening_balance": "75.00"},
    )
    assert account_response.status_code == 201
    account_id = account_response.json()["id"]

    create_debt(api, headers, amount="300.00")
    debt = api.get("/api/v1/debts", headers=headers).json()["items"][0]
    settlement = add_payment(api, headers, debt["id"], "25.00", "isolation-key-0001")
    assert settlement.status_code == 201

    account = api.get(f"/api/v1/accounts/{account_id}", headers=headers)
    analytics = api.get("/api/v1/analytics/overview?months=3&currency=INR", headers=headers)
    assert account.json()["current_balance"] == "75.00"
    assert analytics.status_code == 200
    assert analytics.json()["income_total"] == "0.00"
    assert analytics.json()["expense_total"] == "0.00"
