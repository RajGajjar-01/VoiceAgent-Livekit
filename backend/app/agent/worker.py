import asyncio
import json
import logging
from collections.abc import Callable, Coroutine, Mapping
from datetime import datetime
from typing import Any

from livekit import rtc
from livekit.agents import (
    NOT_GIVEN,
    Agent,
    AgentServer,
    AgentSession,
    APIStatusError,
    ChatMessage,
    ConversationItemAddedEvent,
    ErrorEvent,
    JobContext,
    JobProcess,
    TurnHandlingOptions,
    cli,
    inference,
)
from livekit.agents import stt as stt_module
from livekit.agents.llm import LLM, AvailabilityChangedEvent, FallbackAdapter, LLMError
from livekit.agents.metrics import LLMMetrics
from livekit.agents.tts import TTS
from livekit.plugins import cartesia, deepgram, elevenlabs, openai, rime, silero
from livekit.plugins.turn_detector.english import EnglishModel

from app.agent.persistence import (
    end_conversation,
    register_persistence,
    save_reply_metric,
    start_conversation,
)
from app.agent.prompts import build_system_prompt
from app.agent.tools import build_tools
from app.core.config import settings

logger = logging.getLogger("app.agent.worker")

RATE_LIMIT_MESSAGE = (
    "The AI assistant hit its usage rate limit. Please wait a moment and try again."
)
LLM_UNAVAILABLE_MESSAGE = (
    "The AI assistant is temporarily unavailable. Please try again shortly."
)


def _is_rate_limit_error(error: BaseException) -> bool:
    return isinstance(error, APIStatusError) and error.status_code == 429


class _LLMHealth:
    """Tracks whether the most recent LLM failure was a 429.

    FallbackAdapter re-raises a generic APIConnectionError once every
    instance in the chain has failed, losing the original status code —
    so the per-instance listeners below record it here before that happens.
    """

    def __init__(self) -> None:
        self.last_error_was_rate_limit = False


class _LLMUsage:
    """Running token totals across every LLM call in this session.

    The provider reports the real prompt token count per request, so this
    is the ground truth for how much context each turn re-sends (system
    prompt + tool schemas + full chat history) rather than an estimate.
    """

    def __init__(self) -> None:
        self.calls = 0
        self.total_input_tokens = 0
        self.total_output_tokens = 0
        # Set by entrypoint to push the new totals to the browser.
        self.on_update: Callable[[], None] | None = None


def _watch_llm_usage(llm_instance: LLM[Any], label: str, usage: _LLMUsage) -> None:
    def _on_metrics(metrics: LLMMetrics) -> None:
        usage.calls += 1
        usage.total_input_tokens += metrics.prompt_tokens
        usage.total_output_tokens += metrics.completion_tokens
        logger.info(
            "%s context: prompt_tokens=%d (cached=%d) completion_tokens=%d "
            "total_tokens=%d ttft=%.2fs | session totals: input=%d output=%d calls=%d",
            label,
            metrics.prompt_tokens,
            metrics.prompt_cached_tokens,
            metrics.completion_tokens,
            metrics.total_tokens,
            metrics.ttft,
            usage.total_input_tokens,
            usage.total_output_tokens,
            usage.calls,
        )
        if usage.on_update:
            usage.on_update()

    llm_instance.on("metrics_collected", _on_metrics)


def _watch_llm_errors(llm_instance: LLM[Any], label: str, health: _LLMHealth) -> None:
    def _on_error(error: LLMError) -> None:
        if _is_rate_limit_error(error.error):
            health.last_error_was_rate_limit = True
            logger.warning(
                "%s hit a rate limit (429), recoverable=%s", label, error.recoverable
            )
        else:
            health.last_error_was_rate_limit = False
            if not error.recoverable:
                logger.error("%s failed: %s", label, error.error)

    llm_instance.on("error", _on_error)


