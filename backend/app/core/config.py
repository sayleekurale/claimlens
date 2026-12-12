from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = Field(alias="DATABASE_URL")
    jwt_secret: SecretStr = Field(alias="JWT_SECRET", min_length=32)
    env: Literal["local", "test", "staging", "production"] = Field(default="local", alias="ENV")


@lru_cache
def get_settings() -> Settings:
    return Settings()
