"""Gemini access for the assistant: embeddings and answer generation, with retries.

Everything that can go wrong at the provider (bad key, quota, outage, timeout, an unusable
response) surfaces as `ProviderError`, which carries only a short reason code. Provider error
messages are never logged or passed on: they can echo request details.
"""

import logging
import math
import random
import time
from collections.abc import Callable, Sequence
from functools import lru_cache
from typing import Protocol, TypeVar

from google import genai
from google.genai import errors, types

from app.core.config import get_settings
from app.models.document import EMBEDDING_DIMENSIONS

logger = logging.getLogger(__name__)

T = TypeVar("T")

# Request timeout, 408, rate limit / quota, and server-side failures.
RETRYABLE_STATUS_CODES = frozenset({408, 429, 500, 502, 503, 504, 529})
EMBED_BATCH_SIZE = 50
MAX_ANSWER_TOKENS = 2048


class ProviderError(Exception):
    """The model provider failed or is not configured. `reason` is safe to log."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class AssistantProvider(Protocol):
    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...

    def generate(self, system_prompt: str, prompt: str) -> str: ...


def l2_normalize(vector: Sequence[float]) -> list[float]:
    """Scale to unit length. Truncated (768-of-3072) Gemini embeddings are not unit length."""
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0 or not math.isfinite(norm):
        raise ProviderError("bad_response")
    return [value / norm for value in vector]


def _reason_for(status_code: int | None) -> str:
    if status_code == 429:
        return "rate_limited"
    if status_code in (401, 403):
        return "auth_failed"
    if status_code is not None and status_code >= 500:
        return "upstream_error"
    return f"http_{status_code}"


class GeminiProvider:
    def __init__(
        self,
        *,
        api_key: str,
        embedding_model: str,
        answer_model: str,
        max_attempts: int = 3,
        base_delay: float = 1.0,
        max_delay: float = 8.0,
        timeout_seconds: float = 30.0,
        client: genai.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        # The SDK's own retries stay off (no retry_options) so `_call` is the only retry loop.
        self._client = client or genai.Client(
            api_key=api_key, http_options=types.HttpOptions(timeout=int(timeout_seconds * 1000))
        )
        self.embedding_model = embedding_model
        self.answer_model = answer_model
        self._max_attempts = max_attempts
        self._base_delay = base_delay
        self._max_delay = max_delay
        self._sleep = sleep

    def _call(self, operation: str, fn: Callable[[], T]) -> T:
        for attempt in range(1, self._max_attempts + 1):
            try:
                return fn()
            except errors.APIError as exc:
                retryable = exc.code in RETRYABLE_STATUS_CODES
                reason = _reason_for(exc.code)
            except Exception as exc:  # noqa: BLE001 - network failures from the HTTP stack
                retryable = True
                reason = f"transport_{type(exc).__name__}"
            logger.warning(
                "Gemini %s failed: %s (attempt %d of %d)",
                operation,
                reason,
                attempt,
                self._max_attempts,
            )
            if not retryable or attempt == self._max_attempts:
                raise ProviderError(reason) from None
            delay = min(self._max_delay, self._base_delay * 2 ** (attempt - 1))
            # Jitter spreads retries from concurrent callers; not security sensitive.
            self._sleep(delay + random.uniform(0, delay / 2))  # noqa: S311
        raise AssertionError("unreachable")

    def _embed(self, texts: Sequence[str], task_type: str) -> list[list[float]]:
        vectors: list[list[float]] = []
        for start in range(0, len(texts), EMBED_BATCH_SIZE):
            batch = list(texts[start : start + EMBED_BATCH_SIZE])
            response = self._call(
                "embedding",
                lambda batch=batch: self._client.models.embed_content(
                    model=self.embedding_model,
                    contents=batch,
                    config=types.EmbedContentConfig(
                        task_type=task_type, output_dimensionality=EMBEDDING_DIMENSIONS
                    ),
                ),
            )
            embeddings = response.embeddings or []
            if len(embeddings) != len(batch) or any(
                len(e.values or []) != EMBEDDING_DIMENSIONS for e in embeddings
            ):
                raise ProviderError("bad_response")
            vectors.extend(l2_normalize(e.values or []) for e in embeddings)
        return vectors

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        return self._embed(texts, "RETRIEVAL_DOCUMENT")

    def embed_query(self, text: str) -> list[float]:
        return self._embed([text], "RETRIEVAL_QUERY")[0]

    def generate(self, system_prompt: str, prompt: str) -> str:
        response = self._call(
            "generation",
            lambda: self._client.models.generate_content(
                model=self.answer_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt, max_output_tokens=MAX_ANSWER_TOKENS
                ),
            ),
        )
        # None when the model returned no text (for example a blocked response).
        return response.text or ""


class UnconfiguredProvider:
    """Stands in when GEMINI_API_KEY is unset, so the API starts and the assistant answers 503."""

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        raise ProviderError("not_configured")

    def embed_query(self, text: str) -> list[float]:
        raise ProviderError("not_configured")

    def generate(self, system_prompt: str, prompt: str) -> str:
        raise ProviderError("not_configured")


@lru_cache
def _gemini_provider() -> GeminiProvider:
    settings = get_settings()
    assert settings.gemini_api_key is not None  # noqa: S101 - checked by the caller
    return GeminiProvider(
        api_key=settings.gemini_api_key.get_secret_value(),
        embedding_model=settings.gemini_embedding_model,
        answer_model=settings.gemini_answer_model,
    )


def get_assistant_provider() -> AssistantProvider:
    """FastAPI dependency. Short retries: a person is waiting for the answer."""
    if get_settings().gemini_api_key is None:
        return UnconfiguredProvider()
    return _gemini_provider()
