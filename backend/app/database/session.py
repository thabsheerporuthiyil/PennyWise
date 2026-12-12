"""Async SQLAlchemy engine and session factory."""

from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings


def create_session_factory(
    settings: Settings,
) -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    if settings.database_url is None:
        raise ValueError("DATABASE_URL is required for database operations")
    url = settings.database_url.get_secret_value()
    options = {"pool_pre_ping": True}
    if url.startswith("postgresql+"):
        options.update(
            pool_size=5,
            max_overflow=5,
            pool_recycle=1800,
            connect_args={"server_settings": {"application_name": "pennywise"}},
        )
    engine = create_async_engine(url, **options)
    return engine, async_sessionmaker(engine, expire_on_commit=False)


async def get_session(factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    async with factory() as session:
        yield session
