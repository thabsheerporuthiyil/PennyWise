import pytest

from app.api.v1.endpoints.health import health


@pytest.mark.asyncio
async def test_health_endpoint_reports_process_status() -> None:
    assert await health() == {"status": "ok"}
