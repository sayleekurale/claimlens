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

    @field_validator("database_url")
    @classmethod
    def use_psycopg_driver(cls, value: str) -> str:
        for scheme in _PLAIN_POSTGRES_SCHEMES:
            if value.startswith(scheme):
                return _PSYCOPG_SCHEME + value.removeprefix(scheme)
        if not value.startswith(_PSYCOPG_SCHEME):
            raise ValueError("DATABASE_URL must be a postgresql:// or postgresql+psycopg:// URL")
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
