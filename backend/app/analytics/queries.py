"""Claim cost breakdowns and monthly trends, aggregated in Postgres.

Claim amount means `claims.amount_claimed`, whatever the claim's status. Shares, month-over-month
changes and rolling averages are window functions in SQL, not Python arithmetic.
"""

from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import (
    ColumnElement,
    Date,
    DateTime,
    Integer,
    Numeric,
    Select,
    Text,
    and_,
    case,
    cast,
    column,
    func,
    literal,
    select,
    values,
)
from sqlalchemy.dialects.postgresql import INTERVAL
from sqlalchemy.orm import Session

from app.models import Claim, InsuredPerson, Policy
from app.schemas.analytics import CategoryBreakdown, ClaimBreakdown, MonthlyTrendPoint

MONEY = Numeric(18, 2)


@dataclass(frozen=True)
class Band:
    """A category covering lower <= value < upper; None means unbounded on that side."""

    label: str
    lower: Decimal | None
    upper: Decimal | None


def _bands(*edges: tuple[str, str | None, str | None]) -> tuple[Band, ...]:
    return tuple(
        Band(label, Decimal(lo) if lo else None, Decimal(hi) if hi else None)
        for label, lo, hi in edges
    )


# Ages are whole years, so "18-25" is 18 <= age < 26. The dataset covers 18-64; the outer bands
# exist so every possible age lands somewhere and the totals always reconcile.
AGE_BANDS = _bands(
    ("under 18", None, "18"),
    ("18-25", "18", "26"),
    ("26-35", "26", "36"),
    ("36-45", "36", "46"),
    ("46-55", "46", "56"),
    ("56-64", "56", "65"),
    ("65+", "65", None),
)
# WHO adult BMI categories.
BMI_CATEGORIES = _bands(
    ("underweight", None, "18.5"),
    ("normal", "18.5", "25"),
    ("overweight", "25", "30"),
    ("obese", "30", None),
)


def _band_expression(value: ColumnElement, bands: tuple[Band, ...]) -> ColumnElement[str]:
    whens = []
    for band in bands:
        conditions = []
        if band.lower is not None:
            conditions.append(value >= band.lower)
        if band.upper is not None:
            conditions.append(value < band.upper)
        whens.append((and_(*conditions), band.label))
    return case(*whens)


def _per_category(category: ColumnElement[str]):
    """CTEs: one row per claim with its category, then claim count and total per category."""
    facts = (
        select(category.label("category"), Claim.amount_claimed)
        .select_from(Claim)
        .join(Policy, Policy.id == Claim.policy_id)
        .join(InsuredPerson, InsuredPerson.id == Policy.insured_person_id)
        .cte("claim_facts")
    )
    return (
        select(
            facts.c.category,
            func.count().label("claim_count"),
            func.sum(facts.c.amount_claimed).label("total_claimed"),
        )
        .group_by(facts.c.category)
        .cte("per_category")
    )


def _breakdown_columns(claim_count: ColumnElement, total: ColumnElement) -> list[ColumnElement]:
    return [
        claim_count.label("claim_count"),
        cast(total, MONEY).label("total_claimed"),
        func.round(total / func.nullif(claim_count, 0), 2).label("average_claimed"),
        func.round(100 * total / func.nullif(func.sum(total).over(), 0), 2).label(
            "share_of_total_pct"
        ),
    ]


def _fixed_breakdown(category: ColumnElement[str], labels: list[str]) -> Select:
    """Every label in `labels`, in that order, with zeros for categories that have no claims."""
    per = _per_category(category)
    categories = values(
        column("category", Text), column("sort_order", Integer), name="categories"
    ).data([(label, position) for position, label in enumerate(labels)])
    claim_count = func.coalesce(per.c.claim_count, 0)
    total = func.coalesce(per.c.total_claimed, 0)
    return (
        select(categories.c.category, *_breakdown_columns(claim_count, total))
        .select_from(categories.outerjoin(per, per.c.category == categories.c.category))
        .order_by(categories.c.sort_order)
    )


