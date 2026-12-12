"""Split page text into overlapping chunks that keep their page number.

Input is one string per page in which blank lines separate paragraphs (line breaks inside a
paragraph are just wrapping). The text is cut into sentences, and sentences are packed into
chunks of at most `size` characters:

* a chunk ends at a paragraph break when there is one in its second half, otherwise at the last
  sentence that fits, so chunks rarely start or end mid-thought;
* each chunk after the first repeats about `overlap` characters from the end of the one before
  it: whole sentences when they fit, otherwise a word-aligned tail of the last sentence;
* a sentence longer than `size` is split between words (and a word longer than `size`, which
  real policy text does not have, is split between characters).

Chunks never span two pages, so a citation's page number is always exact. A numbered section
heading left at the bottom of a page ("5.1 Compulsory Deductible") is moved to the top of the
next page, where its content is.
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass

CHUNK_SIZE = 800
CHUNK_OVERLAP = 150
# A paragraph break is only used as the cut point if the chunk is at least this full.
MIN_FILL_FOR_PARAGRAPH_CUT = 0.5

_PARAGRAPH_BREAK = re.compile(r"\n\s*\n")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9(\"'$])")
_LIST_NUMBER = re.compile(r"^\d+\.$")
# "5.1 Compulsory Deductible", "3.1 Section A: Own damage": short, no closing punctuation.
_NUMBERED_HEADING = re.compile(r"^\d+(\.\d+)*\.? +\S.{0,75}(?<![.:;!?,])$")


@dataclass(frozen=True)
class Chunk:
    page_number: int
    chunk_index: int
    text: str


@dataclass(frozen=True)
class _Unit:
    text: str
    starts_paragraph: bool


def _joined_length(units: Sequence[_Unit]) -> int:
    if not units:
        return 0
    gaps = sum(2 if unit.starts_paragraph else 1 for unit in units[1:])
    return sum(len(unit.text) for unit in units) + gaps


def _join(units: Sequence[_Unit]) -> str:
    parts = [units[0].text]
    for unit in units[1:]:
        parts.append(("\n\n" if unit.starts_paragraph else " ") + unit.text)
    return "".join(parts)


def _sentences(paragraph: str) -> list[str]:
    pieces = _SENTENCE_END.split(paragraph)
    merged: list[str] = []
    for piece in pieces:
        # "1. Cosmetic treatment ..." is a list item, not a one-word sentence "1.".
        if merged and _LIST_NUMBER.match(merged[-1]):
            merged[-1] = f"{merged[-1]} {piece}"
        else:
            merged.append(piece)
    return merged


def _split_long(text: str, size: int) -> list[str]:
    """Split text longer than `size` between words, or between characters as a last resort."""
    parts: list[str] = []
    current = ""
    for word in text.split(" "):
        while len(word) > size:
            if current:
                parts.append(current)
                current = ""
            parts.append(word[:size])
            word = word[size:]
        candidate = f"{current} {word}" if current else word
        if len(candidate) <= size:
            current = candidate
        else:
            parts.append(current)
            current = word
    if current:
        parts.append(current)
    return parts


def _units(text: str, size: int) -> list[_Unit]:
    units: list[_Unit] = []
    for paragraph in _PARAGRAPH_BREAK.split(text):
        paragraph = " ".join(paragraph.split())
        if not paragraph:
            continue
        first = True
        for sentence in _sentences(paragraph):
            for part in _split_long(sentence, size) if len(sentence) > size else [sentence]:
                units.append(_Unit(part, starts_paragraph=first))
                first = False
    return units


def _cut_point(units: Sequence[_Unit], size: int) -> int:
    """How many of `units` go in the chunk being closed: up to the last paragraph break that
    leaves it at least half full, else all of them."""
    min_fill = size * MIN_FILL_FOR_PARAGRAPH_CUT
    for i in range(len(units) - 1, 0, -1):
        if units[i].starts_paragraph and _joined_length(units[:i]) >= min_fill:
            # Never leave a section heading as the last line of a chunk.
            while (
                i > 1 and _is_heading(units[i - 1]) and _joined_length(units[: i - 1]) >= min_fill
            ):
                i -= 1
            return i
    return len(units)


def _is_heading(unit: _Unit) -> bool:
    return unit.starts_paragraph and bool(_NUMBERED_HEADING.match(unit.text))


def _overlap_tail(units: Sequence[_Unit], overlap: int) -> list[_Unit]:
    tail: list[_Unit] = []
    for unit in reversed(units):
        if _joined_length([unit, *tail]) > overlap:
            break
        tail.insert(0, unit)
    if tail or overlap <= 0:
        return tail
    # The last sentence alone is longer than the overlap: repeat its last words instead.
    words = units[-1].text.split(" ")
    kept: list[str] = []
    while words and len(" ".join([words[-1], *kept])) <= overlap:
        kept.insert(0, words.pop())
    return [_Unit(" ".join(kept), starts_paragraph=False)] if kept else []


def split_text(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    if size <= 0 or not 0 <= overlap < size:
        raise ValueError("need size > 0 and 0 <= overlap < size")
    chunks: list[list[_Unit]] = []
    current: list[_Unit] = []
    for unit in _units(text, size):
        while current and _joined_length([*current, unit]) > size:
            cut = _cut_point(current, size)
            closed, carried = current[:cut], current[cut:]
            chunks.append(closed)
            with_overlap = [*_overlap_tail(closed, overlap), *carried]
            current = with_overlap if _joined_length([*with_overlap, unit]) <= size else carried
        current.append(unit)
    if current:
        chunks.append(current)
    return [_join(chunk) for chunk in chunks]


def _keep_headings_with_content(pages: Sequence[str]) -> list[str]:
    pages = list(pages)
    for i in range(len(pages) - 1):
        paragraphs = [p for p in _PARAGRAPH_BREAK.split(pages[i]) if p.strip()]
        moved: list[str] = []
        while len(paragraphs) > 1 and _NUMBERED_HEADING.match(" ".join(paragraphs[-1].split())):
            moved.insert(0, paragraphs.pop())
        if moved:
            pages[i] = "\n\n".join(paragraphs)
            pages[i + 1] = "\n\n".join([*moved, pages[i + 1]])
    return pages


def chunk_pages(
    pages: Sequence[str], size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP
) -> list[Chunk]:
    """Chunk a document's pages (page 1 first). `chunk_index` runs across the whole document."""
    chunks: list[Chunk] = []
    for page_number, page_text in enumerate(_keep_headings_with_content(pages), start=1):
        for text in split_text(page_text, size, overlap):
            chunks.append(Chunk(page_number, len(chunks), text))
    return chunks
