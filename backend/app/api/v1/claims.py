import secrets
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.pagination import Pagination, paginate
from app.api.roles import CustomerOrAdmin, RecordRole, Staff
from app.api.scoping import is_customer, visible_claims, visible_policies
from app.core.errors import ApiError
from app.db.session import get_db
from app.models import Claim, ClaimStatus, Policy, UserRole
from app.schemas.auth import AccessTokenClaims
from app.schemas.claim import ClaimCreate, ClaimRead, ClaimStaffRead, ClaimStatusUpdate
from app.schemas.common import Page, error_responses

router = APIRouter(prefix="/claims", tags=["claims"])

DbSession = Annotated[Session, Depends(get_db)]

DECISION_STATUSES = frozenset(
    {ClaimStatus.APPROVED, ClaimStatus.PARTIALLY_APPROVED, ClaimStatus.REJECTED}
)

# Customers and staff get different response models, so these routes set
# response_model=None and pick the model per caller; the docs show the staff shape.
_CUSTOMER_NOTE = "Customers receive the same fields without `reviewed_by` and `is_synthetic`."


def _new_claim_number() -> str:
    return f"CLM-{secrets.token_hex(6).upper()}"


def _not_found() -> ApiError:
    return ApiError(404, "not_found", "Claim not found")


def _invalid(field: str, message: str) -> ApiError:
    return ApiError(
        422,
        "validation_error",
        message,
        details=[{"field": f"body.{field}", "message": message}],
    )


def _read_model(caller: AccessTokenClaims) -> type[ClaimRead]:
    return ClaimRead if is_customer(caller) else ClaimStaffRead


def _present(claim: Claim, caller: AccessTokenClaims) -> ClaimRead:
    return _read_model(caller).model_validate(claim)


@router.get(
    "",
    response_model=None,
    responses={
        200: {"model": Page[ClaimStaffRead], "description": _CUSTOMER_NOTE},
        **error_responses(401, 403),
    },
)
def list_claims(
    caller: RecordRole,
    db: DbSession,
    page: Pagination,
    policy_id: int | None = None,
    claim_status: Annotated[ClaimStatus | None, Query(alias="status")] = None,
) -> Page[ClaimRead]:
    """List claims the caller can see. Customers only get claims on their own policies."""
    stmt = visible_claims(caller)
    if policy_id is not None:
        stmt = stmt.where(Claim.policy_id == policy_id)
    if claim_status is not None:
        stmt = stmt.where(Claim.status == claim_status)
    rows, meta = paginate(db, stmt.order_by(Claim.id), page)
    # The page type must match the caller's model: a Page[ClaimRead] would serialize staff
    # items as ClaimRead and silently drop their extra fields.
    model = _read_model(caller)
    return Page[model](data=[model.model_validate(row) for row in rows], pagination=meta)


@router.get(
    "/{claim_id}",
    response_model=None,
    responses={
        200: {"model": ClaimStaffRead, "description": _CUSTOMER_NOTE},
        **error_responses(401, 403, 404),
    },
)
def get_claim(claim_id: int, caller: RecordRole, db: DbSession) -> ClaimRead:
    claim = db.scalars(visible_claims(caller).where(Claim.id == claim_id)).one_or_none()
    if claim is None:
        raise _not_found()
    return _present(claim, caller)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=None,
    responses={
        201: {"model": ClaimStaffRead, "description": _CUSTOMER_NOTE},
        **error_responses(401, 403, 422),
    },
)
def create_claim(payload: ClaimCreate, caller: CustomerOrAdmin, db: DbSession) -> ClaimRead:
    """File a claim. Customers can only file against their own policies."""
    policy = db.scalars(
        visible_policies(caller).where(Policy.id == payload.policy_id)
    ).one_or_none()
    if policy is None:
        raise ApiError(
            422,
            "invalid_reference",
            "Policy not found",
            details=[{"field": "body.policy_id", "message": "Policy not found"}],
        )
    if payload.amount_claimed > policy.coverage_amount:
        raise _invalid("amount_claimed", "amount_claimed exceeds the policy's coverage_amount")
    latest_incident = min(policy.end_date, date.today())
    if not policy.start_date <= payload.incident_date <= latest_incident:
        raise _invalid(
            "incident_date", "incident_date must fall within the policy period and not be future"
        )

    claim = Claim(
        claim_number=_new_claim_number(),
        **payload.model_dump(),
        status=ClaimStatus.SUBMITTED,
    )
    db.add(claim)
    db.commit()
    db.refresh(claim)
    return _present(claim, caller)


def _approved_amount(claim: Claim, payload: ClaimStatusUpdate) -> Decimal | None:
    requested = payload.amount_approved
    if payload.status is ClaimStatus.APPROVED:
        amount = requested if requested is not None else claim.amount_claimed
        if amount > claim.amount_claimed:
            raise _invalid("amount_approved", "amount_approved cannot exceed amount_claimed")
        return amount
    if payload.status is ClaimStatus.PARTIALLY_APPROVED:
        if requested is None or requested >= claim.amount_claimed:
            raise _invalid(
                "amount_approved",
                "partially_approved needs an amount_approved below amount_claimed",
            )
        return requested
    if requested is not None:
        raise _invalid("amount_approved", f"amount_approved is not allowed for {payload.status}")
    return None


@router.patch(
    "/{claim_id}",
    response_model=ClaimStaffRead,
    responses=error_responses(401, 403, 404, 422),
)
def update_claim_status(
    claim_id: int, payload: ClaimStatusUpdate, caller: Staff, db: DbSession
) -> ClaimRead:
    """Change a claim's status; the caller is recorded as `reviewed_by`.

    Analysts can move claims between `submitted` and `under_review`. Recording or changing a
    decision (`approved`, `partially_approved`, `rejected`, `amount_approved`) is admin-only.
    """
    claim = db.get(Claim, claim_id)
    if claim is None:
        raise _not_found()

    touches_decision = (
        payload.status in DECISION_STATUSES
        or claim.status in DECISION_STATUSES
        or "amount_approved" in payload.model_fields_set
    )
    if touches_decision and caller.role is not UserRole.ADMIN:
        raise ApiError(403, "forbidden", "Only admins can record or change claim decisions")

    claim.amount_approved = _approved_amount(claim, payload)
    claim.status = payload.status
    claim.reviewed_by = caller.sub
    claim.decided_at = datetime.now(UTC) if payload.status in DECISION_STATUSES else None
    db.commit()
    db.refresh(claim)
    return _present(claim, caller)
