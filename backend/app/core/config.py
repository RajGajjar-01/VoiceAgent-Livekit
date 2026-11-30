from typing import ClassVar, Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

# Deepgram models offered in the UI as "deepgram:<model>". Flux is a separate
# conversational STT endpoint with its own end-of-turn detection.
DEEPGRAM_STT_MODELS = ["nova-3", "nova-3-multilingual", "nova-2-general", "nova-2-conversationalai", "flux-general-en"]
DEEPGRAM_TTS_VOICES = [
    "aura-2-andromeda-en",
    "aura-2-asteria-en",
    "aura-2-luna-en",
    "aura-2-orion-en",
    "aura-2-arcas-en",
    "aura-2-apollo-en",
    "aura-2-zeus-en",
    "aura-2-helios-en",
]


# Cartesia models offered as "cartesia:<model>". ink-2 is a turn-detecting STT
# (like Deepgram Flux); sonic-turbo trades some quality for speed.
CARTESIA_STT_MODELS = ["ink-whisper", "ink-2"]
CARTESIA_TTS_MODELS = ["sonic-3", "sonic-turbo", "sonic-2"]


class Settings(BaseSettings):
    ENVIRONMENT: Literal["development", "production"] = "development"
    LOG_LEVEL: str = "INFO"

    # Set DATABASE_URL directly (e.g. Railway's managed Postgres plugin), or
    # leave it unset and provide the discrete POSTGRES_* vars instead (used
    # for local dev via docker-compose).
    DATABASE_URL: str | None = None
    POSTGRES_USER: str | None = None
    POSTGRES_PASSWORD: str | None = None
    POSTGRES_SERVER: str | None = None
    POSTGRES_PORT: int = 5432
    POSTGRES_DB: str | None = None

    REDIS_URL: str

    GOOGLE_CLIENT_ID: str
    GOOGLE_CLIENT_SECRET: str
    GOOGLE_REDIRECT_URI: str

    JWT_SECRET: str
    JWT_EXPIRY_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRY_DAYS: int = 7
    REFRESH_TOKEN_ENCRYPTION_KEY: str

    FRONTEND_URL: str
    ALLOWED_ORIGINS: list[str]
    COOKIE_SECURE: bool = False

    LIVEKIT_URL: str
    LIVEKIT_API_KEY: str
    LIVEKIT_API_SECRET: str

    DEEPGRAM_API_KEY: str
    # Speech recognition provider. "groq" runs Whisper on the LLM_* Groq key
    # (non-streaming, so it waits for the end of each utterance).
    # End-of-turn wait: seconds of silence before the agent may reply. The max
    # applies when the turn detector thinks you are mid-sentence (library
    # defaults are 0.5 / 3.0). Lower = snappier, but cuts off slow speakers.
    ENDPOINTING_MIN_DELAY: float = 0.2
    ENDPOINTING_MAX_DELAY: float = 1.2
    STT_PROVIDER: Literal["deepgram", "cartesia", "groq"] = "deepgram"
    # End-of-turn model: "local" runs on the worker CPU, "inference" is LiveKit's hosted one.
    TURN_DETECTOR: Literal["local", "inference"] = "local"
    GROQ_STT_MODEL: str = "whisper-large-v3-turbo"

    # Generic LLM_* names (not GROQ_*) so swapping providers is an .env
    # change, not a code change — LLM_BASE_URL just needs to point at any
    # OpenAI-compatible chat completions endpoint.
    LLM_API_KEY: str
    LLM_BASE_URL: str = "https://api.groq.com/openai/v1"
    LLM_MODEL: str = "llama-3.3-70b-versatile"
    # Optional comma-separated priority list sharing LLM_API_KEY/LLM_BASE_URL.
    # Groq rate-limits per model, so chaining several models multiplies the
    # headroom. Unset -> just LLM_MODEL.
    LLM_MODELS: str | None = None

    # Fallback LLM, used via FallbackAdapter when the primary provider errors
    # (e.g. Groq's free-tier rate limits). Optional — if either is unset, the
    # worker runs with just the primary LLM and no fallback.
    CLOUDFLARE_ACCOUNT_ID: str | None = None
    CLOUDFLARE_API_KEY: str | None = None
    FALLBACK_LLM_MODEL: str = "@cf/qwen/qwen3.8-27b"

    # TTS provider for the voice agent. Only the chosen provider's key is needed.
    TTS_PROVIDER: Literal["elevenlabs", "deepgram", "cartesia", "rime"] = "elevenlabs"
    ELEVENLABS_API_KEY: str = ""
    ELEVENLABS_VOICE_ID: str | None = None
    DEEPGRAM_TTS_MODEL: str = "aura-2-andromeda-en"  # uses DEEPGRAM_API_KEY
    CARTESIA_API_KEY: str = ""
    CARTESIA_MODEL: str = "sonic-3"
    CARTESIA_VOICE_ID: str | None = None  # unset -> plugin default voice
    RIME_API_KEY: str = ""
    RIME_MODEL: str | None = None  # unset -> plugin default
    RIME_SPEAKER: str | None = None

    model_config = SettingsConfigDict(env_file=".env", env_ignore_empty=True, extra="ignore")

    turn_detectors: ClassVar[list[str]] = ["local", "inference"]

    @property
    def stt_providers(self) -> list[str]:
        options: list[str] = []
        if self.DEEPGRAM_API_KEY:
            options += [f"deepgram:{m}" for m in DEEPGRAM_STT_MODELS]
        if self.CARTESIA_API_KEY:
            options += [f"cartesia:{m}" for m in CARTESIA_STT_MODELS]
        if "api.groq.com" in self.LLM_BASE_URL and self.LLM_API_KEY:
            options.append("groq")
        return options

    @property
    def tts_providers(self) -> list[str]:
        options: list[str] = []
        if self.ELEVENLABS_API_KEY:
            options.append("elevenlabs")
        if self.DEEPGRAM_API_KEY:
            options += [f"deepgram:{v}" for v in DEEPGRAM_TTS_VOICES]
        if self.CARTESIA_API_KEY:
            options += [f"cartesia:{m}" for m in CARTESIA_TTS_MODELS]
        if self.RIME_API_KEY:
            options.append("rime")
        return options

    @property
    def llm_models(self) -> list[str]:
        models = [m.strip() for m in (self.LLM_MODELS or "").split(",") if m.strip()]
        return models or [self.LLM_MODEL]

    @property
    def database_url(self) -> str:
        if self.DATABASE_URL:
            # Railway (and most managed providers) hand out postgres:// or
            # postgresql:// URLs; SQLAlchemy's async engine needs the
            # +asyncpg driver in the scheme.
            return self.DATABASE_URL.replace("postgres://", "postgresql://", 1).replace(
                "postgresql://", "postgresql+asyncpg://", 1
            )
        if not (self.POSTGRES_USER and self.POSTGRES_PASSWORD and self.POSTGRES_SERVER and self.POSTGRES_DB):
            raise ValueError(
                "Set DATABASE_URL, or all of POSTGRES_USER/POSTGRES_PASSWORD/"
                "POSTGRES_SERVER/POSTGRES_DB"
            )
        return (
            f"postgresql+asyncpg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_SERVER}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )


settings = Settings()  # type: ignore[call-arg]
