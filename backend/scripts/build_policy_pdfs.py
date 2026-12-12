"""Build the sample policy PDFs from their Markdown sources.

    uv run python -m scripts.build_policy_pdfs

Reads backend/data/policies/*.md and writes a .pdf next to each. Only the Markdown features the
policy documents use are supported: `#`/`##`/`###` headings, paragraphs, `>` notes, `-` and
`1.` lists, pipe tables and `**bold**`.

The output is byte-for-byte reproducible (reportlab's invariant mode fixes the creation date and
document ID), so rebuilding unchanged sources does not change the content hash that ingestion
uses to skip unchanged documents.
"""

import html
import re
import sys
from collections.abc import Iterator, Sequence
from pathlib import Path

from reportlab import rl_config

rl_config.invariant = 1

from reportlab.lib import colors  # noqa: E402  (must follow the invariant setting)
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet  # noqa: E402
from reportlab.lib.units import mm  # noqa: E402
from reportlab.platypus import (  # noqa: E402
    ListFlowable,
    ListItem,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

POLICIES_DIR = Path(__file__).resolve().parents[1] / "data" / "policies"
FOOTER = "Fictional sample document. Northwind Assurance is not a real insurer."

_styles = getSampleStyleSheet()
STYLES = {
    "h1": ParagraphStyle("h1", parent=_styles["Title"], fontSize=17, spaceAfter=8),
    "h2": ParagraphStyle("h2", parent=_styles["Heading2"], fontSize=13, spaceBefore=10),
    "h3": ParagraphStyle("h3", parent=_styles["Heading3"], fontSize=11, spaceBefore=6),
    "body": ParagraphStyle("body", parent=_styles["BodyText"], fontSize=10, leading=13.5),
    "note": ParagraphStyle(
        "note",
        parent=_styles["BodyText"],
        fontSize=9.5,
        leading=12.5,
        textColor=colors.HexColor("#7a2e00"),
        backColor=colors.HexColor("#fff4e5"),
        borderPadding=6,
        spaceBefore=4,
        spaceAfter=10,
    ),
    "cell": ParagraphStyle("cell", parent=_styles["BodyText"], fontSize=9.5, leading=12),
}


def inline(text: str) -> str:
    """Escape for reportlab's mini-HTML, then turn **bold** into <b>bold</b>."""
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", html.escape(text, quote=False))


def blocks(markdown: str) -> Iterator[tuple[str, list[str]]]:
    """Group lines into (kind, lines) blocks: heading, note, ul, ol, table or paragraph."""
    lines = markdown.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i].rstrip()
        if not line:
            i += 1
            continue
        if line.startswith("#"):
            yield "h" + str(len(line) - len(line.lstrip("#"))), [line.lstrip("#").strip()]
            i += 1
            continue
        kind = (
            "note"
            if line.startswith(">")
            else "table"
            if line.startswith("|")
            else "ul"
            if line.startswith("- ")
            else "ol"
            if re.match(r"\d+\. ", line)
            else "p"
        )
        group = []
        while i < len(lines) and lines[i].strip():
            current = lines[i].rstrip()
            if current.startswith("#") or (kind == "p" and current.startswith(("- ", "|", ">"))):
                break
            group.append(current)
            i += 1
        yield kind, group


def table(rows: list[str]) -> Table:
    cells = [[c.strip() for c in row.strip("|").split("|")] for row in rows]
    body = [row for row in cells if not all(re.fullmatch(r":?-+:?", c) for c in row)]
    data = [[Paragraph(inline(c), STYLES["cell"]) for c in row] for row in body]
    t = Table(data, colWidths=[(A4[0] - 40 * mm) / len(body[0])] * len(body[0]), repeatRows=1)
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e8eef6")),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#b8c2cc")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    return t


def flowables(markdown: str) -> list:
    story: list = []
    for kind, lines in blocks(markdown):
        if kind in ("h1", "h2", "h3"):
            story.append(Paragraph(inline(lines[0]), STYLES[kind]))
        elif kind == "note":
            text = " ".join(line.lstrip("> ").strip() for line in lines)
            story.append(Paragraph(inline(text), STYLES["note"]))
        elif kind == "table":
            story += [table(lines), Spacer(1, 6)]
        elif kind in ("ul", "ol"):
            items = [re.sub(r"^(- |\d+\. )", "", line) for line in lines]
            story.append(
                ListFlowable(
                    [ListItem(Paragraph(inline(item), STYLES["body"])) for item in items],
                    bulletType="bullet" if kind == "ul" else "1",
                    leftIndent=14,
                    bulletFontSize=8 if kind == "ul" else 10,
                )
            )
        else:
            story.append(Paragraph(inline(" ".join(lines)), STYLES["body"]))
    return story


def _footer(canvas, doc) -> None:
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#666666"))
    canvas.drawString(20 * mm, 12 * mm, FOOTER)
    canvas.drawRightString(A4[0] - 20 * mm, 12 * mm, f"Page {doc.page}")
    canvas.restoreState()


def build(source: Path) -> Path:
    markdown = source.read_text(encoding="utf-8")
    title = markdown.splitlines()[0].lstrip("# ").strip()
    target = source.with_suffix(".pdf")
    doc = SimpleDocTemplate(
        str(target),
        pagesize=A4,
        leftMargin=20 * mm,
        rightMargin=20 * mm,
        topMargin=18 * mm,
        bottomMargin=20 * mm,
        title=title,
        author="Northwind Assurance (fictional)",
        subject="Fictional sample insurance policy",
    )
    doc.build(flowables(markdown), onFirstPage=_footer, onLaterPages=_footer)
    return target


def main(argv: Sequence[str] | None = None) -> int:
    sources = sorted(POLICIES_DIR.glob("*.md"))
    if not sources:
        print(f"build_policy_pdfs: no Markdown files in {POLICIES_DIR}", file=sys.stderr)
        return 1
    from pypdf import PdfReader

    for source in sources:
        target = build(source)
        pages = len(PdfReader(target).pages)
        print(f"{source.name} -> {target.name} ({pages} pages, {target.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
