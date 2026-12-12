from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models import Document, DocumentChunk
from scripts import ingest_policies
from scripts.ingest_policies import (
    POLICIES_DIR,
    ExtractedDocument,
    clean_pages,
    extract_pdf,
    ingest_document,
)
from tests.assistant_fakes import FakeProvider

PAGE = (
    "1. About this policy\n\nThis policy covers the home named in the schedule. "
    "It lasts twelve months.\n\n2. Definitions\n\nExcess means the part of a claim you pay."
)


@pytest.fixture
def empty_corpus(db_session: Session) -> Session:
    """No documents, whatever the database holds; rolled back after the test."""
    db_session.execute(delete(Document))
    db_session.commit()
    return db_session


def _doc(pages: list[str], content_hash: str = "hash-1", filename: str = "home.pdf"):
    return ExtractedDocument(
        filename=filename, title="Sample Home Policy", content_hash=content_hash, pages=pages
    )


def _chunks(session: Session, filename: str = "home.pdf") -> list[DocumentChunk]:
    return list(
        session.scalars(
            select(DocumentChunk)
            .join(Document)
            .where(Document.filename == filename)
            .order_by(DocumentChunk.chunk_index)
        )
    )


def test_first_run_adds_the_document_and_its_chunks(empty_corpus: Session) -> None:
    provider = FakeProvider()
    result = ingest_document(empty_corpus, _doc([PAGE, PAGE]), provider)

    assert (result.status, result.chunks) == ("added", 2)
    chunks = _chunks(empty_corpus)
    assert [(c.page_number, c.chunk_index) for c in chunks] == [(1, 0), (2, 1)]
    assert len(chunks[0].embedding) == 768
    # One batched embedding call with exactly the stored chunk texts.
    assert provider.document_batches == [[c.text for c in chunks]]


def test_unchanged_document_is_skipped_without_embedding(empty_corpus: Session) -> None:
    ingest_document(empty_corpus, _doc([PAGE]), FakeProvider())
    ids_before = [c.id for c in _chunks(empty_corpus)]

    provider = FakeProvider()
    result = ingest_document(empty_corpus, _doc([PAGE]), provider)

    assert (result.status, result.chunks) == ("unchanged", 1)
    assert provider.document_batches == []
    assert [c.id for c in _chunks(empty_corpus)] == ids_before


def test_changed_document_has_its_chunks_replaced(empty_corpus: Session) -> None:
    ingest_document(empty_corpus, _doc([PAGE]), FakeProvider())
    ingest_document(empty_corpus, _doc([PAGE], filename="other.pdf"), FakeProvider())
    old_ids = {c.id for c in _chunks(empty_corpus)}

    result = ingest_document(empty_corpus, _doc([PAGE, "A new page."], "hash-2"), FakeProvider())

    assert (result.status, result.chunks) == ("updated", 2)
    chunks = _chunks(empty_corpus)
    assert [c.text for c in chunks][-1] == "A new page."
    assert old_ids.isdisjoint(c.id for c in chunks)
    assert empty_corpus.scalar(select(func.count()).select_from(Document)) == 2
    assert (
        empty_corpus.scalar(select(Document.content_hash).where(Document.filename == "home.pdf"))
        == "hash-2"
    )
    # The other document is untouched.
    assert len(_chunks(empty_corpus, "other.pdf")) == 1


def test_force_reingests_an_unchanged_document(empty_corpus: Session) -> None:
    ingest_document(empty_corpus, _doc([PAGE]), FakeProvider())
    provider = FakeProvider()
    result = ingest_document(empty_corpus, _doc([PAGE]), provider, force=True)
    assert result.status == "updated"
    assert len(provider.document_batches) == 1


def test_clean_pages_drops_running_footers_and_normalises_bullets() -> None:
    pages = [
        "   Heading\n\n \x7f   First bullet\n   Sample footer. Page 1",
        "   Body text\n   Sample footer. Page 2",
    ]
    assert clean_pages(pages) == ["Heading\n\n- First bullet", "Body text"]


def test_extracts_the_committed_motor_policy_pdf() -> None:
    doc = extract_pdf(POLICIES_DIR / "motor.pdf")
    assert doc.title == "Northwind DriveSafe Private Car Insurance Policy"
    assert len(doc.pages) == 4
    assert len(doc.content_hash) == 64
    text = " ".join(" ".join(doc.pages).split())
    assert "Above 1,500cc $400" in text
    assert "not a real insurer" not in text  # the running footer is stripped


def test_refuses_a_remote_database_without_allow_remote(monkeypatch, capsys) -> None:
    remote = SimpleNamespace(
        database_url="postgresql+psycopg://u:secret@ep-example.neon.tech/db",
        gemini_api_key="unused",
    )
    monkeypatch.setattr("app.core.config.get_settings", lambda: remote)

    assert ingest_policies.main(["--dir", str(Path(POLICIES_DIR))]) == 2
    err = capsys.readouterr().err
    assert "pass --allow-remote" in err
    assert "secret" not in err
