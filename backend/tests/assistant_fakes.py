"""Deterministic stand-ins for the Gemini provider. No test talks to the real API."""

import math
from collections.abc import Sequence

from app.models import EMBEDDING_DIMENSIONS


def unit_vector(*weights: float) -> list[float]:
    """A 768-dimension unit vector with `weights` in its first dimensions and zeros after."""
    vector = [*weights, *([0.0] * (EMBEDDING_DIMENSIONS - len(weights)))]
    norm = math.sqrt(sum(v * v for v in vector))
    return [v / norm for v in vector]


def angled(degrees: float) -> list[float]:
    """Unit vector at `degrees` from dimension 0, towards dimension 1: cosine with
    unit_vector(1) is cos(degrees)."""
    radians = math.radians(degrees)
    return unit_vector(math.cos(radians), math.sin(radians))


class FakeProvider:
    """Records calls. `embed_query` returns `query_vector`; `embed_documents` gives each text a
    distinct deterministic vector; `generate` returns `answer`."""

    def __init__(self, *, query_vector: list[float] | None = None, answer: str = "") -> None:
        self.query_vector = query_vector or unit_vector(1.0)
        self.answer = answer
        self.queries: list[str] = []
        self.document_batches: list[list[str]] = []
        self.prompts: list[tuple[str, str]] = []

    def embed_query(self, text: str) -> list[float]:
        self.queries.append(text)
        return self.query_vector

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        self.document_batches.append(list(texts))
        return [unit_vector(1.0, (sum(map(ord, text)) % 97) / 97) for text in texts]

    def generate(self, system_prompt: str, prompt: str) -> str:
        self.prompts.append((system_prompt, prompt))
        return self.answer
