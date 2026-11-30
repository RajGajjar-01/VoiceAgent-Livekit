import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    room: Mapped[str] = mapped_column(String, nullable=False)

    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Pipeline the call ran with (null = the server default), so latency can be compared across setups.
    llm_model: Mapped[str | None] = mapped_column(String, nullable=True)
    stt_provider: Mapped[str | None] = mapped_column(String, nullable=True)
    tts_provider: Mapped[str | None] = mapped_column(String, nullable=True)
    turn_detector: Mapped[str | None] = mapped_column(String, nullable=True)