def _build_llm(
    health: _LLMHealth, usage: _LLMUsage, preferred_model: str | None = None
) -> LLM[Any]:
    # One instance per model, strongest first. Groq rate-limits per model, so
    # when one is exhausted FallbackAdapter moves on to the next model's own
    # bucket. ponytail: strict priority order, no proactive load spreading.
    chain: list[LLM[Any]] = []
    models = settings.llm_models
    if preferred_model:  # already checked against the offered list when the token was minted
        # The user's pick goes first; the rest stay as fallbacks for rate limits.
        models = [preferred_model, *(m for m in models if m != preferred_model)]
    for model in models:
        llm_instance = openai.LLM(
            model=model, api_key=settings.LLM_API_KEY, base_url=settings.LLM_BASE_URL
        )
        _watch_llm_errors(llm_instance, f"LLM {model}", health)
        _watch_llm_usage(llm_instance, f"LLM {model}", usage)
        chain.append(llm_instance)

    if not settings.CLOUDFLARE_ACCOUNT_ID or not settings.CLOUDFLARE_API_KEY:
        if len(chain) == 1:
            return chain[0]
        return _with_availability_logging(FallbackAdapter(chain))

    # Cloudflare Workers AI exposes an OpenAI-compatible endpoint, so it's a
    # drop-in second openai.LLM — falls back here when the primary provider
    # errors (e.g. Groq's free-tier rate limits).
    fallback = openai.LLM(
        model=settings.FALLBACK_LLM_MODEL,
        api_key=settings.CLOUDFLARE_API_KEY,
        base_url=f"https://api.cloudflare.com/client/v4/accounts/{settings.CLOUDFLARE_ACCOUNT_ID}/ai/v1",
    )
    _watch_llm_errors(fallback, "fallback LLM (Cloudflare)", health)
    _watch_llm_usage(fallback, "fallback LLM (Cloudflare)", usage)

    return _with_availability_logging(FallbackAdapter([*chain, fallback]))


def _with_availability_logging(adapter: FallbackAdapter) -> FallbackAdapter:
    def _on_availability_changed(event: AvailabilityChangedEvent) -> None:
        if event.available:
            logger.info("%s recovered, back in rotation", event.llm.label)
        else:
            logger.warning("%s unavailable, switching to next LLM", event.llm.label)

    adapter.on("llm_availability_changed", _on_availability_changed)
    return adapter


def _build_stt(provider: str | None, vad: Any) -> stt_module.STT[Any]:
    """STT chosen by STT_PROVIDER (or the user's pick); Deepgram/Cartesia stream natively."""
    # A choice is "<provider>" or "<provider>:<model>" (e.g. "deepgram:nova-2-general").
    provider, _, model = (provider or settings.STT_PROVIDER).partition(":")
    if provider == "cartesia":
        return cartesia.STT(api_key=settings.CARTESIA_API_KEY, model=model or NOT_GIVEN)
    if provider == "groq":
        # Whisper isn't streaming, so StreamAdapter + VAD cut the audio into utterances.
        whisper = openai.STT(
            model=model or settings.GROQ_STT_MODEL,
            api_key=settings.LLM_API_KEY,
            base_url=settings.LLM_BASE_URL,
        )
        return stt_module.StreamAdapter(stt=whisper, vad=vad)
    if model.startswith("flux"):
        return deepgram.STTv2(api_key=settings.DEEPGRAM_API_KEY, model=model)
    return deepgram.STT(api_key=settings.DEEPGRAM_API_KEY, model=model or "nova-3")


def _build_tts(provider: str | None = None) -> TTS[Any]:
    """TTS chosen by TTS_PROVIDER; only that provider's key is required."""
    provider, _, model = (provider or settings.TTS_PROVIDER).partition(":")
    api_key = {
        "elevenlabs": settings.ELEVENLABS_API_KEY,
        "deepgram": settings.DEEPGRAM_API_KEY,
        "cartesia": settings.CARTESIA_API_KEY,
        "rime": settings.RIME_API_KEY,
    }[provider]
    if not api_key:
        raise ValueError(f"TTS_PROVIDER={provider} but its API key is not set")

    # Unset optional settings fall back to each plugin's own default.
    if provider == "deepgram":
        return deepgram.TTS(api_key=api_key, model=model or settings.DEEPGRAM_TTS_MODEL)
    if provider == "cartesia":
        cartesia_model = model or settings.CARTESIA_MODEL
        if settings.CARTESIA_VOICE_ID:
            return cartesia.TTS(
                api_key=api_key, model=cartesia_model, voice=settings.CARTESIA_VOICE_ID
            )
        return cartesia.TTS(api_key=api_key, model=cartesia_model)
    if provider == "rime":
        # Persistent websocket skips per-request connection setup (lower latency).
        return rime.TTS(
            api_key=api_key,
            use_websocket=True,
            model=settings.RIME_MODEL or NOT_GIVEN,
            speaker=settings.RIME_SPEAKER or NOT_GIVEN,
        )
    kwargs: dict[str, str] = {}
    if model:
        kwargs["model"] = model
    if settings.ELEVENLABS_VOICE_ID:
        kwargs["voice_id"] = settings.ELEVENLABS_VOICE_ID
    return elevenlabs.TTS(api_key=api_key, **kwargs)


