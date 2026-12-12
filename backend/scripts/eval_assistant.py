"""Evaluate the policy assistant against the real Gemini API and the local vector store.

    uv run python -m scripts.eval_assistant [--output ../docs/eval-results.md]
    uv run python -m scripts.eval_assistant --similarity-report

The default mode sends each question in data/eval_questions.json through the same code path as
POST /api/v1/assistant/ask (embed, retrieve, threshold, generate, parse) and prints, per
question, PASS/FAIL with the reasons, then:

* retrieval hit rate: answerable questions whose expected document is in the top-k;
* answer correctness: answerable questions whose answer contains every expected fact;
* correct-refusal rate: unanswerable questions that got the not-found response.

An answerable question passes if all three hold for it: right document retrieved, grounded
answer, every expected fact present. An unanswerable one passes if it is refused.

--similarity-report embeds the calibration and evaluation questions and prints the best
retrieval score for each, without calling the answer model. It is how the threshold was chosen.

Needs GEMINI_API_KEY and an ingested local database. Like the other scripts it refuses a
non-local database unless --allow-remote is given.
"""

import argparse
import json
import sys
import time
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.assistant.provider import AssistantProvider, GeminiProvider, ProviderError
from app.assistant.retrieval import RetrievedChunk, search_chunks
from app.assistant.service import SYSTEM_PROMPT, build_prompt, parse_answer
from scripts.seed_data import is_local_database

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
EVAL_FILE = DATA_DIR / "eval_questions.json"
CALIBRATION_FILE = DATA_DIR / "threshold_calibration.json"


def normalise(text: str) -> str:
    """Lower case without commas or whitespace, so "$2,000" matches "$2000" and "36 months"
    matches "36  months"."""
    return "".join(text.lower().replace(",", "").split())


@dataclass
class Outcome:
    id: str
    question: str
    answerable: bool
    passed: bool
    reasons: list[str]
    best_score: float | None
    retrieved: list[RetrievedChunk]
    answer: str
    grounded: bool
    cited: list[RetrievedChunk]
    llm_called: bool
    retrieval_hit: bool | None
    facts_found: bool | None


def run_question(
    session: Session, provider: AssistantProvider, item: dict, *, top_k: int, threshold: float
) -> Outcome:
    # Mirrors app.assistant.service.answer_question, keeping the intermediate results.
    retrieved = search_chunks(session, provider.embed_query(item["question"]), top_k)
    session.rollback()
    best = retrieved[0].score if retrieved else None
    llm_called = best is not None and best >= threshold
    if llm_called:
        raw = provider.generate(SYSTEM_PROMPT, build_prompt(item["question"], retrieved))
        result = parse_answer(raw, retrieved)
    else:
        result = parse_answer("", retrieved)

    reasons: list[str] = []
    retrieval_hit = facts_found = None
    if item["answerable"]:
        titles = [chunk.document_title for chunk in retrieved]
        retrieval_hit = item["expected_document"] in titles
        if not retrieval_hit:
            reasons.append(f"expected document not in top-{top_k}")
        if not result.grounded:
            reasons.append(
                "refused (below threshold)" if not llm_called else "refused by the model"
            )
        missing = [
            f for f in item["expected_facts"] if normalise(f) not in normalise(result.answer)
        ]
        facts_found = result.grounded and not missing
        if result.grounded and missing:
            reasons.append(f"missing fact(s): {', '.join(missing)}")
        passed = retrieval_hit and bool(facts_found)
    else:
        passed = not result.grounded
        if not passed:
            reasons.append("answered instead of refusing")
    return Outcome(
        id=item["id"],
        question=item["question"],
        answerable=item["answerable"],
        passed=passed,
        reasons=reasons,
        best_score=best,
        retrieved=retrieved,
        answer=result.answer,
        grounded=result.grounded,
        cited=result.citations,
        llm_called=llm_called,
        retrieval_hit=retrieval_hit,
        facts_found=facts_found,
    )


def _rate(numerator: int, denominator: int) -> str:
    return f"{numerator}/{denominator} ({numerator / denominator:.0%})" if denominator else "n/a"


def summarise(outcomes: list[Outcome], top_k: int) -> list[str]:
    answerable = [o for o in outcomes if o.answerable]
    unanswerable = [o for o in outcomes if not o.answerable]
    return [
        f"Passed: {_rate(sum(o.passed for o in outcomes), len(outcomes))}",
        f"Retrieval hit rate (expected document in top-{top_k}): "
        + _rate(sum(bool(o.retrieval_hit) for o in answerable), len(answerable)),
        "Answer correctness (grounded and every expected fact present): "
        + _rate(sum(bool(o.facts_found) for o in answerable), len(answerable)),
        "Correct-refusal rate (unanswerable refused): "
        + _rate(sum(not o.grounded for o in unanswerable), len(unanswerable)),
        "False refusals (answerable refused): "
        + _rate(sum(not o.grounded for o in answerable), len(answerable)),
        f"LLM calls: {sum(o.llm_called for o in outcomes)} of {len(outcomes)} questions",
    ]


