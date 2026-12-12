from datetime import date
from decimal import Decimal
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

Label = Annotated[str, Field(min_length=1, max_length=50)]
Premium = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
Coverage = Annotated[Decimal, Field(gt=0, max_digits=14, decimal_places=2)]


class PolicyCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    insured_person_id: int
    type: Label
    premium: Premium
    coverage_amount: Coverage
    start_date: date
    end_date: date
    status: Label | None = Field(
        default=None,
        description="Staff only. Defaults to 'active' for staff and 'pending' for customers.",
    )

    @model_validator(mode="after")
    def end_after_start(self) -> Self:
        if self.end_date <= self.start_date:
            raise ValueError("end_date must be after start_date")
        return self


class PolicyUpdate(BaseModel):
    """Partial update: only the fields sent are changed. The insured person cannot change."""

    model_config = ConfigDict(extra="forbid")

    type: Label | None = None
    premium: Premium | None = None
    coverage_amount: Coverage | None = None
    start_date: date | None = None
    end_date: date | None = None
    status: Label | None = None

    @model_validator(mode="after")
    def no_explicit_nulls(self) -> Self:
        nulls = sorted(name for name in self.model_fields_set if getattr(self, name) is None)
        if nulls:
            raise ValueError(f"fields cannot be null: {', '.join(nulls)}")
        return self


class PolicyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    policy_number: str
    insured_person_id: int
    type: str
    premium: Decimal
    coverage_amount: Decimal
    start_date: date
    end_date: date
    status: str
