"""SMTP-backed delivery for verification and password-recovery messages."""

import logging
from email.message import EmailMessage
from typing import Protocol
from urllib.parse import urlencode

import aiosmtplib

from app.core.auth_errors import EmailDeliveryUnavailable
from app.core.config import Settings

logger = logging.getLogger(__name__)


class EmailSender(Protocol):
    @property
    def is_configured(self) -> bool: ...

    async def send_verification(self, email: str, code: str, ttl_minutes: int) -> None: ...

    async def send_password_reset(self, email: str, token: str) -> None: ...


class SMTPEmailSender:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    @property
    def is_configured(self) -> bool:
        return bool(self.settings.smtp_host and self.settings.smtp_from_email)

    async def send_verification(self, email: str, code: str, ttl_minutes: int) -> None:
        await self._send(
            email,
            "Your PennyWise verification code",
            f"Your PennyWise email verification code is:\n\n{code}\n\n"
            f"This code expires in {ttl_minutes} minutes. Do not share it with anyone.\n\n"
            "If you did not create a PennyWise account, you can ignore this message.",
        )

    async def send_password_reset(self, email: str, token: str) -> None:
        link = self._link("/auth/reset-password", token)
        await self._send(
            email,
            "Reset your PennyWise password",
            f"Use this one-time link to choose a new password:\n\n{link}\n\n"
            "If you did not request a password reset, you can ignore this message.",
        )

    def _link(self, path: str, token: str) -> str:
        return f"{self.settings.public_app_url.rstrip('/')}{path}?{urlencode({'token': token})}"

    async def _send(self, recipient: str, subject: str, body: str) -> None:
        if not self.is_configured:
            raise EmailDeliveryUnavailable()

        message = EmailMessage()
        message["From"] = str(self.settings.smtp_from_email)
        message["To"] = recipient
        message["Subject"] = subject
        message.set_content(body)

        try:
            await aiosmtplib.send(
                message,
                hostname=self.settings.smtp_host,
                port=self.settings.smtp_port,
                username=self.settings.smtp_username,
                password=(
                    self.settings.smtp_password.get_secret_value()
                    if self.settings.smtp_password is not None
                    else None
                ),
                use_tls=self.settings.smtp_use_tls,
                start_tls=self.settings.smtp_starttls,
                timeout=15,
            )
        except Exception as exc:
            logger.error("PennyWise auth email delivery failed (%s)", type(exc).__name__)
            raise EmailDeliveryUnavailable() from exc
