"""Password hashing, one-time secrets, and signed access tokens."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import jwt
from jwt.exceptions import PyJWTError
from pwdlib import PasswordHash

from app.core.config import Settings

ALGORITHM = "HS256"
PASSWORD_HASHER = PasswordHash.recommended()
DUMMY_PASSWORD_HASH = PASSWORD_HASHER.hash("pennywise-dummy-password-for-timing-equalization")


@dataclass(frozen=True, slots=True)
class AccessClaims:
    user_id: UUID
    session_id: UUID


@dataclass(frozen=True, slots=True)
class IssuedAccessToken:
    encoded: str
    expires_in: int


def hash_password(password: str) -> str:
    return PASSWORD_HASHER.hash(password)


def verify_password(password: str, encoded_hash: str | None) -> bool:
    candidate = encoded_hash or DUMMY_PASSWORD_HASH
    try:
        verified = PASSWORD_HASHER.verify(password, candidate)
    except (ValueError, TypeError):
        verified = False
    return encoded_hash is not None and verified


def new_opaque_token() -> str:
    return secrets.token_urlsafe(48)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_email_verification_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_email_verification_code(code: str, user_id: UUID, action_id: UUID, secret: str) -> str:
    message = f"email-verification\0{user_id}\0{action_id}\0{code}".encode()
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def issue_access_token(settings: Settings, user_id: UUID, session_id: UUID) -> IssuedAccessToken:
    if settings.jwt_secret_key is None:
        raise RuntimeError("JWT_SECRET_KEY is not configured")
    now = datetime.now(UTC)
    expires = now + timedelta(minutes=settings.access_token_ttl_minutes)
    payload = {
        "iss": settings.jwt_issuer,
        "aud": settings.jwt_audience,
        "sub": str(user_id),
        "sid": str(session_id),
        "jti": str(uuid4()),
        "token_use": "access",
        "iat": now,
        "exp": expires,
    }
    token = jwt.encode(payload, settings.jwt_secret_key.get_secret_value(), algorithm=ALGORITHM)
    return IssuedAccessToken(token, settings.access_token_ttl_minutes * 60)


def decode_access_token(settings: Settings, token: str) -> AccessClaims | None:
    if settings.jwt_secret_key is None:
        return None
    try:
        claims = jwt.decode(
            token,
            settings.jwt_secret_key.get_secret_value(),
            algorithms=[ALGORITHM],
            audience=settings.jwt_audience,
            issuer=settings.jwt_issuer,
            options={"require": ["exp", "iat", "sub", "iss", "aud", "jti", "sid", "token_use"]},
        )
        if claims.get("token_use") != "access":
            return None
        return AccessClaims(user_id=UUID(claims["sub"]), session_id=UUID(claims["sid"]))
    except (PyJWTError, KeyError, TypeError, ValueError):
        return None
