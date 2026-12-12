"""Which rows a caller may see. Customers see only rows tied to their own insured persons."""

from sqlalchemy import Select, select

from app.models import Claim, InsuredPerson, Policy, UserRole
from app.schemas.auth import AccessTokenClaims


def is_customer(caller: AccessTokenClaims) -> bool:
    return caller.role is UserRole.CUSTOMER


def visible_policies(
    caller: AccessTokenClaims, *, join_insured_person: bool = False
) -> Select[tuple[Policy]]:
    stmt = select(Policy)
    if is_customer(caller) or join_insured_person:
        stmt = stmt.join(InsuredPerson, InsuredPerson.id == Policy.insured_person_id)
    if is_customer(caller):
        stmt = stmt.where(InsuredPerson.user_id == caller.sub)
    return stmt


def visible_claims(caller: AccessTokenClaims) -> Select[tuple[Claim]]:
    stmt = select(Claim)
    if is_customer(caller):
        stmt = (
            stmt.join(Policy, Policy.id == Claim.policy_id)
            .join(InsuredPerson, InsuredPerson.id == Policy.insured_person_id)
            .where(InsuredPerson.user_id == caller.sub)
        )
    return stmt
