"""Aggregate analytics across all customers: analysts and admins only."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.analytics import queries
from app.analytics.regression import (
    InsufficientDataError,
    fit_charges_model,
    load_insured_persons,
)
from app.api.deps import require_role
from app.core.errors import ApiError
from app.db.session import get_db
from app.models import UserRole
from app.schemas.analytics import ClaimBreakdown, MonthlyTrends, RegressionInsight
from app.schemas.common import ErrorResponse, error_responses

# Gate the whole router, so a new analytics route cannot forget the role check.
router = APIRouter(
    prefix="/analytics",
    tags=["analytics"],
    dependencies=[Depends(require_role(UserRole.ANALYST, UserRole.ADMIN))],
    responses=error_responses(401, 403),
)

DbSession = Annotated[Session, Depends(get_db)]


@router.get("/claims/by-region", response_model=ClaimBreakdown)
def claims_by_region(db: DbSession) -> ClaimBreakdown:
    """Claim count, total and average claimed per region, with each region's share of the total."""
    return queries.claims_by_region(db)


@router.get("/claims/by-age-band", response_model=ClaimBreakdown)
def claims_by_age_band(db: DbSession) -> ClaimBreakdown:
    """The same breakdown by age band: under 18, 18-25, 26-35, 36-45, 46-55, 56-64, 65+."""
    return queries.claims_by_age_band(db)


@router.get("/claims/by-bmi-category", response_model=ClaimBreakdown)
def claims_by_bmi_category(db: DbSession) -> ClaimBreakdown:
    """The same breakdown by WHO BMI category: <18.5, 18.5-<25, 25-<30, 30+."""
    return queries.claims_by_bmi_category(db)


@router.get("/claims/by-smoker-status", response_model=ClaimBreakdown)
def claims_by_smoker_status(db: DbSession) -> ClaimBreakdown:
    """The same breakdown for smokers and non-smokers."""
    return queries.claims_by_smoker_status(db)


@router.get("/claims/monthly-trends", response_model=MonthlyTrends)
def claims_monthly_trends(db: DbSession) -> MonthlyTrends:
    """Claims per incident month, oldest first, with month-over-month change and a 3-month
    rolling average. Months without claims are included with zeros."""
    return MonthlyTrends(months=queries.monthly_trends(db))


@router.get(
    "/regression-insight",
    response_model=RegressionInsight,
    responses={
        409: {"model": ErrorResponse, "description": "Not enough data to fit the model"},
    },
)
def regression_insight(db: DbSession) -> RegressionInsight:
    """Refits annual_charges ~ age + bmi + smoker + region on every request.

    `regression` is the model; `descriptive` is a plain comparison of mean charges for smokers
    and non-smokers, computed directly from the data and independent of the model.
    """
    try:
        regression, descriptive = fit_charges_model(load_insured_persons(db))
    except InsufficientDataError as exc:
        raise ApiError(409, "insufficient_data", str(exc)) from None
    return RegressionInsight(
        regression=regression, descriptive=descriptive, computed_at=datetime.now(UTC)
    )
