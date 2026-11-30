from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1.conversations import router
from app.core.dependencies import get_conversation_repository, get_current_user_id
from app.services.metrics_service import summarize


def _row(day: int, total: float | None, stt=0.2, eot=0.3, llm=0.4, tts=0.1, **tags: str) -> tuple[Any, Any]:
    conv = SimpleNamespace(
        started_at=datetime(2026, 11, day, 10, tzinfo=UTC),
        llm_model=tags.get("llm_model", "m1"),
        stt_provider=tags.get("stt_provider", "deepgram"),
        tts_provider="elevenlabs",
        turn_detector="local",
    )
    return conv, SimpleNamespace(total=total, stt=stt, eot=eot, llm=llm, tts=tts)


def test_summary_with_no_replies_is_empty_not_error() -> None:
    s = summarize([])

    assert s["replies"] == 0
    assert s["avg_total"] is None and s["p50_total"] is None and s["p95_total"] is None
    assert s["stage_avg"] == {"stt": None, "eot": None, "llm": None, "tts": None}
    assert s["by_day"] == [] and s["by_pipeline"] == []


def test_summary_skips_null_stages_per_stage() -> None:
    s = summarize([_row(1, 1.0, stt=0.2), _row(1, 3.0, stt=None)])

    assert s["stage_avg"]["stt"] == 0.2
    assert s["stage_avg"]["llm"] == 0.4


def test_summary_p50_by_day_and_pipeline() -> None:
    rows = [_row(1, 1.0), _row(1, 3.0), _row(2, 2.0, llm_model="m2")]

    s = summarize(rows)

    assert s["replies"] == 3
    assert s["avg_total"] == 2.0 and s["p50_total"] == 2.0
    assert s["by_day"] == [
        {"date": "2026-11-01", "p50_total": 2.0, "replies": 2},
        {"date": "2026-11-02", "p50_total": 2.0, "replies": 1},
    ]
    by_model = {p["llm_model"]: p for p in s["by_pipeline"]}
    assert by_model["m1"]["replies"] == 2 and by_model["m2"]["p50_total"] == 2.0


def test_conversation_metrics_404_for_other_user() -> None:
    class _Repo:
        async def get_reply_metrics(self, conversation_id: str, user_id: str) -> None:
            return None

    app = FastAPI()
    app.include_router(router, prefix="/conversations")
    app.dependency_overrides[get_current_user_id] = lambda: "someone-else"
    app.dependency_overrides[get_conversation_repository] = lambda: _Repo()

    res = TestClient(app).get("/conversations/abc/metrics")

    assert res.status_code == 404
