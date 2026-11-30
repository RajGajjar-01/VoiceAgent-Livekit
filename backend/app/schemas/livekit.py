from pydantic import BaseModel


class LiveKitTokenResponse(BaseModel):
    token: str
    url: str
    room: str


class LiveKitOptionsResponse(BaseModel):
    llm_models: list[str]
    tts_providers: list[str]
    default_tts_provider: str
    stt_providers: list[str]
    default_stt_provider: str
    turn_detectors: list[str]
    default_turn_detector: str
