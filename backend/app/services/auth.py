"""First-party authentication workflows and token lifecycle."""

import hmac
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth_errors import (
    AuthConfigurationError,
    EmailDeliveryUnavailable,
    EmailVerificationRequired,
    InvalidActionToken,
    InvalidCredentials,
    PasswordReuseRejected,
    RefreshTokenRejected,
    VerificationCodeRejected,
)
from app.core.config import Settings
from app.core.security import (
    decode_access_token,
    hash_email_verification_code,
    hash_password,
    hash_token,
    issue_access_token,
    new_email_verification_code,
    new_opaque_token,
    verify_password,
)
from app.database.models import AuthActionToken, AuthSession, User
from app.database.repositories.auth import AuthRepository
from app.integrations.email import EmailSender
from app.services.rate_limit import AuthRateLimiter

GENERIC_EMAIL_MESSAGE = "If the address is eligible, PennyWise will send an email with next steps."


@dataclass(frozen=True, slots=True)
class TokenPair:
    access_token: str
    refresh_token: str
    expires_in: int


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _normalize_email(email: str) -> str:
    return email.strip().casefold()


class AuthService:
    def __init__(
        self,
        session: AsyncSession,
        settings: Settings,
        email_sender: EmailSender,
        *,
        client_ip: str,
    ) -> None:
        if settings.jwt_secret_key is None:
            raise AuthConfigurationError()
        self.session = session
        self.settings = settings
        self.email_sender = email_sender
        self.client_ip = client_ip or "unknown"
        self.repository = AuthRepository(session)
        self.rate_limiter = AuthRateLimiter(session, settings)

    async def register(self, *, email: str, password: str, display_name: str) -> str:
        self._require_email_delivery()
        normalized_email = _normalize_email(email)
        await self._limit("register-ip", self.client_ip, 10, 3600)
        await self._limit("register-email", normalized_email, 5, 3600)

        # Hash before lookup so a registered address does not take a cheap timing path.
        password_hash_value = hash_password(password)
        user = await self.repository.user_by_email(normalized_email)
        if user is not None and (user.email_verified_at is not None or not user.is_active):
            return GENERIC_EMAIL_MESSAGE

        code = new_email_verification_code()
        now = _utcnow()
        try:
            if user is None:
                user = await self.repository.create_user(
                    email=normalized_email,
                    password_hash=password_hash_value,
                    display_name=display_name,
                )
            else:
                user.password_hash = password_hash_value
                user.display_name = display_name
            await self._issue_action_token(user.id, "email_verification", code, now)
            await self.session.commit()
        except IntegrityError:
            await self.session.rollback()
            return GENERIC_EMAIL_MESSAGE

        await self.email_sender.send_verification(
            normalized_email, code, self.settings.email_verification_ttl_minutes
        )
        return GENERIC_EMAIL_MESSAGE

    async def resend_verification(self, *, email: str) -> str:
        self._require_email_delivery()
        normalized_email = _normalize_email(email)
        await self._limit("resend-verification-ip", self.client_ip, 10, 3600)
        await self._limit("resend-verification-email", normalized_email, 3, 3600)

        user = await self.repository.user_by_email(normalized_email)
        if user is None or user.email_verified_at is not None or not user.is_active:
            return GENERIC_EMAIL_MESSAGE

        code = new_email_verification_code()
        now = _utcnow()
        await self._issue_action_token(user.id, "email_verification", code, now)
        await self.session.commit()
        await self.email_sender.send_verification(
            normalized_email, code, self.settings.email_verification_ttl_minutes
        )
        return GENERIC_EMAIL_MESSAGE

    async def verify_email(self, *, email: str, code: str) -> User:
        normalized_email = _normalize_email(email)
        await self.rate_limiter.consume(
            action="verify-email-ip",
            identity=f"ip:{self.client_ip}",
            limit=30,
            window_seconds=900,
        )
        await self.rate_limiter.consume(
            action="verify-email-address",
            identity=f"email:{normalized_email}",
            limit=5,
            window_seconds=900,
        )
        user = await self.repository.user_by_email(normalized_email)
        if user is None or not user.is_active:
            raise VerificationCodeRejected()
        action = await self.repository.latest_action_token(
            user.id, "email_verification", for_update=True
        )
        now = _utcnow()
        if (
            action is None
            or _aware(action.expires_at) <= now
            or not hmac.compare_digest(
                action.token_hash,
                self._hash_email_code(code, user.id, action.id),
            )
        ):
            raise VerificationCodeRejected()
        if action.consumed_at is not None:
            if user.email_verified_at is not None:
                return user
            raise VerificationCodeRejected()
        user.email_verified_at = now
        action.consumed_at = now
        await self.session.commit()
        return user

    async def login(self, *, email: str, password: str) -> TokenPair:
        normalized_email = _normalize_email(email)
        await self._limit("login-ip", self.client_ip, 20, 900)
        await self._limit("login-email", normalized_email, 10, 900)
        user = await self.repository.user_by_email(normalized_email)
        if user is None or not user.is_active or not verify_password(password, user.password_hash):
            raise InvalidCredentials()
        if user.email_verified_at is None:
            raise EmailVerificationRequired()

        now = _utcnow()
        refresh_token = new_opaque_token()
        auth_session = AuthSession(
            id=uuid4(),
            user_id=user.id,
            family_id=uuid4(),
            refresh_token_hash=hash_token(refresh_token),
            expires_at=now + timedelta(days=self.settings.refresh_token_ttl_days),
        )
        self.session.add(auth_session)
        await self.session.commit()
        access_token = issue_access_token(self.settings, user.id, auth_session.id)
        return TokenPair(access_token.encoded, refresh_token, access_token.expires_in)

    async def refresh(self, *, refresh_token: str | None) -> TokenPair:
        await self.rate_limiter.consume(
            action="refresh-ip",
            identity=f"ip:{self.client_ip}",
            limit=60,
            window_seconds=900,
        )
        if not refresh_token:
            raise RefreshTokenRejected()
        session_and_user = await self.repository.session_and_user_by_refresh_hash(
            hash_token(refresh_token)
        )
        now = _utcnow()
        if session_and_user is None:
            raise RefreshTokenRejected()
        auth_session, user = session_and_user
        if auth_session.revoked_at is not None:
            # A rotated token was replayed: revoke the whole family, including its latest token.
            await self.repository.revoke_family(auth_session.family_id, now=now)
            await self.session.commit()
            raise RefreshTokenRejected()
        if _aware(auth_session.expires_at) <= now:
            await self.repository.revoke_session(auth_session, now=now)
            await self.session.commit()
            raise RefreshTokenRejected()

        if not user.is_active or user.email_verified_at is None:
            await self.repository.revoke_family(auth_session.family_id, now=now)
            await self.session.commit()
            raise RefreshTokenRejected()

        next_refresh_token = new_opaque_token()
        next_session = AuthSession(
            id=uuid4(),
            user_id=user.id,
            family_id=auth_session.family_id,
            refresh_token_hash=hash_token(next_refresh_token),
            expires_at=now + timedelta(days=self.settings.refresh_token_ttl_days),
        )
        # PostgreSQL enforces this self-referencing FK immediately. Insert the
        # replacement row before linking the old session to it.
        self.session.add(next_session)
        await self.session.flush()

        auth_session.revoked_at = now
        auth_session.last_used_at = now
        auth_session.replaced_by_session_id = next_session.id
        await self.session.commit()
        access_token = issue_access_token(self.settings, user.id, next_session.id)
        return TokenPair(access_token.encoded, next_refresh_token, access_token.expires_in)

    async def logout(self, *, refresh_token: str | None) -> None:
        if not refresh_token:
            return
        auth_session = await self.repository.session_by_refresh_hash(
            hash_token(refresh_token), for_update=True
        )
        if auth_session is not None and auth_session.revoked_at is None:
            auth_session.revoked_at = _utcnow()
            await self.session.commit()

    async def logout_all(self, *, user_id: UUID) -> None:
        await self.repository.revoke_user_sessions(user_id, now=_utcnow())
        await self.session.commit()

    async def request_password_reset(self, *, email: str) -> str:
        self._require_email_delivery()
        normalized_email = _normalize_email(email)
        await self._limit("forgot-password-ip", self.client_ip, 10, 3600)
        await self._limit("forgot-password-email", normalized_email, 3, 3600)
        user = await self.repository.user_by_email(normalized_email)
        if user is None or not user.is_active or user.email_verified_at is None:
            return GENERIC_EMAIL_MESSAGE

        raw_token = new_opaque_token()
        now = _utcnow()
        await self._issue_action_token(user.id, "password_reset", raw_token, now)
        await self.session.commit()
        await self.email_sender.send_password_reset(normalized_email, raw_token)
        return GENERIC_EMAIL_MESSAGE

    async def reset_password(self, *, token: str, new_password: str) -> None:
        await self._limit("reset-password-ip", self.client_ip, 20, 3600)
        action = await self.repository.action_token(hash_token(token), for_update=True)
        now = _utcnow()
        if (
            action is None
            or action.purpose != "password_reset"
            or action.consumed_at is not None
            or _aware(action.expires_at) <= now
        ):
            raise InvalidActionToken()

        user = await self.repository.user_by_id(action.user_id)
        if user is None or not user.is_active:
            raise InvalidActionToken()
        user.password_hash = hash_password(new_password)
        action.consumed_at = now
        await self.repository.revoke_user_sessions(user.id, now=now)
        await self.session.commit()

    async def change_password(
        self, *, user_id: UUID, current_password: str, new_password: str
    ) -> None:
        await self._limit("change-password-ip", self.client_ip, 10, 3600)
        user = await self.repository.user_by_id(user_id)
        if user is None or not verify_password(current_password, user.password_hash):
            raise InvalidCredentials()
        if verify_password(new_password, user.password_hash):
            raise PasswordReuseRejected()
        user.password_hash = hash_password(new_password)
        await self.repository.revoke_user_sessions(user_id, now=_utcnow())
        await self.session.commit()

    async def authenticate_access_token(self, token: str) -> User | None:
        claims = decode_access_token(self.settings, token)
        if claims is None:
            return None
        result = await self.repository.active_session_and_user(
            session_id=claims.session_id,
            user_id=claims.user_id,
            now=_utcnow(),
        )
        return result[1] if result is not None else None

    async def _issue_action_token(
        self, user_id: UUID, purpose: str, raw_token: str, now: datetime
    ) -> None:
        await self.repository.supersede_action_tokens(user_id, purpose, now=now)
        if purpose == "email_verification":
            expires_at = now + timedelta(minutes=self.settings.email_verification_ttl_minutes)
        else:
            expires_at = now + timedelta(minutes=self.settings.password_reset_ttl_minutes)
        action_id = uuid4()
        stored_hash = (
            self._hash_email_code(raw_token, user_id, action_id)
            if purpose == "email_verification"
            else hash_token(raw_token)
        )
        self.session.add(
            AuthActionToken(
                id=action_id,
                user_id=user_id,
                purpose=purpose,
                token_hash=stored_hash,
                created_at=now,
                expires_at=expires_at,
            )
        )

    def _hash_email_code(self, code: str, user_id: UUID, action_id: UUID) -> str:
        assert self.settings.jwt_secret_key is not None
        return hash_email_verification_code(
            code,
            user_id,
            action_id,
            self.settings.jwt_secret_key.get_secret_value(),
        )

    async def _limit(self, action: str, identity: str, limit: int, window: int) -> None:
        identities = {f"ip:{self.client_ip}", f"subject:{identity}"}
        for scoped_identity in identities:
            await self.rate_limiter.consume(
                action=action,
                identity=scoped_identity,
                limit=limit,
                window_seconds=window,
            )

    def _require_email_delivery(self) -> None:
        if not self.email_sender.is_configured:
            raise EmailDeliveryUnavailable()