def prewarm(proc: JobProcess) -> None:
    # Silero's ONNX model load is blocking and slow; doing it once per idle
    # process keeps it off the call-answer path of every job.
    proc.userdata["vad"] = silero.VAD.load(min_silence_duration=0.3)


server = AgentServer(
    setup_fnc=prewarm,
    ws_url=settings.LIVEKIT_URL,
    api_key=settings.LIVEKIT_API_KEY,
    api_secret=settings.LIVEKIT_API_SECRET,
)


@server.rtc_session()
async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect()

    # Room is named "assistant-{user_id}-{conversation-uuid}" by
    # livekit_service.mint_token — this is how the worker learns which user
    # it's serving, since it runs outside FastAPI's request/response cycle
    # and has no other channel to receive that context at job start. user_id
    # is a UUID (36 chars) and itself contains dashes, so it must be sliced
    # by fixed length rather than split on "-".
    user_id = ctx.room.name.removeprefix("assistant-")[:36]

    # Per-call options chosen in the browser arrive as the user's token metadata.
    participant = await ctx.wait_for_participant(identity=user_id)
    try:
        choices = json.loads(participant.metadata or "{}")
    except ValueError:
        choices = {}
    preemptive = bool(choices.get("preemptive_generation", True))
    tts_provider = choices.get("tts_provider")
    if tts_provider not in settings.tts_providers:
        tts_provider = None
    stt_provider = choices.get("stt_provider")
    if stt_provider not in settings.stt_providers:
        stt_provider = None

    turn_detector = choices.get("turn_detector")
    if turn_detector not in settings.turn_detectors:
        turn_detector = settings.TURN_DETECTOR

    # Effective choices (defaults filled in) so latency can be compared across pipelines.
    conversation_id = await start_conversation(
        user_id,
        ctx.room.name,
        {
            "llm_model": choices.get("llm_model") or settings.llm_models[0],
            "stt_provider": stt_provider or settings.STT_PROVIDER,
            "tts_provider": tts_provider or settings.TTS_PROVIDER,
            "turn_detector": turn_detector,
        },
    )
    ctx.add_shutdown_callback(lambda: end_conversation(conversation_id))

    tts = _build_tts(tts_provider)
    llm_health = _LLMHealth()
    llm_usage = _LLMUsage()
    session: AgentSession[None] = AgentSession(
        stt=_build_stt(stt_provider, ctx.proc.userdata["vad"]),
        llm=_build_llm(llm_health, llm_usage, choices.get("llm_model")),
        tts=tts,
        vad=ctx.proc.userdata["vad"],
        turn_handling=TurnHandlingOptions(
            turn_detection=(
                EnglishModel() if turn_detector == "local" else inference.TurnDetector(version="v1-mini")
            ),
            preemptive_generation={"enabled": preemptive},
            endpointing={
                "min_delay": settings.ENDPOINTING_MIN_DELAY,
                "max_delay": settings.ENDPOINTING_MAX_DELAY,
            },
            # Plain voice-activity barge-in: the agent stops as soon as speech is
            # detected. The default "adaptive" model (active when running `dev`)
            # can classify short utterances as backchannel and keep talking.
            interruption={"mode": "vad", "min_duration": 0.3},
        ),
    )
    register_persistence(session, conversation_id)

    def _on_session_error(error_event: ErrorEvent) -> None:
        # Every LLM in the fallback chain has now failed for this turn —
        # session-level "error" only fires once FallbackAdapter itself gives
        # up, so this is the point to surface something to the user instead
        # of leaving the call silently stuck.
        if error_event.error.type != "llm_error" or error_event.error.recoverable:
            return

        message = (
            RATE_LIMIT_MESSAGE
            if llm_health.last_error_was_rate_limit
            else LLM_UNAVAILABLE_MESSAGE
        )
        asyncio.create_task(_notify_frontend(ctx, message))

    session.on("error", _on_session_error)

    llm_usage.on_update = lambda: _spawn(_publish_usage(ctx, llm_usage))
    _watch_latency(session, ctx, llm_usage, conversation_id)

    agent = Agent(
        instructions=build_system_prompt(datetime.now().astimezone()),
        tools=build_tools(user_id),
    )
    await session.start(agent=agent, room=ctx.room)

    # Esc in the browser sends an "interrupt" data message: stop the agent mid-sentence.
    def _on_data(packet: rtc.DataPacket) -> None:
        if packet.topic == "interrupt":
            session.interrupt()

    ctx.room.on("data_received", _on_data)


