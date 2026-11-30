import json
from typing import Any

import pytest
from livekit.agents import APIConnectionError, APIStatusError
from livekit.agents.llm import FallbackAdapter, LLMError

from app.agent import worker
from app.core.config import settings


class _FakeEmitter:
    """Minimal stand-in for rtc.EventEmitter — enough for .on()/.emit()."""

    def __init__(self, label: str) -> None:
        self._label = label
        self._handlers: dict[str, list[Any]] = {}

    @property
    def label(self) -> str:
        return self._label

    def on(self, event: str, handler: Any) -> None:
        self._handlers.setdefault(event, []).append(handler)

    def emit(self, event: str, *args: Any) -> None:
        for handler in self._handlers.get(event, []):
            handler(*args)


def test_is_rate_limit_error_true_for_429() -> None:
    assert worker._is_rate_limit_error(APIStatusError("rate limited", status_code=429)) is True


def test_is_rate_limit_error_false_for_other_status_code() -> None:
    assert worker._is_rate_limit_error(APIStatusError("server error", status_code=500)) is False


def test_is_rate_limit_error_false_for_non_api_error() -> None:
    assert worker._is_rate_limit_error(RuntimeError("boom")) is False


def test_watch_llm_errors_flags_rate_limit_and_clears_on_other_errors() -> None:
    health = worker._LLMHealth()
    llm = _FakeEmitter("test-llm")
    worker._watch_llm_errors(llm, "test", health)  # type: ignore[arg-type]

    llm.emit(
        "error",
        LLMError(
            timestamp=0.0,
            label="test",
            error=APIStatusError("rate limited", status_code=429),
            recoverable=True,
        ),
    )
    assert health.last_error_was_rate_limit is True

    llm.emit(
        "error",
        LLMError(timestamp=0.0, label="test", error=APIConnectionError("boom"), recoverable=False),
    )
    assert health.last_error_was_rate_limit is False


def test_build_llm_returns_bare_primary_without_cloudflare_config(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "LLM_MODELS", None)
    monkeypatch.setattr(settings, "CLOUDFLARE_ACCOUNT_ID", None)
    monkeypatch.setattr(settings, "CLOUDFLARE_API_KEY", None)

    llm = worker._build_llm(worker._LLMHealth(), worker._LLMUsage())

    assert not isinstance(llm, FallbackAdapter)


def test_build_llm_wraps_in_fallback_adapter_with_cloudflare_config(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "LLM_MODELS", None)
    monkeypatch.setattr(settings, "CLOUDFLARE_ACCOUNT_ID", "test-account")
    monkeypatch.setattr(settings, "CLOUDFLARE_API_KEY", "test-cf-key")

    llm = worker._build_llm(worker._LLMHealth(), worker._LLMUsage())

    assert isinstance(llm, FallbackAdapter)
    assert len(llm._llm_instances) == 2


def test_build_llm_chains_every_groq_model_before_cloudflare(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "LLM_MODELS", "model-a, model-b ,model-c")
    monkeypatch.setattr(settings, "CLOUDFLARE_ACCOUNT_ID", "test-account")
    monkeypatch.setattr(settings, "CLOUDFLARE_API_KEY", "test-cf-key")

    llm = worker._build_llm(worker._LLMHealth(), worker._LLMUsage())

    assert isinstance(llm, FallbackAdapter)
    assert [i.model for i in llm._llm_instances[:3]] == ["model-a", "model-b", "model-c"]
    assert len(llm._llm_instances) == 4


def test_build_llm_chains_multiple_models_without_cloudflare(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "LLM_MODELS", "model-a,model-b")
    monkeypatch.setattr(settings, "CLOUDFLARE_ACCOUNT_ID", None)
    monkeypatch.setattr(settings, "CLOUDFLARE_API_KEY", None)

    llm = worker._build_llm(worker._LLMHealth(), worker._LLMUsage())

    assert isinstance(llm, FallbackAdapter)
    assert len(llm._llm_instances) == 2


async def test_notify_frontend_publishes_reliable_data_message_on_agent_error_topic() -> None:
    published: dict[str, Any] = {}

    class _FakeLocalParticipant:
        async def publish_data(self, payload: bytes, *, reliable: bool, topic: str) -> None:
            published["payload"] = json.loads(payload.decode("utf-8"))
            published["reliable"] = reliable
            published["topic"] = topic

    class _FakeRoom:
        local_participant = _FakeLocalParticipant()

    class _FakeCtx:
        room = _FakeRoom()

    await worker._notify_frontend(_FakeCtx(), worker.RATE_LIMIT_MESSAGE)  # type: ignore[arg-type]

    assert published == {
        "payload": {"type": "agent_error", "message": worker.RATE_LIMIT_MESSAGE},
        "reliable": True,
        "topic": "agent-error",
    }


