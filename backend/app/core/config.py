import re
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]

DEFAULT_ALLOWED_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]

# scheme://host[:port], exactly as a browser sends it in the Origin header.
_ORIGIN = re.compile(r"^https?://[^/\s]+$")
# Hosted providers (Neon included) hand out plain postgres URLs; SQLAlchemy would read those as
# the psycopg2 driver, which is not installed.
_PLAIN_POSTGRES_SCHEMES = ("postgresql://", "postgres://")
_PSYCOPG_SCHEME = "postgresql+psycopg://"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = Field(alias="DATABASE_URL")
    jwt_secret: SecretStr = Field(alias="JWT_SECRET", min_length=32)
    env: Literal["local", "test", "staging", "production"] = Field(default="local", alias="ENV")
    allowed_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: list(DEFAULT_ALLOWED_ORIGINS), alias="ALLOWED_ORIGINS"
    )

    # Policy assistant. Without a key the app still starts; /assistant/ask answers 503.
    gemini_api_key: SecretStr | None = Field(default=None, alias="GEMINI_API_KEY")
    gemini_embedding_model: str = Field(
        default="gemini-embedding-001", alias="GEMINI_EMBEDDING_MODEL"
    )
    gemini_answer_model: str = Field(default="gemini-3.5-flash-lite", alias="GEMINI_ANSWER_MODEL")
    assistant_top_k: int = Field(default=5, ge=1, le=20, alias="ASSISTANT_TOP_K")
    # Cosine similarity of the best chunk below which the question is refused without an LLM
    # call. Chosen from measured scores; see docs/decisions.md.
    assistant_min_similarity: float = Field(
        default=0.60, ge=0.0, le=1.0, alias="ASSISTANT_MIN_SIMILARITY"
    )
    # Rate limits on /assistant/ask, to keep within the provider's free-tier quota. The window is
    # capped at a day so the two-day cleanup of old rows never removes rows still counted.
    assistant_user_limit: int = Field(default=10, ge=1, alias="ASSISTANT_USER_LIMIT")
    assistant_user_window_seconds: int = Field(
        default=3600, ge=60, le=86400, alias="ASSISTANT_USER_WINDOW_SECONDS"
    )
    assistant_daily_limit: int = Field(default=150, ge=1, alias="ASSISTANT_DAILY_LIMIT")

    @field_validator("database_url")
    @classmethod
    def use_psycopg_driver(cls, value: str) -> str:
        for scheme in _PLAIN_POSTGRES_SCHEMES:
            if value.startswith(scheme):
                return _PSYCOPG_SCHEME + value.removeprefix(scheme)
        if not value.startswith(_PSYCOPG_SCHEME):
            raise ValueError("DATABASE_URL must be a postgresql:// or postgresql+psycopg:// URL")
        return value

    @field_validator("gemini_api_key", mode="before")
    @classmethod
    def empty_key_is_unset(cls, value: object) -> object:
        # `GEMINI_API_KEY=` (the .env.example placeholder) means "not configured".
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("allowed_origins")
    @classmethod
    def check_origins(cls, origins: list[str]) -> list[str]:
        for origin in origins:
            if not _ORIGIN.match(origin):
                raise ValueError(
                    f"invalid origin {origin!r}: use scheme://host[:port] with no path or "
                    "trailing slash; wildcards are not allowed"
                )
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
