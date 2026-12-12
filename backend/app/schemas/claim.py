from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import ClaimStatus

Amount = Annotated[Decimal, Field(gt=0, max_digits=14, decimal_places=2)]


class ClaimCreate(BaseModel):
    """What the filer provides. Status, claim number and decision fields are set by the server."""

    model_config = ConfigDict(extra="forbid")

    policy_id: int
    type: Annotated[str, Field(min_length=1, max_length=50)]
    amount_claimed: Amount
    incident_date: date


class ClaimStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ClaimStatus
    amount_approved: Amount | None = Field(
        default=None,
        description=(
            "Admin only. Required for partially_approved; defaults to the claimed amount for "
            "approved; must be omitted for every other status."
        ),
    )


class ClaimRead(BaseModel):
    """What a customer sees about their own claim."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    claim_number: str
    policy_id: int
    type: str
    amount_claimed: Decimal
    amount_approved: Decimal | None
    status: ClaimStatus
    incident_date: date
    filed_at: datetime
    decided_at: datetime | None


class ClaimStaffRead(ClaimRead):
    """Analyst and admin view: adds internal fields that customers never receive."""

    reviewed_by: int | None
    is_synthetic: bool
