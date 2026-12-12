"""Public and authenticated first-party auth endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status

from app.api.dependencies import get_auth_service, get_current_user
from app.core.config import Settings
from app.database.models import User
from app.schemas.auth import (
    AccessTokenResponse,
    EmailRequest,
    EmailVerificationRequest,
    LoginRequest,
    MessageResponse,
    PasswordChangeRequest,
    PasswordResetRequest,
    RegistrationRequest,
    UserResponse,
    VerificationCodeResponse,
)
from app.services.auth import AuthService, TokenPair

router = APIRouter(prefix="/auth", tags=["authentication"])
REFRESH_COOKIE_NAME = "pennywise_refresh"
REFRESH_COOKIE_PATH = "/api/v1/auth"


def _user_response(user: User) -> UserResponse:
    return UserResponse(
        id=str(user.id),
        email=user.email or "",
        display_name=user.display_name,
        email_verified=user.email_verified_at is not None,
        default_currency=user.default_currency,
        timezone=user.timezone,
    )


def _access_response(pair: TokenPair) -> AccessTokenResponse:
    return AccessTokenResponse(access_token=pair.access_token, expires_in=pair.expires_in)


def _set_refresh_cookie(response: Response, pair: TokenPair, settings: Settings) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=pair.refresh_token,
        max_age=settings.refresh_token_ttl_days * 24 * 60 * 60,
        path=REFRESH_COOKIE_PATH,
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite="lax",
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        samesite="lax",
    )


@router.post(
    "/register",
    response_model=VerificationCodeResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def register(
    payload: RegistrationRequest,
    request: Request,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> VerificationCodeResponse:
    message = await auth.register(
        email=str(payload.email),
        password=payload.password.get_secret_value(),
        display_name=payload.display_name,
    )
    settings: Settings = request.app.state.settings
    return VerificationCodeResponse(
        message=message,
        expires_in=settings.email_verification_ttl_minutes * 60,
    )


@router.post("/verify-email", response_model=UserResponse)
async def verify_email(
    payload: EmailVerificationRequest,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> UserResponse:
    user = await auth.verify_email(email=str(payload.email), code=payload.code)
    return _user_response(user)


@router.post(
    "/resend-verification",
    response_model=VerificationCodeResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def resend_verification(
    payload: EmailRequest,
    request: Request,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> VerificationCodeResponse:
    message = await auth.resend_verification(email=str(payload.email))
    settings: Settings = request.app.state.settings
    return VerificationCodeResponse(
        message=message,
        expires_in=settings.email_verification_ttl_minutes * 60,
    )


@router.post("/login", response_model=AccessTokenResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> AccessTokenResponse:
    pair = await auth.login(email=str(payload.email), password=payload.password.get_secret_value())
    _set_refresh_cookie(response, pair, request.app.state.settings)
    return _access_response(pair)


@router.post("/refresh", response_model=AccessTokenResponse)
async def refresh(
    request: Request,
    response: Response,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> AccessTokenResponse:
    pair = await auth.refresh(refresh_token=request.cookies.get(REFRESH_COOKIE_NAME))
    _set_refresh_cookie(response, pair, request.app.state.settings)
    return _access_response(pair)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    response: Response,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> Response:
    await auth.logout(refresh_token=request.cookies.get(REFRESH_COOKIE_NAME))
    _clear_refresh_cookie(response)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
async def logout_all(
    current_user: Annotated[User, Depends(get_current_user)],
    response: Response,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> Response:
    await auth.logout_all(user_id=current_user.id)
    _clear_refresh_cookie(response)
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.post(
    "/password/forgot",
    response_model=MessageResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def request_password_reset(
    payload: EmailRequest,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> MessageResponse:
    message = await auth.request_password_reset(email=str(payload.email))
    return MessageResponse(message=message)


@router.post("/password/reset", response_model=MessageResponse)
async def reset_password(
    payload: PasswordResetRequest,
    response: Response,
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> MessageResponse:
    await auth.reset_password(
        token=payload.token,
        new_password=payload.new_password.get_secret_value(),
    )
    _clear_refresh_cookie(response)
    return MessageResponse(message="Password reset. Sign in with your new password.")


@router.post("/password/change", response_model=MessageResponse)
async def change_password(
    payload: PasswordChangeRequest,
    response: Response,
    current_user: Annotated[User, Depends(get_current_user)],
    auth: Annotated[AuthService, Depends(get_auth_service)],
) -> MessageResponse:
    await auth.change_password(
        user_id=current_user.id,
        current_password=payload.current_password.get_secret_value(),
        new_password=payload.new_password.get_secret_value(),
    )
    _clear_refresh_cookie(response)
    return MessageResponse(message="Password changed. Sign in again with your new password.")


@router.get("/me", response_model=UserResponse)
async def me(current_user: Annotated[User, Depends(get_current_user)]) -> UserResponse:
    return _user_response(current_user)
