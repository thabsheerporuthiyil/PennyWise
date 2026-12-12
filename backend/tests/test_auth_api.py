"""API integration coverage for the first-party auth lifecycle."""

import asyncio
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, update
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import Settings
from app.database.base import Base
from app.database.models import AuthActionToken, AuthRateLimit, AuthSession, User  # noqa: F401
from app.main import create_app


class FakeEmailSender:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str]] = []

    @property
    def is_configured(self) -> bool:
        return True

    async def send_verification(self, email: str, code: str, ttl_minutes: int) -> None:
        self.sent.append(("verify", email, code))

    async def send_password_reset(self, email: str, token: str) -> None:
        self.sent.append(("reset", email, token))


@pytest.fixture
def client(tmp_path: Path) -> Iterator[tuple[TestClient, FakeEmailSender]]:
    database_url = f"sqlite+aiosqlite:///{tmp_path / 'auth.db'}"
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
    app = create_app(settings, mailer)
    with TestClient(app) as test_client:
        yield test_client, mailer


def _register_and_verify(client: TestClient, mailer: FakeEmailSender) -> None:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "ada@example.com", "password": "Correct horse 123!", "display_name": "Ada"},
    )
    assert response.status_code == 202
    assert len(mailer.sent) == 1
    assert mailer.sent[-1][0] == "verify"
    assert len(mailer.sent[-1][2]) == 6 and mailer.sent[-1][2].isdigit()
    assert mailer.sent[-1][2] not in response.text
    response = client.post(
        "/api/v1/auth/verify-email",
        json={"email": "ada@example.com", "code": mailer.sent[-1][2]},
    )
    assert response.status_code == 200
    assert response.json()["email_verified"] is True


def test_registration_verification_login_refresh_reuse_and_logout(client) -> None:
    api, mailer = client
    registration = api.post(
        "/api/v1/auth/register",
        json={"email": "ada@example.com", "password": "Correct horse 123!", "display_name": "Ada"},
    )
    assert registration.status_code == 202

    unverified_login = api.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "Correct horse 123!"}
    )
    assert unverified_login.status_code == 403

    code = mailer.sent[-1][2]
    verified = api.post(
        "/api/v1/auth/verify-email", json={"email": "ada@example.com", "code": code}
    )
    verified.raise_for_status()
    assert (
        api.post(
            "/api/v1/auth/verify-email", json={"email": "ada@example.com", "code": code}
        ).status_code
        == 200
    )
    login = api.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "Correct horse 123!"}
    )
    assert login.status_code == 200
    assert login.json()["token_type"] == "bearer"
    first_refresh = api.cookies.get("pennywise_refresh")
    assert first_refresh
    assert "httponly" in login.headers["set-cookie"].lower()

    me = api.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"}
    )
    assert me.status_code == 200
    assert me.json()["email"] == "ada@example.com"

    rotated = api.post("/api/v1/auth/refresh")
    assert rotated.status_code == 200
    second_refresh = api.cookies.get("pennywise_refresh")
    assert second_refresh and second_refresh != first_refresh

    # Replaying the rotated-away token revokes the entire refresh-token family.
    api.cookies.clear()
    api.cookies.set("pennywise_refresh", first_refresh, path="/api/v1/auth")
    replay = api.post("/api/v1/auth/refresh")
    assert replay.status_code == 401
    invalidated = api.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {rotated.json()['access_token']}"}
    )
    assert invalidated.status_code == 401


def test_password_recovery_is_generic_consumable_and_revokes_sessions(client) -> None:
    api, mailer = client
    _register_and_verify(api, mailer)
    login = api.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "Correct horse 123!"}
    )
    assert login.status_code == 200
    access_token = login.json()["access_token"]

    forgot = api.post("/api/v1/auth/password/forgot", json={"email": "ada@example.com"})
    assert forgot.status_code == 202
    token = mailer.sent[-1][2]
    reset = api.post(
        "/api/v1/auth/password/reset",
        json={"token": token, "new_password": "Another secure 456!"},
    )
    assert reset.status_code == 200
    assert (
        api.post(
            "/api/v1/auth/password/reset",
            json={"token": token, "new_password": "Another secure 456!"},
        ).status_code
        == 400
    )
    assert (
        api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access_token}"}).status_code
        == 401
    )

    assert (
        api.post(
            "/api/v1/auth/login",
            json={"email": "ada@example.com", "password": "Another secure 456!"},
        ).status_code
        == 200
    )

    missing_email = api.post("/api/v1/auth/password/forgot", json={"email": "nobody@example.com"})
    assert missing_email.status_code == 202
    assert missing_email.json() == forgot.json()


def test_change_password_requires_auth_and_invalidates_sessions(client) -> None:
    api, mailer = client
    _register_and_verify(api, mailer)
    login = api.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "Correct horse 123!"}
    )
    changed = api.post(
        "/api/v1/auth/password/change",
        headers={"Authorization": f"Bearer {login.json()['access_token']}"},
        json={"current_password": "Correct horse 123!", "new_password": "Changed password 789!"},
    )
    assert changed.status_code == 200
    assert (
        api.get(
            "/api/v1/auth/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"}
        ).status_code
        == 401
    )
    assert (
        api.post(
            "/api/v1/auth/login",
            json={"email": "ada@example.com", "password": "Changed password 789!"},
        ).status_code
        == 200
    )


