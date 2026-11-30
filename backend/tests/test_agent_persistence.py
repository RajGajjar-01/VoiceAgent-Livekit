import pytest

from app.agent import persistence


async def test_save_reply_metric_swallows_db_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom() -> None:
        raise RuntimeError("db down")

    monkeypatch.setattr(persistence, "SessionLocal", boom)

    await persistence.save_reply_metric("conv-1", 1, {"total": 1.0})  # must not raise