_background_tasks: set[asyncio.Task[None]] = set()


def _spawn(coro: Coroutine[None, None, None]) -> None:
    # asyncio only weakly references bare create_task() results.
    task = asyncio.create_task(coro)
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)


async def _publish_json(ctx: JobContext, topic: str, data: dict[str, Any]) -> None:
    try:
        await ctx.room.local_participant.publish_data(
            json.dumps(data).encode("utf-8"), reliable=True, topic=topic
        )
    except Exception:
        logger.exception("failed to publish %s to frontend", topic)


async def _publish_usage(ctx: JobContext, usage: _LLMUsage) -> None:
    await _publish_json(
        ctx,
        "llm-usage",
        {
            "input_tokens": usage.total_input_tokens,
            "output_tokens": usage.total_output_tokens,
            "calls": usage.calls,
        },
    )


def _reply_payload(
    m: Mapping[str, Any], stt: float | None, eot: float | None, tokens_in: int, tokens_out: int
) -> dict[str, Any]:
    return {
        "total": m.get("e2e_latency"),
        "stt": stt,
        "eot": eot,
        "llm": m.get("llm_node_ttft"),
        "tts": m.get("tts_node_ttfb"),
        "input_tokens": tokens_in,
        "output_tokens": tokens_out,
    }


def _watch_latency(
    session: AgentSession[None], ctx: JobContext, usage: _LLMUsage, conversation_id: str | None = None
) -> None:
    """Per-turn latency, from the metrics LiveKit attaches to each ChatMessage:
    the user message carries the STT delay, the assistant message the LLM
    time-to-first-token, TTS time-to-first-byte and end-to-end latency.
    Seconds; null when a stage didn't report (e.g. an interrupted turn).
    Tokens are the usage accrued since the previous reply, so tool-call round
    trips within one turn are all counted against that turn."""
    stt_delay: list[float | None] = [None]
    eot_delay: list[float | None] = [None]
    seen = [0, 0]  # input/output totals already attributed to earlier replies
    turn = [0]

    def _on_item(event: ConversationItemAddedEvent) -> None:
        item = event.item
        if not isinstance(item, ChatMessage):
            return
        m = item.metrics
        if item.role == "user":
            stt_delay[0] = m.get("transcription_delay")
            eot_delay[0] = m.get("end_of_turn_delay")
        elif item.role == "assistant" and m.get("e2e_latency") is not None:
            tokens_in = usage.total_input_tokens - seen[0]
            tokens_out = usage.total_output_tokens - seen[1]
            seen[:] = [usage.total_input_tokens, usage.total_output_tokens]
            payload = _reply_payload(m, stt_delay[0], eot_delay[0], tokens_in, tokens_out)
            _spawn(_publish_json(ctx, "latency", payload))
            if conversation_id:
                turn[0] += 1
                _spawn(save_reply_metric(conversation_id, turn[0], payload))

    session.on("conversation_item_added", _on_item)


async def _notify_frontend(ctx: JobContext, message: str) -> None:
    payload = json.dumps({"type": "agent_error", "message": message}).encode("utf-8")
    try:
        await ctx.room.local_participant.publish_data(
            payload, reliable=True, topic="agent-error"
        )
    except Exception:
        logger.exception("failed to publish agent error notification to frontend")


if __name__ == "__main__":
    cli.run_app(server)
