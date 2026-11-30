from collections import defaultdict
from collections.abc import Iterable
from statistics import mean, median, quantiles
from typing import Any

STAGES = ("stt", "eot", "llm", "tts")
PIPELINE_KEYS = ("llm_model", "stt_provider", "tts_provider", "turn_detector")


def _avg(xs: list[float]) -> float | None:
    return mean(xs) if xs else None


def _p50(xs: list[float]) -> float | None:
    return median(xs) if xs else None


def _p95(xs: list[float]) -> float | None:
    if not xs:
        return None
    # quantiles() needs 2+ points; with one reply its only value is every percentile.
    return xs[0] if len(xs) == 1 else quantiles(xs, n=20, method="inclusive")[-1]


def summarize(rows: Iterable[tuple[Any, Any]]) -> dict[str, Any]:
    """Aggregate (conversation, reply_metric) pairs. Nulls are skipped per stage, never counted as zero."""
    rows = list(rows)
    totals = [m.total for _, m in rows if m.total is not None]

    by_day: dict[str, list[float]] = defaultdict(list)
    by_pipeline: dict[tuple[str | None, ...], list[float]] = defaultdict(list)
    for conv, m in rows:
        if m.total is None:
            continue
        by_day[conv.started_at.date().isoformat()].append(m.total)
        by_pipeline[tuple(getattr(conv, k) for k in PIPELINE_KEYS)].append(m.total)

    return {
        "replies": len(rows),
        "avg_total": _avg(totals),
        "p50_total": _p50(totals),
        "p95_total": _p95(totals),
        "stage_avg": {s: _avg([getattr(m, s) for _, m in rows if getattr(m, s) is not None]) for s in STAGES},
        "by_day": [
            {"date": d, "p50_total": _p50(xs), "replies": len(xs)} for d, xs in sorted(by_day.items())
        ],
        "by_pipeline": [
            {**dict(zip(PIPELINE_KEYS, key, strict=True)), "replies": len(xs), "p50_total": _p50(xs)}
            for key, xs in by_pipeline.items()
        ],
    }
