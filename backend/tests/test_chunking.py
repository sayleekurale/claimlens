import pytest

from app.assistant.chunking import CHUNK_OVERLAP, CHUNK_SIZE, chunk_pages, split_text


def _sentences(count: int, prefix: str = "Clause") -> list[str]:
    return [
        f"{prefix} {i} sets out a specific rule of this sample policy wording."
        for i in range(count)
    ]


def _shared_prefix_suffix(previous: str, current: str) -> str:
    """Longest start of `current` that is also an end of `previous`."""
    for length in range(min(len(previous), len(current)), 0, -1):
        if previous.endswith(current[:length]):
            return current[:length]
    return ""


def test_short_text_is_one_chunk() -> None:
    assert split_text("A short paragraph. Another sentence.") == [
        "A short paragraph. Another sentence."
    ]


def test_wrapped_lines_are_joined_and_blank_text_gives_no_chunks() -> None:
    assert split_text("This line is\nwrapped by the PDF\n   renderer.") == [
        "This line is wrapped by the PDF renderer."
    ]
    assert split_text("  \n\n  ") == []


def test_chunks_respect_the_size_limit() -> None:
    chunks = split_text(" ".join(_sentences(60)))
    assert len(chunks) > 3
    assert all(len(chunk) <= CHUNK_SIZE for chunk in chunks)


def test_consecutive_chunks_overlap_by_whole_sentences_within_the_limit() -> None:
    chunks = split_text(" ".join(_sentences(60)))
    for previous, current in zip(chunks, chunks[1:], strict=False):
        shared = _shared_prefix_suffix(previous, current)
        assert 0 < len(shared) <= CHUNK_OVERLAP
        # Sentences here are shorter than the overlap, so the overlap is whole sentences.
        assert shared.startswith("Clause ") and shared.endswith(".")


def test_chunks_end_on_sentence_boundaries() -> None:
    chunks = split_text(" ".join(_sentences(60)))
    assert all(chunk.endswith("wording.") for chunk in chunks)
    assert all(chunk.startswith("Clause ") for chunk in chunks)


def test_long_last_sentence_overlaps_with_a_word_aligned_tail() -> None:
    # Unique words, so the shared text between chunks is only the deliberate overlap.
    sentences = [
        f"Sentence {n} " + " ".join(f"s{n}w{i}" for i in range(40)) + " ends." for n in range(6)
    ]
    assert all(len(sentence) > CHUNK_OVERLAP for sentence in sentences)
    chunks = split_text(" ".join(sentences))
    assert len(chunks) > 1
    for previous, current in zip(chunks, chunks[1:], strict=False):
        shared = _shared_prefix_suffix(previous, current)
        assert 0 < len(shared) <= CHUNK_OVERLAP
        # Cut between words, never inside one.
        assert previous[-len(shared) - 1] == " "


def test_prefers_a_paragraph_break_over_filling_the_chunk() -> None:
    first = " ".join(_sentences(8, "Alpha"))  # about 480 characters
    second = " ".join(_sentences(8, "Beta"))
    chunks = split_text(f"{first}\n\n{second}")
    # Both paragraphs would not fit in one chunk; the cut is at the paragraph break, not in
    # the middle of the second paragraph.
    assert chunks[0] == first
    assert chunks[1].endswith(second)
    assert "Alpha" not in chunks[1] or chunks[1].index("Beta") < 160


def test_paragraph_breaks_are_kept_inside_a_chunk() -> None:
    assert split_text("First paragraph.\n\nSecond paragraph.") == [
        "First paragraph.\n\nSecond paragraph."
    ]


def test_sentence_longer_than_the_chunk_is_split_between_words() -> None:
    sentence = " ".join(f"word{i}" for i in range(400)) + "."
    chunks = split_text(sentence, size=200, overlap=40)
    assert all(len(chunk) <= 200 for chunk in chunks)
    words = set(sentence.removesuffix(".").split())
    assert all(token.removesuffix(".") in words for chunk in chunks for token in chunk.split())


def test_word_longer_than_the_chunk_is_split_between_characters() -> None:
    chunks = split_text("x" * 450, size=200, overlap=0)
    assert chunks == ["x" * 200, "x" * 200, "x" * 50]


def test_numbered_list_item_is_not_split_from_its_number() -> None:
    text = "1. Cosmetic treatment is excluded. 2. Dental treatment is excluded."
    chunks = split_text(text, size=40, overlap=0)
    assert chunks == ["1. Cosmetic treatment is excluded.", "2. Dental treatment is excluded."]


@pytest.mark.parametrize(("size", "overlap"), [(0, 0), (100, 100), (100, -1)])
def test_rejects_invalid_sizes(size: int, overlap: int) -> None:
    with pytest.raises(ValueError):
        split_text("Some text.", size=size, overlap=overlap)


def test_chunks_keep_their_page_numbers_and_never_span_pages() -> None:
    page_one = " ".join(_sentences(20, "One"))
    page_three = "Three is short."
    chunks = chunk_pages([page_one, "", page_three])

    assert [c.chunk_index for c in chunks] == list(range(len(chunks)))
    assert {c.page_number for c in chunks} == {1, 3}
    assert all("Three" not in c.text for c in chunks if c.page_number == 1)
    assert [c.text for c in chunks if c.page_number == 3] == [page_three]


def test_heading_at_the_bottom_of_a_page_moves_to_the_next_page() -> None:
    chunks = chunk_pages(
        [
            "4.4 Previous section\n\nIts last sentence.\n\n"
            "5. Deductibles\n\n5.1 Compulsory Deductible",
            "You must pay the first $250 of every claim.",
        ]
    )
    assert [(c.page_number, c.text) for c in chunks] == [
        (1, "4.4 Previous section\n\nIts last sentence."),
        (
            2,
            "5. Deductibles\n\n5.1 Compulsory Deductible\n\n"
            "You must pay the first $250 of every claim.",
        ),
    ]


def test_a_chunk_never_ends_with_a_section_heading() -> None:
    body = " ".join(_sentences(9, "Body"))  # about 540 characters
    text = f"{body}\n\n4. Waiting periods\n\n" + " ".join(_sentences(9, "Rule"))
    chunks = split_text(text)
    assert not chunks[0].endswith("4. Waiting periods")
    assert chunks[1].startswith("4. Waiting periods") or "\n\n4. Waiting periods\n\n" in chunks[1]
