import pytest

from app.core.config import Settings
from app.integrations import email as email_integration
from app.integrations.email import SMTPEmailSender


@pytest.mark.asyncio
async def test_verification_email_contains_code_without_verification_link(monkeypatch) -> None:
    settings = Settings(
        _env_file=None,
        smtp_host="smtp.example.com",
        smtp_from_email="no-reply@example.com",
    )
    sender = SMTPEmailSender(settings)
    sent_messages = []

    async def fake_send(message, **kwargs) -> None:
        sent_messages.append(message)

    monkeypatch.setattr(email_integration.aiosmtplib, "send", fake_send)
    await sender.send_verification("ada@example.com", "004271", 10)

    body = sent_messages[0].get_content()
    assert "004271" in body
    assert "10 minutes" in body
    assert "http://" not in body
    assert "https://" not in body