async def test_notify_frontend_swallows_publish_failures() -> None:
    class _FakeLocalParticipant:
        async def publish_data(self, *args: Any, **kwargs: Any) -> None:
            raise ConnectionError("room gone")

    class _FakeRoom:
        local_participant = _FakeLocalParticipant()

    class _FakeCtx:
        room = _FakeRoom()

    # Must not raise — a failed notification shouldn't crash the worker.
    await worker._notify_frontend(_FakeCtx(), worker.LLM_UNAVAILABLE_MESSAGE)  # type: ignore[arg-type]


async def test_publish_usage_sends_totals_on_llm_usage_topic() -> None:
    published: dict[str, Any] = {}

    class _FakeLocalParticipant:
        async def publish_data(self, payload: bytes, *, reliable: bool, topic: str) -> None:
            published["payload"] = json.loads(payload.decode("utf-8"))
            published["topic"] = topic

    class _FakeRoom:
        local_participant = _FakeLocalParticipant()

    class _FakeCtx:
        room = _FakeRoom()

    usage = worker._LLMUsage()
    usage.calls, usage.total_input_tokens, usage.total_output_tokens = 2, 1500, 80

    await worker._publish_usage(_FakeCtx(), usage)  # type: ignore[arg-type]

    assert published == {"payload": {"input_tokens": 1500, "output_tokens": 80, "calls": 2}, "topic": "llm-usage"}


async def test_watch_latency_publishes_stage_breakdown_after_assistant_turn() -> None:
    import asyncio

    from livekit.agents import ChatMessage, ConversationItemAddedEvent

    sent: list[tuple[str, dict[str, Any]]] = []

    class _FakeLocalParticipant:
        async def publish_data(self, payload: bytes, *, reliable: bool, topic: str) -> None:
            sent.append((topic, json.loads(payload.decode("utf-8"))))

    class _FakeRoom:
        local_participant = _FakeLocalParticipant()

    class _FakeCtx:
        room = _FakeRoom()

    session = _FakeEmitter("session")
    usage = worker._LLMUsage()
    usage.total_input_tokens, usage.total_output_tokens = 900, 40
    worker._watch_latency(session, _FakeCtx(), usage)  # type: ignore[arg-type]

    user = ChatMessage(role="user", content=["hi"], metrics={"transcription_delay": 0.3, "end_of_turn_delay": 0.9})
    reply = ChatMessage(
        role="assistant", content=["hello"], metrics={"llm_node_ttft": 0.5, "tts_node_ttfb": 0.4, "e2e_latency": 1.4}
    )
    session.emit("conversation_item_added", ConversationItemAddedEvent(item=user))
    session.emit("conversation_item_added", ConversationItemAddedEvent(item=reply))
    await asyncio.gather(*worker._background_tasks)

    assert sent == [
        (
            "latency",
            {"total": 1.4, "stt": 0.3, "eot": 0.9, "llm": 0.5, "tts": 0.4, "input_tokens": 900, "output_tokens": 40},
        )
    ]


@pytest.mark.parametrize(
    ("provider", "key_attr", "module"),
    [
        ("elevenlabs", "ELEVENLABS_API_KEY", "elevenlabs"),
        ("deepgram", "DEEPGRAM_API_KEY", "deepgram"),
        ("cartesia", "CARTESIA_API_KEY", "cartesia"),
        ("rime", "RIME_API_KEY", "rime"),
    ],
)
def test_build_tts_selects_provider_and_requires_its_key(
    monkeypatch: pytest.MonkeyPatch, provider: str, key_attr: str, module: str
) -> None:
    monkeypatch.setattr(settings, "TTS_PROVIDER", provider)
    monkeypatch.setattr(settings, key_attr, "")
    with pytest.raises(ValueError, match="API key is not set"):
        worker._build_tts()

    monkeypatch.setattr(settings, key_attr, "test-key")
    assert type(worker._build_tts()).__module__.startswith(f"livekit.plugins.{module}")


