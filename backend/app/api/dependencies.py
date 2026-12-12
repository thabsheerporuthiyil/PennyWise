"""FastAPI dependencies for database sessions and authenticated identities."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.security import decode_access_token
from app.database.models import User
from app.database.repositories.auth import AuthRepository
from app.integrations.email import EmailSender
from app.services.auth import AuthService
from app.services.debts import DebtService
from app.services.finance import FinanceService

bearer_scheme = HTTPBearer(auto_error=False, scheme_name="JWTBearer")


async def get_db(request: Request) -> AsyncIterator[AsyncSession]:
    factory: async_sessionmaker[AsyncSession] | None = getattr(
        request.app.state, "session_factory", None
    )
    if factory is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database operations are unavailable.",
        )
    async with factory() as session:
        yield session


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_email_sender(request: Request) -> EmailSender:
    return request.app.state.email_sender


def get_client_ip(request: Request) -> str:
    # Use ASGI's peer address. Forwarded headers must only be enabled behind trusted proxies.
    return request.client.host if request.client is not None else "unknown"


def get_auth_service(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AuthService:
    return AuthService(
        session,
        request.app.state.settings,
        request.app.state.email_sender,
        client_ip=get_client_ip(request),
    )


async def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> User:
    settings: Settings = request.app.state.settings
    if settings.jwt_secret_key is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is not configured.",
        )
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    claims = decode_access_token(settings, credentials.credentials)
    if claims is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    result = await AuthRepository(session).active_session_and_user(
        session_id=claims.session_id,
        user_id=claims.user_id,
        now=datetime.now(UTC),
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = result[1]
    if user.email_verified_at is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Email verification required.",
        )
    return user


def get_finance_service(
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> FinanceService:
    return FinanceService(session, current_user.id)


def get_debt_service(
    session: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> DebtService:
    return DebtService(session, current_user.id)