def _rows_to_breakdown(
    db: Session, stmt: Select, dimension: str, bands: tuple[Band, ...] = ()
) -> ClaimBreakdown:
    bounds = {band.label: band for band in bands}
    categories = []
    for row in db.execute(stmt).mappings():
        band = bounds.get(row["category"])
        categories.append(
            CategoryBreakdown(
                **row,
                lower_bound=band.lower if band else None,
                upper_bound=band.upper if band else None,
            )
        )
    return ClaimBreakdown(dimension=dimension, categories=categories)


def claims_by_region(db: Session) -> ClaimBreakdown:
    per = _per_category(InsuredPerson.region)
    stmt = select(per.c.category, *_breakdown_columns(per.c.claim_count, per.c.total_claimed))
    return _rows_to_breakdown(db, stmt.order_by(per.c.category), "region")


def claims_by_age_band(db: Session) -> ClaimBreakdown:
    stmt = _fixed_breakdown(
        _band_expression(InsuredPerson.age, AGE_BANDS), [b.label for b in AGE_BANDS]
    )
    return _rows_to_breakdown(db, stmt, "age_band", AGE_BANDS)


def claims_by_bmi_category(db: Session) -> ClaimBreakdown:
    stmt = _fixed_breakdown(
        _band_expression(InsuredPerson.bmi, BMI_CATEGORIES), [b.label for b in BMI_CATEGORIES]
    )
    return _rows_to_breakdown(db, stmt, "bmi_category", BMI_CATEGORIES)


def claims_by_smoker_status(db: Session) -> ClaimBreakdown:
    label = case((InsuredPerson.smoker, "smoker"), else_="non-smoker")
    stmt = _fixed_breakdown(label, ["smoker", "non-smoker"])
    return _rows_to_breakdown(db, stmt, "smoker_status")


def monthly_trends(db: Session) -> list[MonthlyTrendPoint]:
    """One row per calendar month from the first to the last incident, gaps filled with zeros."""
    month_of_incident = cast(func.date_trunc("month", cast(Claim.incident_date, DateTime)), Date)
    facts = select(month_of_incident.label("month"), Claim.amount_claimed).cte("claim_months")
    bounds = select(
        func.min(facts.c.month).label("first_month"), func.max(facts.c.month).label("last_month")
    ).cte("bounds")
    months = select(
        cast(
            func.generate_series(
                cast(bounds.c.first_month, DateTime),
                cast(bounds.c.last_month, DateTime),
                cast(literal("1 month"), INTERVAL),
            ),
            Date,
        ).label("month")
    ).cte("months")
    per_month = (
        select(
            facts.c.month,
            func.count().label("claim_count"),
            func.sum(facts.c.amount_claimed).label("total_claimed"),
        )
        .group_by(facts.c.month)
        .cte("per_month")
    )
    filled = (
        select(
            months.c.month,
            func.coalesce(per_month.c.claim_count, 0).label("claim_count"),
            cast(func.coalesce(per_month.c.total_claimed, 0), MONEY).label("total_claimed"),
        )
        .select_from(months.outerjoin(per_month, per_month.c.month == months.c.month))
        .cte("filled")
    )

    previous = func.lag(filled.c.total_claimed).over(order_by=filled.c.month)
    window_size = func.count().over(order_by=filled.c.month, rows=(-2, 0))
    window_avg = func.avg(filled.c.total_claimed).over(order_by=filled.c.month, rows=(-2, 0))
    stmt = select(
        func.to_char(filled.c.month, "YYYY-MM").label("month"),
        filled.c.claim_count,
        filled.c.total_claimed,
        func.round(100 * (filled.c.total_claimed - previous) / func.nullif(previous, 0), 2).label(
            "mom_change_pct"
        ),
        case((window_size == 3, func.round(window_avg, 2)), else_=None).label(
            "rolling_3m_avg_claimed"
        ),
    ).order_by(filled.c.month)
    return [MonthlyTrendPoint(**row) for row in db.execute(stmt).mappings()]
