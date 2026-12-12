import logging
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.roles import AnyRole
from app.assistant.provider import AssistantProvider, ProviderError, get_assistant_provider
from app.assistant.rate_limit import Limits, request_time, reserve
from app.assistant.service import answer_question
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db.session import get_db
from app.schemas.assistant import AskRequest, AskResponse, Citation
from app.schemas.common import error_responses

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/assistant", tags=["assistant"])

DbSession = Annotated[Session, Depends(get_db)]
Provider = Annotated[AssistantProvider, Depends(get_assistant_provider)]
Now = Annotated[datetime, Depends(request_time)]


@router.post(
    "/ask",
    response_model=AskResponse,
    summary="Ask a question about the sample policy documents",
    responses=error_responses(401, 422, 429, 503),
)
def ask(
    body: AskRequest, claims: AnyRole, db: DbSession, provider: Provider, now: Now
) -> AskResponse:
    """Answers only from the policy documents, citing the excerpts used.

    When the documents do not cover the question the answer is a fixed refusal with
    `grounded: false` and no citations.

    Questions are rate limited per user and across all users; over a limit the response is
    429 with a `Retry-After` header (seconds).
    """
    settings = get_settings()
    # Authentication and validation have already passed, so this question will cost provider
    # calls: record it now, before calling the provider, so a provider failure still counts.
    decision = reserve(db, user_id=claims.sub, now=now, limits=Limits.from_settings(settings))
    if not decision.allowed:
        db.rollback()
        logger.warning("Policy assistant rate limit reached: %s", decision.scope)
        raise ApiError(
            429,
            "too_many_requests",
            "Too many questions. Please try again later.",
            headers={"Retry-After": str(decision.retry_after)},
        )
    # Commit before the provider call: records the question and releases the advisory lock.
    db.commit()
    try:
        result = answer_question(
            db,
            provider,
            body.question,
            top_k=settings.assistant_top_k,
            min_similarity=settings.assistant_min_similarity,
        )
    except ProviderError as exc:
        logger.warning("Policy assistant unavailable: %s", exc.reason)
        raise ApiError(
            503,
            "service_unavailable",
            "The policy assistant is temporarily unavailable. Please try again later.",
        ) from None
    return AskResponse(
        answer=result.answer,
        grounded=result.grounded,
        citations=[
            Citation(
                document_title=c.document_title,
                page_number=c.page_number,
                excerpt=c.text,
                score=round(c.score, 4),
            )
            for c in result.citations
        ],
    )
