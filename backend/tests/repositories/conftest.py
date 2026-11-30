from collections.abc import AsyncGenerator

import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.models import conversation, conversation_message, reply_metric, user
from app.models.base import Base


@pytest.fixture
async def db() -> AsyncGenerator[AsyncSession]:
    """In-memory SQLite session. Foreign keys are on so ON DELETE CASCADE behaves like Postgres."""
    engine = create_async_engine("sqlite+aiosqlite://")

    @event.listens_for(engine.sync_engine, "connect")
    def _fk_on(dbapi_conn, _record):  # type: ignore[no-untyped-def]
        dbapi_conn.execute("PRAGMA foreign_keys=ON")

    async with engine.begin() as conn:
        await conn.run_sync(
            lambda c: Base.metadata.create_all(
                c,
                tables=[
                    user.User.__table__,
                    conversation.Conversation.__table__,
                    conversation_message.ConversationMessage.__table__,
                    reply_metric.ReplyMetric.__table__,
                ],
            )
        )
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        yield session
    await engine.dispose()