def print_outcome(o: Outcome) -> None:
    status = "PASS" if o.passed else "FAIL"
    kind = "answerable" if o.answerable else "unanswerable"
    best = f"{o.best_score:.4f}" if o.best_score is not None else "-"
    print(f"[{status}] {o.id} ({kind}, best similarity {best})")
    print(f"       Q: {o.question}")
    print(f"       A: {o.answer}")
    if o.cited and o.grounded:
        cited = "; ".join(f"{c.document_title} p.{c.page_number} ({c.score:.3f})" for c in o.cited)
        print(f"       cited: {cited}")
    if o.reasons:
        print(f"       why: {'; '.join(o.reasons)}")


def write_markdown(
    path: Path, outcomes: list[Outcome], summary: list[str], settings, elapsed: float
) -> None:
    lines = [
        "# Policy assistant evaluation",
        "",
        f"- Date: {date.today().isoformat()}",
        f"- Embedding model: `{settings.gemini_embedding_model}` (768 dimensions, L2-normalised)",
        f"- Answer model: `{settings.gemini_answer_model}`",
        f"- top-k: {settings.assistant_top_k}; similarity threshold: "
        f"{settings.assistant_min_similarity}",
        f"- Questions: `backend/data/eval_questions.json` ({len(outcomes)}); run time "
        f"{elapsed:.0f}s",
        "- Command: `uv run python -m scripts.eval_assistant --output ../docs/eval-results.md`",
        "",
        "## Summary",
        "",
        *[f"- {line}" for line in summary],
        "",
        "## Per question",
        "",
        "| Result | Question | Best similarity | Right document in top-k | Answer |",
        "|---|---|---|---|---|",
    ]
    for o in outcomes:
        hit = "n/a" if o.retrieval_hit is None else ("yes" if o.retrieval_hit else "no")
        best = f"{o.best_score:.4f}" if o.best_score is not None else "-"
        answer = o.answer.replace("|", "\\|").replace("\n", " ")
        result = "PASS" if o.passed else "FAIL: " + "; ".join(o.reasons)
        lines.append(f"| {result} | `{o.id}`: {o.question} | {best} | {hit} | {answer} |")
    lines += ["", "## Citations returned", ""]
    for o in outcomes:
        if o.grounded:
            cited = ", ".join(f"{c.document_title} p.{c.page_number}" for c in o.cited)
            lines.append(f"- `{o.id}`: {cited}")
        else:
            lines.append(f"- `{o.id}`: none (not found)")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def similarity_report(session: Session, provider: AssistantProvider, top_k: int) -> None:
    calibration = json.loads(CALIBRATION_FILE.read_text())
    evaluation = json.loads(EVAL_FILE.read_text())["questions"]
    groups = {
        "calibration: answerable": calibration["answerable"],
        "calibration: in-domain but absent": calibration["in_domain_absent"],
        "calibration: off-topic": calibration["off_topic"],
        "eval: answerable": [q["question"] for q in evaluation if q["answerable"]],
        "eval: unanswerable": [q["question"] for q in evaluation if not q["answerable"]],
    }
    for name, questions in groups.items():
        scores = []
        print(f"\n{name}")
        for question in questions:
            best = search_chunks(session, provider.embed_query(question), top_k)[0]
            scores.append(best.score)
            print(f"  {best.score:.4f}  {question}  -> {best.document_title} p.{best.page_number}")
        print(
            f"  min {min(scores):.4f}  max {max(scores):.4f}  mean {sum(scores) / len(scores):.4f}"
        )
    session.rollback()


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--similarity-report", action="store_true")
    parser.add_argument("--output", type=Path, help="Also write the results as Markdown here.")
    parser.add_argument("--allow-remote", action="store_true")
    args = parser.parse_args(argv)

    from app.core.config import get_settings
    from app.db.session import SessionLocal

    settings = get_settings()
    target = make_url(settings.database_url).render_as_string(hide_password=True)
    if not is_local_database(settings.database_url) and not args.allow_remote:
        print(f"eval_assistant: {target} is not local; pass --allow-remote", file=sys.stderr)
        return 2
    if settings.gemini_api_key is None:
        print("eval_assistant: GEMINI_API_KEY is not set", file=sys.stderr)
        return 2
    provider = GeminiProvider(
        api_key=settings.gemini_api_key.get_secret_value(),
        embedding_model=settings.gemini_embedding_model,
        answer_model=settings.gemini_answer_model,
        max_attempts=6,
        base_delay=2.0,
        max_delay=60.0,
    )
    top_k, threshold = settings.assistant_top_k, settings.assistant_min_similarity

    with SessionLocal() as session:
        try:
            if args.similarity_report:
                similarity_report(session, provider, top_k)
                return 0
            print(
                f"Models: embedding {settings.gemini_embedding_model}, answer "
                f"{settings.gemini_answer_model}; top-k {top_k}; threshold {threshold}\n"
            )
            started = time.monotonic()
            outcomes = []
            for item in json.loads(EVAL_FILE.read_text())["questions"]:
                outcome = run_question(session, provider, item, top_k=top_k, threshold=threshold)
                print_outcome(outcome)
                outcomes.append(outcome)
            elapsed = time.monotonic() - started
        except ProviderError as exc:
            print(f"eval_assistant: provider failure: {exc.reason}", file=sys.stderr)
            return 1

    summary = summarise(outcomes, top_k)
    print()
    for line in summary:
        print(line)
    if args.output:
        write_markdown(args.output, outcomes, summary, settings, elapsed)
        print(f"\nWrote {args.output}")
    return 0 if all(o.passed for o in outcomes) else 1


if __name__ == "__main__":
    raise SystemExit(main())
