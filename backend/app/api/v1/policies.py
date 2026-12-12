import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.pagination import Pagination, paginate
from app.api.roles import AdminOnly, CustomerOrAdmin, RecordRole, Staff
from app.api.scoping import is_customer, visible_policies
from app.core.errors import ApiError
from app.db.session import get_db
from app.models import InsuredPerson, Policy
from app.schemas.common import Page, error_responses
from app.schemas.policy import PolicyCreate, PolicyRead, PolicyUpdate

router = APIRouter(prefix="/policies", tags=["policies"])

DbSession = Annotated[Session, Depends(get_db)]


def _new_policy_number() -> str:
    return f"POL-{secrets.token_hex(6).upper()}"


def _not_found() -> ApiError:
    return ApiError(404, "not_found", "Policy not found")


@router.get("", response_model=Page[PolicyRead], responses=error_responses(401, 403))
def list_policies(
    caller: RecordRole,
    db: DbSession,
    page: Pagination,
    policy_status: Annotated[str | None, Query(alias="status", max_length=50)] = None,
    region: Annotated[str | None, Query(max_length=50)] = None,
) -> Page[PolicyRead]:
    """List visible policies. Customers only get policies for their own insured persons."""
    stmt = visible_policies(caller, join_insured_person=region is not None)
    if policy_status is not None:
        stmt = stmt.where(Policy.status == policy_status)
    if region is not None:
        stmt = stmt.where(InsuredPerson.region == region)
    rows, meta = paginate(db, stmt.order_by(Policy.id), page)
    return Page[PolicyRead](data=[PolicyRead.model_validate(row) for row in rows], pagination=meta)


@router.get("/{policy_id}", response_model=PolicyRead, responses=error_responses(401, 403, 404))
def get_policy(policy_id: int, caller: RecordRole, db: DbSession) -> Policy:
    policy = db.scalars(visible_policies(caller).where(Policy.id == policy_id)).one_or_none()
    if policy is None:
        raise _not_found()
    return policy


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=PolicyRead,
    responses=error_responses(401, 403, 422),
)
def create_policy(payload: PolicyCreate, caller: CustomerOrAdmin, db: DbSession) -> Policy:
    """Admins create policies for any insured person; customers only for their own."""
    customer = is_customer(caller)
    if customer and payload.status is not None:
        raise ApiError(403, "forbidden", "Customers cannot set a policy status")

    person = db.get(InsuredPerson, payload.insured_person_id)
    if person is None or (customer and person.user_id != caller.sub):
        raise ApiError(
            422,
            "invalid_reference",
            "Insured person not found",
            details=[{"field": "body.insured_person_id", "message": "Insured person not found"}],
        )

    policy = Policy(
        policy_number=_new_policy_number(),
        **payload.model_dump(exclude={"status"}),
        status=payload.status or ("pending" if customer else "active"),
    )
    db.add(policy)
    db.commit()
    return policy


@router.patch(
    "/{policy_id}", response_model=PolicyRead, responses=error_responses(401, 403, 404, 422)
)
def update_policy(policy_id: int, payload: PolicyUpdate, caller: Staff, db: DbSession) -> Policy:
    policy = db.get(Policy, policy_id)
    if policy is None:
        raise _not_found()
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(policy, field, value)
    if policy.end_date <= policy.start_date:
        db.rollback()
        raise ApiError(
            422,
            "validation_error",
            "end_date must be after start_date",
            details=[{"field": "body.end_date", "message": "must be after start_date"}],
        )
    db.commit()
    return policy


@router.delete(
    "/{policy_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=error_responses(401, 403, 404, 409),
)
def delete_policy(policy_id: int, caller: AdminOnly, db: DbSession) -> Response:
    """Hard delete. Blocked with 409 while any claim references the policy (FK RESTRICT)."""
    policy = db.get(Policy, policy_id)
    if policy is None:
        raise _not_found()
    db.delete(policy)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
