from datetime import UTC, datetime

from sqlalchemy import select

from app.models.conversation import Conversation
from app.models.conversation_message import ConversationMessage
from app.models.reply_metric import ReplyMetric
from app.repositories.base import BaseRepository


class ConversationRepository(BaseRepository):
    async def start(self, user_id: str, room: str, pipeline: dict[str, str | None] | None = None) -> Conversation:
        """pipeline keys: llm_model, stt_provider, tts_provider, turn_detector (null = server default)."""
        conversation = Conversation(user_id=user_id, room=room, **(pipeline or {}))
        self._session.add(conversation)
        await self._session.commit()
        await self._session.refresh(conversation)
        return conversation

    async def end(self, conversation_id: str) -> None:
        conversation = await self._session.get(Conversation, conversation_id)
        if conversation is None:
            return
        conversation.ended_at = datetime.now(UTC)
        await self._session.commit()

    async def add_message(self, conversation_id: str, role: str, content: str) -> ConversationMessage:
        message = ConversationMessage(conversation_id=conversation_id, role=role, content=content)
        self._session.add(message)
        await self._session.commit()
        await self._session.refresh(message)
        return message

    async def list_for_user(self, user_id: str) -> list[Conversation]:
        result = await self._session.execute(
            select(Conversation).where(Conversation.user_id == user_id).order_by(Conversation.started_at.desc())
        )
        return list(result.scalars().all())

    async def delete(self, conversation_id: str, user_id: str) -> bool:
        conversation = await self._session.get(Conversation, conversation_id)
        if conversation is None or str(conversation.user_id) != user_id:
            return False
        await self._session.delete(conversation)
        await self._session.commit()
        return True

    async def get_messages(self, conversation_id: str, user_id: str) -> list[ConversationMessage] | None:
        conversation = await self._session.get(Conversation, conversation_id)
        if conversation is None or str(conversation.user_id) != user_id:
            return None
        result = await self._session.execute(
            select(ConversationMessage)
            .where(ConversationMessage.conversation_id == conversation_id)
            .order_by(ConversationMessage.created_at.asc())
        )
        return list(result.scalars().all())

    async def add_reply_metric(
        self,
        conversation_id: str,
        turn: int,
        total: float | None,
        stt: float | None,
        eot: float | None,
        llm: float | None,
        tts: float | None,
        input_tokens: int,
        output_tokens: int,
    ) -> ReplyMetric:
        metric = ReplyMetric(
            conversation_id=conversation_id,
            turn=turn,
            total=total,
            stt=stt,
            eot=eot,
            llm=llm,
            tts=tts,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )
        self._session.add(metric)
        await self._session.commit()
        await self._session.refresh(metric)
        return metric

    async def list_reply_metrics(self, user_id: str) -> list[tuple[Conversation, ReplyMetric]]:
        result = await self._session.execute(
            select(Conversation, ReplyMetric)
            .join(ReplyMetric, ReplyMetric.conversation_id == Conversation.id)
            .where(Conversation.user_id == user_id)
            .order_by(Conversation.started_at.desc(), ReplyMetric.turn)
        )
        return [(c, m) for c, m in result.all()]

    async def get_reply_metrics(self, conversation_id: str, user_id: str) -> list[ReplyMetric] | None:
        conversation = await self._session.get(Conversation, conversation_id)
        if conversation is None or str(conversation.user_id) != user_id:
            return None
        result = await self._session.execute(
            select(ReplyMetric).where(ReplyMetric.conversation_id == conversation.id).order_by(ReplyMetric.turn)
        )
        return list(result.scalars().all())
