"""Ingest the sample policy PDFs into the vector store used by the policy assistant.

    uv run python -m scripts.ingest_policies [--allow-remote] [--force]

For each PDF in backend/data/policies/: extract the text page by page, chunk it, embed the
chunks with Gemini, and store them in document_chunks. A document whose content hash (SHA-256
of the PDF bytes) is unchanged is skipped; a changed one has all of its chunks replaced. Use
--force to re-ingest everything, for example after changing the chunk size.

Like seed_data, it refuses a database that is not on localhost unless --allow-remote is given.
"""

import argparse
import hashlib
import re
import sys
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from pypdf import PdfReader
from sqlalchemy import delete, func, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.assistant.chunking import chunk_pages
from app.assistant.provider import AssistantProvider, GeminiProvider, ProviderError
from app.models import Document, DocumentChunk
from scripts.seed_data import is_local_database

POLICIES_DIR = Path(__file__).resolve().parents[1] / "data" / "policies"

# pypdf renders reportlab's bullet glyph as DEL in layout mode.
_BULLET = "\x7f"


class IngestError(Exception):
    pass


@dataclass(frozen=True)
class ExtractedDocument:
    filename: str
    title: str
    content_hash: str
    pages: list[str]


@dataclass(frozen=True)
class IngestResult:
    filename: str
    status: str  # "added", "updated" or "unchanged"
    chunks: int


def _line_key(line: str) -> str:
    return re.sub(r"\d+", "#", " ".join(line.split()))


def clean_pages(raw_pages: Sequence[str]) -> list[str]:
    """Tidy layout-mode page text: drop lines repeated on every page (running headers and
    footers such as "Page 3"), turn bullet glyphs into "-", and strip indentation. Blank lines
    are kept because they mark paragraph breaks for the chunker."""
    if len(raw_pages) > 1:
        seen_on = Counter(
            key for page in raw_pages for key in {_line_key(ln) for ln in page.splitlines()} if key
        )
        repeated = {key for key, pages in seen_on.items() if pages == len(raw_pages)}
    else:
        repeated = set()
    cleaned = []
    for page in raw_pages:
        lines = []
        for line in page.splitlines():
            if _line_key(line) in repeated:
                continue
            line = line.strip()
            if line.startswith(_BULLET):
                line = "- " + line.lstrip(_BULLET).strip()
            lines.append(line)
        cleaned.append("\n".join(lines).strip())
    return cleaned


def extract_pdf(path: Path) -> ExtractedDocument:
    data = path.read_bytes()
    reader = PdfReader(path)
    raw_pages = [page.extract_text(extraction_mode="layout") for page in reader.pages]
    title = (reader.metadata.title if reader.metadata else None) or path.stem
    return ExtractedDocument(
        filename=path.name,
        title=title.strip(),
        content_hash=hashlib.sha256(data).hexdigest(),
        pages=clean_pages(raw_pages),
    )


def ingest_document(
    session: Session, doc: ExtractedDocument, provider: AssistantProvider, *, force: bool = False
) -> IngestResult:
    existing = session.scalar(select(Document).where(Document.filename == doc.filename))
    if existing is not None and existing.content_hash == doc.content_hash and not force:
        count = session.scalar(select(func.count()).where(DocumentChunk.document_id == existing.id))
        session.rollback()
        return IngestResult(doc.filename, "unchanged", count or 0)
    # Embedding takes a while (and may back off on rate limits): no transaction is held open.
    session.rollback()

    chunks = chunk_pages(doc.pages)
    if not chunks:
        raise IngestError(f"{doc.filename}: no extractable text")
    embeddings = provider.embed_documents([chunk.text for chunk in chunks])

    document = session.scalar(
        select(Document).where(Document.filename == doc.filename).with_for_update()
    )
    if document is None:
        document = Document(filename=doc.filename, title=doc.title, content_hash=doc.content_hash)
        session.add(document)
        session.flush()
        status = "added"
    else:
        session.execute(delete(DocumentChunk).where(DocumentChunk.document_id == document.id))
        document.title = doc.title
        document.content_hash = doc.content_hash
        status = "updated"
    session.add_all(
        DocumentChunk(
            document_id=document.id,
            page_number=chunk.page_number,
            chunk_index=chunk.chunk_index,
            text=chunk.text,
            embedding=embedding,
        )
        for chunk, embedding in zip(chunks, embeddings, strict=True)
    )
    session.commit()
    return IngestResult(doc.filename, status, len(chunks))


def _print_totals(session: Session) -> None:
    rows = session.execute(
        select(Document.filename, Document.title, func.count(DocumentChunk.id))
        .outerjoin(DocumentChunk, DocumentChunk.document_id == Document.id)
        .group_by(Document.id)
        .order_by(Document.filename)
    ).all()
    print(f"Documents in the database: {len(rows)}")
    for filename, title, count in rows:
        print(f"  {filename:<16} {count:>3} chunks  {title}")
    print(f"Chunks in the database: {sum(count for _, _, count in rows)}")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "--allow-remote",
        action="store_true",
        help="Required to ingest into a database that is not on localhost (e.g. Neon).",
    )
    parser.add_argument(
        "--force", action="store_true", help="Re-ingest every document, even if unchanged."
    )
    parser.add_argument("--dir", type=Path, default=POLICIES_DIR, help="Folder of PDFs.")
    args = parser.parse_args(argv)

    from app.core.config import get_settings
    from app.db.session import SessionLocal

    settings = get_settings()
    target = make_url(settings.database_url).render_as_string(hide_password=True)
    if not is_local_database(settings.database_url) and not args.allow_remote:
        print(f"ingest_policies: {target} is not local; pass --allow-remote", file=sys.stderr)
        return 2
    if settings.gemini_api_key is None:
        print("ingest_policies: GEMINI_API_KEY is not set", file=sys.stderr)
        return 2
    paths = sorted(args.dir.glob("*.pdf"))
    if not paths:
        print(f"ingest_policies: no PDFs in {args.dir}", file=sys.stderr)
        return 2

    # Longer backoff than the API uses: the free tier's per-minute quota resets within 60s.
    provider = GeminiProvider(
        api_key=settings.gemini_api_key.get_secret_value(),
        embedding_model=settings.gemini_embedding_model,
        answer_model=settings.gemini_answer_model,
        max_attempts=6,
        base_delay=2.0,
        max_delay=60.0,
    )
    print(f"Ingesting {len(paths)} PDFs into {target} with {settings.gemini_embedding_model}")
    with SessionLocal() as session:
        try:
            for path in paths:
                result = ingest_document(session, extract_pdf(path), provider, force=args.force)
                print(f"  {result.filename:<16} {result.status:<9} {result.chunks:>3} chunks")
        except (IngestError, ProviderError) as exc:
            session.rollback()
            print(f"ingest_policies: failed: {exc}", file=sys.stderr)
            return 1
        _print_totals(session)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
