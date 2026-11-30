import json
import logging
import time
import uuid

import httpx
from livekit import api

from app.core.config import LIVE_LLM_MODELS, settings

_log = logging.getLogger(__name__)
_llm_fetched_at = -3600.0
# Models on the endpoint that are not chat LLMs (speech, safety, embeddings, agent systems).
_NOT_CHAT = ("whisper", "guard", "tts", "orpheus", "playai", "embed", "moderation", "safeguard", "compound")


async def refresh_live_llm_models() -> None:
    """Fill LIVE_LLM_MODELS from {LLM_BASE_URL}/models, at most once an hour (failures count too)."""
    global _llm_fetched_at
    if time.monotonic() - _llm_fetched_at < 3600:
        return
    _llm_fetched_at = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            res = await client.get(
                f"{settings.LLM_BASE_URL.rstrip('/')}/models",
                headers={"Authorization": f"Bearer {settings.LLM_API_KEY}"},
            )
            res.raise_for_status()
        ids = sorted(m["id"] for m in res.json().get("data", []) if not any(x in m["id"].lower() for x in _NOT_CHAT))
        if ids:
            LIVE_LLM_MODELS[:] = ids
    except Exception:
        _log.warning("could not list LLM models from %s, using the built-in list", settings.LLM_BASE_URL)


def mint_token(
    user_id: str,
    display_name: str | None,
    preemptive_generation: bool = True,
    llm_model: str | None = None,
    tts_provider: str | None = None,
    stt_provider: str | None = None,
    turn_detector: str | None = None,
) -> tuple[str, str]:
    """Mints a LiveKit room-join token for the given user.

    Per-call agent options ride in the token metadata, which the worker reads
    from the participant — it has no other channel from the browser at start."""

    room_name = f"assistant-{user_id}-{uuid.uuid4()}"
    token = (
        api.AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)
        .with_identity(user_id)
        .with_name(display_name or user_id)
        .with_metadata(json.dumps(
                {
                    "user_id": user_id,
                    "preemptive_generation": preemptive_generation,
                    "llm_model": llm_model,
                    "tts_provider": tts_provider,
                    "stt_provider": stt_provider,
                    "turn_detector": turn_detector,
                }
            ))
        .with_grants(
            api.VideoGrants(
                room_join=True,
                room=room_name,
                can_publish=True,
                can_subscribe=True,
                can_publish_data=True,
            )
        )
    )
    return token.to_jwt(), room_name
