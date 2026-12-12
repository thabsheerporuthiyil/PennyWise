"""PennyWise FastAPI application entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import router as api_router
from app.core.auth_errors import AuthError, AuthRateLimitExceeded, VerificationCodeRejected
from app.core.config import Settings, get_settings
from app.core.finance_errors import FinanceError
from app.core.logging import configure_logging
from app.database.session import create_session_factory
from app.integrations.email import EmailSender, SMTPEmailSender


def create_app(
    settings: Settings | None = None,
    email_sender: EmailSender | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        engine = None
        if settings.database_url is not None:
            engine, factory = create_session_factory(settings)
            application.state.engine = engine
            application.state.session_factory = factory
        try:
            yield
        finally:
            if engine is not None:
                await engine.dispose()

    application = FastAPI(title="PennyWise API", version="0.1.0", lifespan=lifespan)
    application.state.settings = settings
    application.state.email_sender = email_sender or SMTPEmailSender(settings)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
    )
    application.include_router(api_router, prefix="/api/v1")

    @application.exception_handler(AuthError)
    async def handle_auth_error(_, exc: AuthError) -> JSONResponse:
        headers = {}
        if isinstance(exc, AuthRateLimitExceeded):
            headers["Retry-After"] = str(exc.retry_after)
        content = {"detail": str(exc)}
        if isinstance(exc, VerificationCodeRejected):
            content["code"] = exc.code
        return JSONResponse(
            status_code=exc.status_code,
            content=content,
            headers=headers,
        )

    @application.exception_handler(FinanceError)
    async def handle_finance_error(_, exc: FinanceError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail},
        )

    return application


app = create_app()


def main() -> None:
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8000)