def test_resend_verification_logout_and_logout_all(client) -> None:
    api, mailer = client
    assert (
        api.post(
            "/api/v1/auth/register",
            json={
                "email": "ada@example.com",
                "password": "Correct horse 123!",
                "display_name": "Ada",
            },
        ).status_code
        == 202
    )
    old_verification_token = mailer.sent[-1][2]
    assert (
        api.post("/api/v1/auth/resend-verification", json={"email": "ada@example.com"}).status_code
        == 202
    )
    new_verification_token = mailer.sent[-1][2]
    assert new_verification_token != old_verification_token
    assert (
        api.post(
            "/api/v1/auth/verify-email",
            json={"email": "ada@example.com", "code": old_verification_token},
        ).status_code
        == 400
    )
    api.post(
        "/api/v1/auth/verify-email",
        json={"email": "ada@example.com", "code": new_verification_token},
    ).raise_for_status()

    login = api.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "Correct horse 123!"}
    )
    assert login.status_code == 200
    access_token = login.json()["access_token"]
    assert api.post("/api/v1/auth/logout").status_code == 204
    assert (
        api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access_token}"}).status_code
        == 401
    )

    login = api.post(
        "/api/v1/auth/login", json={"email": "ada@example.com", "password": "Correct horse 123!"}
    )
    assert login.status_code == 200
    access_token = login.json()["access_token"]
    assert (
        api.post(
            "/api/v1/auth/logout-all", headers={"Authorization": f"Bearer {access_token}"}
        ).status_code
        == 204
    )
    assert (
        api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access_token}"}).status_code
        == 401
    )


def test_expired_verification_code_has_recovery_path(client, tmp_path: Path) -> None:
    api, mailer = client
    registration = api.post(
        "/api/v1/auth/register",
        json={
            "email": "expired@example.com",
            "password": "Correct horse 123!",
            "display_name": "Expired",
        },
    )
    assert registration.status_code == 202
    assert registration.json()["expires_in"] == 600
    expired_code = mailer.sent[-1][2]
    wrong_code = "000000" if expired_code != "000000" else "000001"

    wrong = api.post(
        "/api/v1/auth/verify-email",
        json={"email": "expired@example.com", "code": wrong_code},
    )
    assert wrong.status_code == 400
    assert wrong.json()["code"] == "verification_code_rejected"

    async def expire_verification_code() -> None:
        engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'auth.db'}")
        try:
            async with engine.begin() as connection:
                await connection.execute(
                    update(AuthActionToken)
                    .where(AuthActionToken.purpose == "email_verification")
                    .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
                )
        finally:
            await engine.dispose()

    asyncio.run(expire_verification_code())
    expired = api.post(
        "/api/v1/auth/verify-email",
        json={"email": "expired@example.com", "code": expired_code},
    )
    assert expired.status_code == 400
    assert expired.json()["code"] == "verification_code_rejected"
    assert "expired" in expired.json()["detail"].lower()

    resend = api.post("/api/v1/auth/resend-verification", json={"email": "expired@example.com"})
    assert resend.status_code == 202
    assert resend.json()["expires_in"] == 600
    replacement_code = mailer.sent[-1][2]
    assert replacement_code != expired_code

    old_code = api.post(
        "/api/v1/auth/verify-email",
        json={"email": "expired@example.com", "code": expired_code},
    )
    assert old_code.status_code == 400
    assert old_code.json()["code"] == "verification_code_rejected"

    replacement = api.post(
        "/api/v1/auth/verify-email",
        json={"email": "expired@example.com", "code": replacement_code},
    )
    assert replacement.status_code == 200
    assert replacement.json()["email_verified"] is True


def test_verification_attempt_limit_returns_retry_after(client) -> None:
    api, mailer = client
    registration = api.post(
        "/api/v1/auth/register",
        json={
            "email": "rate-limit@example.com",
            "password": "Correct horse 123!",
            "display_name": "Rate limit",
        },
    )
    assert registration.status_code == 202
    actual_code = mailer.sent[-1][2]
    wrong_code = "000000" if actual_code != "000000" else "000001"
    for _ in range(5):
        response = api.post(
            "/api/v1/auth/verify-email",
            json={"email": "rate-limit@example.com", "code": wrong_code},
        )
        assert response.status_code == 400

    response = api.post(
        "/api/v1/auth/verify-email",
        json={"email": "rate-limit@example.com", "code": wrong_code},
    )
    assert response.status_code == 429
    assert int(response.headers["retry-after"]) > 0


def test_password_requires_eight_characters_but_no_complexity_mix(client) -> None:
    api, _ = client
    accepted = api.post(
        "/api/v1/auth/register",
        json={"email": "eight@example.com", "password": "12345678", "display_name": "Eight"},
    )
    assert accepted.status_code == 202

    rejected = api.post(
        "/api/v1/auth/register",
        json={"email": "seven@example.com", "password": "1234567", "display_name": "Seven"},
    )
    assert rejected.status_code == 422


def test_bad_credentials_action_token_and_rate_limit(client) -> None:
    api, _ = client
    assert (
        api.post(
            "/api/v1/auth/login", json={"email": "no@example.com", "password": "wrong"}
        ).status_code
        == 401
    )
    assert (
        api.post(
            "/api/v1/auth/verify-email",
            json={"email": "unknown@example.com", "code": "123456"},
        ).status_code
        == 400
    )

    limited = None
    for _ in range(22):
        limited = api.post(
            "/api/v1/auth/login",
            json={"email": "other@example.com", "password": "Not a valid password"},
        )
    assert limited is not None and limited.status_code == 429
    assert "retry-after" in limited.headers
