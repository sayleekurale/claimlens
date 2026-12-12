from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

# Money stays Decimal (serialized as a string), like every other amount in the API.
# Percentages, ratios and model statistics are plain numbers.


class CategoryBreakdown(BaseModel):
    category: str
    lower_bound: float | None = Field(
        default=None, description="Inclusive lower bound, for banded dimensions."
    )
    upper_bound: float | None = Field(
        default=None, description="Exclusive upper bound, for banded dimensions."
    )
    claim_count: int
    total_claimed: Decimal = Field(description="Sum of amount_claimed.")
    average_claimed: Decimal | None = Field(description="Null when the category has no claims.")
    share_of_total_pct: float | None = Field(
        description="This category's share of all claimed amounts, 0-100. Null if nothing "
        "has been claimed at all."
    )


class ClaimBreakdown(BaseModel):
    dimension: Literal["region", "age_band", "bmi_category", "smoker_status"]
    categories: list[CategoryBreakdown]


class MonthlyTrendPoint(BaseModel):
    month: str = Field(examples=["2026-03"], description="Calendar month of incident_date.")
    claim_count: int
    total_claimed: Decimal
    mom_change_pct: float | None = Field(
        description="Change in total_claimed from the previous month, in percent. Null for the "
        "first month and when the previous month's total was 0."
    )
    rolling_3m_avg_claimed: Decimal | None = Field(
        description="Mean total_claimed of this and the two previous months. Null until three "
        "months are available."
    )


class MonthlyTrends(BaseModel):
    months: list[MonthlyTrendPoint]


class RegressionCoefficient(BaseModel):
    term: str = Field(examples=["age", "smoker", "region[southeast]"])
    estimate: float = Field(description="Change in annual_charges per unit of the term.")
    std_error: float
    p_value: float


class ChargesRegression(BaseModel):
    target: Literal["annual_charges"] = "annual_charges"
    method: Literal["ols"] = "ols"
    sample_size: int
    r_squared: float
    adjusted_r_squared: float
    reference_region: str = Field(
        description="Region left out of the one-hot encoding; region coefficients are "
        "relative to it."
    )
    coefficients: list[RegressionCoefficient]


class SmokerChargeComparison(BaseModel):
    """Plain group means from the data. Not a model output."""

    smoker_count: int
    non_smoker_count: int
    smoker_mean_annual_charges: float
    non_smoker_mean_annual_charges: float
    smoker_to_non_smoker_mean_charges_ratio: float


class RegressionInsight(BaseModel):
    regression: ChargesRegression
    descriptive: SmokerChargeComparison
    computed_at: datetime
