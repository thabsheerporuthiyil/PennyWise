"""Environment-backed application settings."""

from functools import lru_cache
from pathlib import Path

from pydantic import EmailStr, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[3] / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        env_ignore_empty=True,
    )

    database_url: SecretStr | None = None
    jwt_secret_key: SecretStr | None = None
    jwt_issuer: str = "pennywise"
    jwt_audience: str = "pennywise-api"
    access_token_ttl_minutes: int = 10
    refresh_token_ttl_days: int = 30
    email_verification_ttl_minutes: int = 10
    password_reset_ttl_minutes: int = 30
    auth_cookie_secure: bool = False
    public_app_url: str = "http://localhost:3000"
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_from_email: EmailStr | None = None
    smtp_use_tls: bool = False
    smtp_starttls: bool = True
    log_level: str = "INFO"
    cors_origins: list[str] = ["http://localhost:3000"]

    @field_validator("database_url")
    @classmethod
    def validate_database_url(cls, value: SecretStr | None) -> SecretStr | None:
        if value is None:
            return value
        url = value.get_secret_value()
        if url.startswith("postgres://"):
            url = "postgresql+asyncpg://" + url.removeprefix("postgres://")
        elif url.startswith("postgresql://"):
            url = "postgresql+asyncpg://" + url.removeprefix("postgresql://")
        if not url.startswith(("postgresql+asyncpg://", "sqlite+aiosqlite://")):
            raise ValueError(
                "DATABASE_URL must use postgresql+asyncpg:// (or sqlite+aiosqlite:// for tests)"
            )
        return SecretStr(url)

    @field_validator("jwt_secret_key")
    @classmethod
    def validate_jwt_secret(cls, value: SecretStr | None) -> SecretStr | None:
        if value is not None and len(value.get_secret_value().encode("utf-8")) < 32:
            raise ValueError("JWT_SECRET_KEY must contain at least 32 bytes")
        return value

    @field_validator("access_token_ttl_minutes")
    @classmethod
    def validate_access_token_ttl(cls, value: int) -> int:
        if not 1 <= value <= 30:
            raise ValueError("ACCESS_TOKEN_TTL_MINUTES must be between 1 and 30")
        return value

    @field_validator("refresh_token_ttl_days")
    @classmethod
    def validate_refresh_token_ttl(cls, value: int) -> int:
        if not 1 <= value <= 90:
            raise ValueError("REFRESH_TOKEN_TTL_DAYS must be between 1 and 90")
        return value

    @field_validator("email_verification_ttl_minutes")
    @classmethod
    def validate_verification_ttl(cls, value: int) -> int:
        if not 5 <= value <= 60:
            raise ValueError("EMAIL_VERIFICATION_TTL_MINUTES must be between 5 and 60")
        return value

    @field_validator("password_reset_ttl_minutes")
    @classmethod
    def validate_password_reset_ttl(cls, value: int) -> int:
        if not 5 <= value <= 120:
            raise ValueError("PASSWORD_RESET_TTL_MINUTES must be between 5 and 120")
        return value

    @model_validator(mode="after")
    def validate_mail_settings(self) -> "Settings":
        if bool(self.smtp_username) != bool(self.smtp_password):
            raise ValueError("SMTP_USERNAME and SMTP_PASSWORD must be configured together")
        smtp_values = (self.smtp_host, self.smtp_from_email, self.smtp_username, self.smtp_password)
        if any(smtp_values) and not (self.smtp_host and self.smtp_from_email):
            raise ValueError("SMTP_HOST and SMTP_FROM_EMAIL are both required to send email")
        if self.smtp_use_tls and self.smtp_starttls:
            raise ValueError("Choose either SMTP_USE_TLS or SMTP_STARTTLS")
        return self

    @field_validator("log_level")
    @classmethod
    def validate_log_level(cls, value: str) -> str:
        normalized = value.upper()
        if normalized not in {"CRITICAL", "ERROR", "WARNING", "INFO", "DEBUG"}:
            raise ValueError("LOG_LEVEL must be a standard Python log level")
        return normalized


@lru_cache
def get_settings() -> Settings:
    return Settings()
