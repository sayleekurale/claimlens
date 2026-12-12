from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Document, DocumentChunk


@dataclass(frozen=True)
class RetrievedChunk:
    document_title: str
    page_number: int
    text: str
    # Cosine similarity, 1 - cosine distance: 1.0 is identical direction.
    score: float


def search_chunks(
    session: Session, query_embedding: Sequence[float], k: int
) -> list[RetrievedChunk]:
    """The `k` chunks closest to the query by cosine distance, best first.

    The ORDER BY is the bare distance expression so Postgres can use the HNSW index.
    """
    distance = DocumentChunk.embedding.cosine_distance(list(query_embedding))
    rows = session.execute(
        select(Document.title, DocumentChunk.page_number, DocumentChunk.text, distance)
        .join(Document, Document.id == DocumentChunk.document_id)
        .order_by(distance)
        .limit(k)
    ).all()
    return [
        RetrievedChunk(document_title=title, page_number=page, text=text, score=1.0 - float(d))
        for title, page, text, d in rows
    ]
