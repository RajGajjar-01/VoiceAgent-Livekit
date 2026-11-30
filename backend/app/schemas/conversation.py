from datetime import datetime

from pydantic import BaseModel


class ConversationResponse(BaseModel):
    id: str
    room: str
    started_at: datetime
    ended_at: datetime | None


class ConversationMessageResponse(BaseModel):
    id: str
    role: str
    content: str
    created_at: datetime


class ReplyMetricResponse(BaseModel):
    turn: int
    total: float | None
    stt: float | None
    eot: float | None
    llm: float | None
    tts: float | None
    input_tokens: int
    output_tokens: int


class StageAverages(BaseModel):
    stt: float | None
    eot: float | None
    llm: float | None
    tts: float | None


class DayLatency(BaseModel):
    date: str
    p50_total: float | None
    replies: int


class PipelineLatency(BaseModel):
    llm_model: str | None
    stt_provider: str | None
    tts_provider: str | None
    turn_detector: str | None
    replies: int
    p50_total: float | None


class LatencySummaryResponse(BaseModel):
    replies: int
    avg_total: float | None
    p50_total: float | None
    p95_total: float | None
    stage_avg: StageAverages
    by_day: list[DayLatency]
    by_pipeline: list[PipelineLatency]
