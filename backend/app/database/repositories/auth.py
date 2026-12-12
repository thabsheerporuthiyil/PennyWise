"""Persistence operations for authentication users, sessions, and action tokens."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.models import AuthActionToken, AuthSession, User


class AuthRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def user_by_email(self, email: str) -> User | None:
        result = await self.session.execute(select(User).where(User.email == email))
        return result.scalar_one_or_none()

    async def user_by_id(self, user_id: UUID) -> User | None:
        result = await self.session.execute(select(User).where(User.id == user_id))
        return result.scalar_one_or_none()

    async def create_user(self, *, email: str, password_hash: str, display_name: str) -> User:
        user = User(email=email, password_hash=password_hash, display_name=display_name)
        self.session.add(user)
        await self.session.flush()
        return user

    async def supersede_action_tokens(self, user_id: UUID, purpose: str, *, now: datetime) -> None:
        await self.session.execute(
            update(AuthActionToken)
            .where(
                AuthActionToken.user_id == user_id,
                AuthActionToken.purpose == purpose,
                AuthActionToken.consumed_at.is_(None),
            )
            .values(consumed_at=now)
        )
        await self.session.execute(
            delete(AuthActionToken).where(
                AuthActionToken.user_id == user_id,
                AuthActionToken.expires_at <= now,
            )
        )

    async def action_token(
        self, token_hash: str, *, for_update: bool = False
    ) -> AuthActionToken | None:
        statement = select(AuthActionToken).where(AuthActionToken.token_hash == token_hash)
        if for_update:
            statement = statement.with_for_update()
        result = await self.session.execute(statement)
        return result.scalar_one_or_none()

    async def latest_action_token(
        self, user_id: UUID, purpose: str, *, for_update: bool = False
    ) -> AuthActionToken | None:
        statement = (
            select(AuthActionToken)
            .where(AuthActionToken.user_id == user_id, AuthActionToken.purpose == purpose)
            .order_by(AuthActionToken.created_at.desc())
            .limit(1)
        )
        if for_update:
            statement = statement.with_for_update()
        result = await self.session.execute(statement)
        return result.scalar_one_or_none()

    async def session_by_refresh_hash(
        self, token_hash: str, *, for_update: bool = False
    ) -> AuthSession | None:
        statement = select(AuthSession).where(AuthSession.refresh_token_hash == token_hash)
        if for_update:
            statement = statement.with_for_update()
        result = await self.session.execute(statement)
        return result.scalar_one_or_none()

    async def session_and_user_by_refresh_hash(
        self, token_hash: str
    ) -> tuple[AuthSession, User] | None:
        result = await self.session.execute(
            select(AuthSession, User)
            .join(User, User.id == AuthSession.user_id)
            .where(AuthSession.refresh_token_hash == token_hash)
            .with_for_update(of=AuthSession)
        )
        return result.one_or_none()

    async def active_session_and_user(
        self, *, session_id: UUID, user_id: UUID, now: datetime
    ) -> tuple[AuthSession, User] | None:
        result = await self.session.execute(
            select(AuthSession, User)
            .join(User, User.id == AuthSession.user_id)
            .where(
                AuthSession.id == session_id,
                AuthSession.user_id == user_id,
                AuthSession.revoked_at.is_(None),
                AuthSession.expires_at > now,
                User.is_active.is_(True),
            )
        )
        return result.one_or_none()

    async def revoke_session(self, session: AuthSession, *, now: datetime) -> None:
        session.revoked_at = now

    async def revoke_family(self, family_id: UUID, *, now: datetime) -> None:
        await self.session.execute(
            update(AuthSession)
            .where(AuthSession.family_id == family_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )

    async def revoke_user_sessions(self, user_id: UUID, *, now: datetime) -> None:
        await self.session.execute(
            update(AuthSession)
            .where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