def test_build_llm_puts_preferred_model_first_and_keeps_others_as_fallbacks(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "LLM_MODELS", "model-a,model-b,model-c")
    monkeypatch.setattr(settings, "CLOUDFLARE_ACCOUNT_ID", None)
    monkeypatch.setattr(settings, "CLOUDFLARE_API_KEY", None)

    llm = worker._build_llm(worker._LLMHealth(), worker._LLMUsage(), "model-c")

    assert isinstance(llm, FallbackAdapter)
    assert [i.model for i in llm._llm_instances] == ["model-c", "model-a", "model-b"]


def test_build_tts_uses_requested_provider_over_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "TTS_PROVIDER", "elevenlabs")
    monkeypatch.setattr(settings, "DEEPGRAM_API_KEY", "test-key")

    assert type(worker._build_tts("deepgram")).__module__.startswith("livekit.plugins.deepgram")


@pytest.mark.parametrize(
    ("provider", "module"),
    [("deepgram", "deepgram"), ("cartesia", "cartesia"), ("groq", "agents.stt")],
)
def test_build_stt_selects_provider(monkeypatch: pytest.MonkeyPatch, provider: str, module: str) -> None:
    monkeypatch.setattr(settings, "DEEPGRAM_API_KEY", "test-key")
    monkeypatch.setattr(settings, "CARTESIA_API_KEY", "test-key")
    monkeypatch.setattr(settings, "LLM_API_KEY", "test-key")

    class _FakeVAD:
        pass

    built = worker._build_stt(provider, _FakeVAD())

    assert type(built).__module__.startswith(f"livekit.{module}" if "." in module else f"livekit.plugins.{module}")


def test_build_stt_uses_the_deepgram_model_in_the_choice(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "DEEPGRAM_API_KEY", "test-key")

    nova2 = worker._build_stt("deepgram:nova-2-general", None)
    flux = worker._build_stt("deepgram:flux-general-en", None)

    assert nova2.model == "nova-2-general"
    assert type(flux).__name__ == "STTv2"


def test_build_tts_uses_the_deepgram_voice_in_the_choice(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "DEEPGRAM_API_KEY", "test-key")

    assert worker._build_tts("deepgram:aura-2-orion-en").model == "aura-2-orion-en"


def test_deepgram_models_are_offered_as_provider_model_choices(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "DEEPGRAM_API_KEY", "test-key")

    assert "deepgram:nova-3" in settings.stt_providers
    assert "deepgram:aura-2-orion-en" in settings.tts_providers


def test_cartesia_models_are_selectable_for_stt_and_tts(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "CARTESIA_API_KEY", "test-key")

    assert {"cartesia:ink-whisper", "cartesia:ink-2"} <= set(settings.stt_providers)
    assert {"cartesia:sonic-3", "cartesia:sonic-turbo"} <= set(settings.tts_providers)
    assert worker._build_tts("cartesia:sonic-turbo").model == "sonic-turbo"
    assert worker._build_stt("cartesia:ink-2", None).model == "ink-2"


def test_reply_payload_maps_metrics_and_tokens() -> None:
    m = {"e2e_latency": 1.2, "llm_node_ttft": 0.5, "tts_node_ttfb": 0.2}
    assert worker._reply_payload(m, 0.4, 0.6, 100, 20) == {
        "total": 1.2,
        "stt": 0.4,
        "eot": 0.6,
        "llm": 0.5,
        "tts": 0.2,
        "input_tokens": 100,
        "output_tokens": 20,
    }


async def test_watch_latency_saves_each_reply_once_in_order(monkeypatch: pytest.MonkeyPatch) -> None:
    import asyncio

    from livekit.agents import ChatMessage, ConversationItemAddedEvent

    saved: list[tuple[str, int, dict[str, Any]]] = []

    async def fake_save(conversation_id: str, turn: int, payload: dict[str, Any]) -> None:
        saved.append((conversation_id, turn, payload))

    async def fake_publish(*_a: Any, **_k: Any) -> None:
        return None

    monkeypatch.setattr(worker, "save_reply_metric", fake_save)
    monkeypatch.setattr(worker, "_publish_json", fake_publish)

    session = _FakeEmitter("session")
    worker._watch_latency(session, object(), worker._LLMUsage(), "conv-1")  # type: ignore[arg-type]
    for total in (1.0, 2.0):
        reply = ChatMessage(role="assistant", content=["x"], metrics={"e2e_latency": total})
        session.emit("conversation_item_added", ConversationItemAddedEvent(item=reply))
    await asyncio.gather(*worker._background_tasks)

    assert [(c, t, p["total"]) for c, t, p in saved] == [("conv-1", 1, 1.0), ("conv-1", 2, 2.0)]
