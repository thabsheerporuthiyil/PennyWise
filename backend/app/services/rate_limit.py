"""Database-backed, privacy-preserving fixed-window rate limiting for auth endpoints."""

import hashlib
import hmac
from datetime import UTC, datetime

from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth_errors import AuthRateLimitExceeded
from app.core.config import Settings
from app.database.models import AuthRateLimit


class AuthRateLimiter:
    def __init__(self, session: AsyncSession, settings: Settings) -> None:
        if settings.jwt_secret_key is None:
            raise RuntimeError("JWT_SECRET_KEY is not configured")
        self.session = session
        self.key = settings.jwt_secret_key.get_secret_value().encode("utf-8")

    async def consume(
        self,
        *,
        action: str,
        identity: str,
        limit: int,
        window_seconds: int,
        now: datetime | None = None,
    ) -> None:
        current = now or datetime.now(UTC)
        epoch = int(current.timestamp())
        bucket_start = epoch - epoch % window_seconds
        retry_after = window_seconds - (epoch - bucket_start)
        payload = f"{action}\0{identity.casefold()}\0{bucket_start}".encode()
        bucket_key = hmac.new(self.key, payload, hashlib.sha256).hexdigest()
        expires_at = datetime.fromtimestamp(bucket_start + (2 * window_seconds), UTC)

        dialect = self.session.bind.dialect.name if self.session.bind is not None else ""
        await self.session.execute(delete(AuthRateLimit).where(AuthRateLimit.expires_at <= current))
        if dialect == "postgresql":
            insert = pg_insert
        elif dialect == "sqlite":
            insert = sqlite_insert
        else:
            insert = None
        if insert is None:
            raise RuntimeError(f"Unsupported database dialect for auth rate limiting: {dialect}")

        statement = insert(AuthRateLimit).values(
            bucket_key=bucket_key,
            attempts=1,
            expires_at=expires_at,
        )
        statement = statement.on_conflict_do_update(
            index_elements=[AuthRateLimit.bucket_key],
            set_={"attempts": AuthRateLimit.attempts + 1},
        ).returning(AuthRateLimit.attempts)
        result = await self.session.execute(statement)
        attempts = result.scalar_one()
        await self.session.commit()
        if attempts > limit:
            raise AuthRateLimitExceeded(retry_after)
