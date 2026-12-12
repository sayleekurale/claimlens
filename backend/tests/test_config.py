import pytest
from pydantic import ValidationError

from app.core.config import Settings

BASE = {
    "DATABASE_URL": "postgresql+psycopg://u:p@localhost:5432/db",
    "JWT_SECRET": "x" * 32,
}


def make_settings(**overrides: str) -> Settings:
    return Settings(_env_file=None, **{**BASE, **overrides})  # type: ignore[call-arg]


def test_allowed_origins_default_to_local_frontend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)

    assert make_settings().allowed_origins == ["http://localhost:5173", "http://127.0.0.1:5173"]


def test_allowed_origins_are_read_comma_separated() -> None:
    settings = make_settings(
        ALLOWED_ORIGINS=" https://app.example.com , https://admin.example.com:8443,"
    )

    assert settings.allowed_origins == ["https://app.example.com", "https://admin.example.com:8443"]


@pytest.mark.parametrize(
    "value",
    [
        "*",
        "https://app.example.com/",  # browsers send origins without a trailing slash
        "https://app.example.com/path",
        "app.example.com",
        "ftp://app.example.com",
    ],
)
def test_malformed_or_wildcard_origins_are_rejected(value: str) -> None:
    with pytest.raises(ValidationError):
        make_settings(ALLOWED_ORIGINS=value)


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        # What Neon's dashboard hands out: the psycopg (v3) driver must be selected explicitly.
        (
            "postgresql://u:p@ep-x.aws.neon.tech/db?sslmode=require&channel_binding=require",
            "postgresql+psycopg://u:p@ep-x.aws.neon.tech/db?sslmode=require&channel_binding=require",
        ),
        ("postgres://u:p@host/db", "postgresql+psycopg://u:p@host/db"),
        ("postgresql+psycopg://u:p@host/db", "postgresql+psycopg://u:p@host/db"),
    ],
)
def test_database_url_is_normalized_to_the_psycopg_driver(given: str, expected: str) -> None:
    assert make_settings(DATABASE_URL=given).database_url == expected


def test_other_database_drivers_are_rejected() -> None:
    with pytest.raises(ValidationError):
        make_settings(DATABASE_URL="postgresql+psycopg2://u:p@host/db")
