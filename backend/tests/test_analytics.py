"""Analytics endpoints.

The local database may already hold the seed data and CI's starts empty, so every assertion
holds in both: tests use their own category values, before/after deltas, or recompute the
expected numbers from whatever rows exist.
"""

import random
from datetime import date
from decimal import Decimal

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.analytics.regression import InsufficientDataError, fit_charges_model
from app.models import Claim, ClaimStatus, InsuredPerson, Policy, User, UserRole

BASE = "/api/v1/analytics"
ENDPOINTS = [
    "/claims/by-region",
    "/claims/by-age-band",
    "/claims/by-bmi-category",
    "/claims/by-smoker-status",
    "/claims/monthly-trends",
    "/regression-insight",
]
REGIONS = ["northeast", "northwest", "southeast", "southwest"]


def add_person(
    db: Session,
    *,
    age: int = 40,
    bmi: str = "24.50",
    smoker: bool = False,
    region: str = "northeast",
    annual_charges: str = "8000.00",
) -> InsuredPerson:
    person = InsuredPerson(
        age=age,
        sex="female",
        bmi=Decimal(bmi),
        children=0,
        smoker=smoker,
        region=region,
        annual_charges=Decimal(annual_charges),
    )
    db.add(person)
    db.commit()
    return person


_policy_counter = iter(range(10**6))


def add_claims(
    db: Session,
    person: InsuredPerson,
    amounts: list[str],
    incident_date: date = date(2026, 6, 1),
) -> None:
    n = next(_policy_counter)
    policy = Policy(
        policy_number=f"POL-ANALYTICS-{n}",
        insured_person_id=person.id,
        type="health",
        premium=Decimal("100.00"),
        coverage_amount=Decimal("100000.00"),
        start_date=date(2000, 1, 1),
        end_date=date(2030, 1, 1),
        status="active",
    )
    db.add(policy)
    db.commit()
    for i, amount in enumerate(amounts):
        db.add(
            Claim(
                claim_number=f"CLM-ANALYTICS-{n}-{i}",
                policy_id=policy.id,
                type="medical",
                amount_claimed=Decimal(amount),
                status=ClaimStatus.SUBMITTED,
                incident_date=incident_date,
            )
        )
    db.commit()


def add_regression_population(db: Session, size: int = 40, seed: int = 1) -> None:
    """Rows with a known charges relationship, enough for a well-posed fit on an empty DB."""
    rng = random.Random(seed)  # noqa: S311 (test data)
    for i in range(size):
        age = rng.randint(18, 64)
        bmi = round(rng.uniform(18, 45), 2)
        smoker = i % 3 == 0  # not i % 4: that would make smoking collinear with region
        region = REGIONS[i % 4]
        charges = 250 * age + 300 * bmi + 20000 * smoker + 500 * REGIONS.index(region)
        charges += rng.uniform(-2000, 2000)
        add_person(
            db,
            age=age,
            bmi=f"{bmi:.2f}",
            smoker=smoker,
            region=region,
            annual_charges=f"{max(charges, 500):.2f}",
        )


def by_category(body: dict) -> dict[str, dict]:
    return {row["category"]: row for row in body["categories"]}


# --- access -----------------------------------------------------------------------------------


@pytest.mark.parametrize("path", ENDPOINTS)
def test_customers_get_403(client: TestClient, make_user, path: str) -> None:
    _, customer = make_user(UserRole.CUSTOMER)

    response = client.get(BASE + path, headers=customer)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden"


@pytest.mark.parametrize("path", ENDPOINTS)
def test_anonymous_requests_get_401(client: TestClient, path: str) -> None:
    response = client.get(BASE + path)

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("role", [UserRole.ANALYST, UserRole.ADMIN])
@pytest.mark.parametrize("path", ENDPOINTS)
def test_staff_can_read_every_endpoint(
    client: TestClient, db_session: Session, make_user, role: UserRole, path: str
) -> None:
    add_regression_population(db_session)
    _, headers = make_user(role)

    response = client.get(BASE + path, headers=headers)

    assert response.status_code == 200


def test_endpoints_do_not_write(client: TestClient, db_session: Session, make_user) -> None:
    add_regression_population(db_session)
    _, analyst = make_user(UserRole.ANALYST)
    tables = [User, InsuredPerson, Policy, Claim]

    def counts() -> list[int]:
        return [db_session.scalar(select(func.count()).select_from(t)) for t in tables]

    before = counts()
    for path in ENDPOINTS:
        assert client.get(BASE + path, headers=analyst).status_code == 200
    assert counts() == before


# --- breakdowns -------------------------------------------------------------------------------


def test_by_region_totals_and_share_computed_in_sql(
    client: TestClient, db_session: Session, make_user
) -> None:
    _, analyst = make_user(UserRole.ANALYST)
    add_claims(db_session, add_person(db_session, region="test-region-alpha"), ["100.00", "300.00"])

    body = client.get(f"{BASE}/claims/by-region", headers=analyst).json()

    assert body["dimension"] == "region"
    alpha = by_category(body)["test-region-alpha"]
    assert alpha["claim_count"] == 2
    assert alpha["total_claimed"] == "400.00"
    assert alpha["average_claimed"] == "200.00"
    grand_total = sum(Decimal(row["total_claimed"]) for row in body["categories"])
    assert alpha["share_of_total_pct"] == pytest.approx(float(400 * 100 / grand_total), abs=0.01)
    assert sum(row["share_of_total_pct"] for row in body["categories"]) == pytest.approx(
        100, abs=0.01 * len(body["categories"])
    )


def test_age_bands_are_fixed_and_boundaries_are_inclusive_lower(
    client: TestClient, db_session: Session, make_user
) -> None:
    _, analyst = make_user(UserRole.ANALYST)
    before = by_category(client.get(f"{BASE}/claims/by-age-band", headers=analyst).json())
    for age, amount in [(17, "1.00"), (25, "10.00"), (26, "20.00"), (64, "40.00"), (65, "80.00")]:
        add_claims(db_session, add_person(db_session, age=age), [amount])

    body = client.get(f"{BASE}/claims/by-age-band", headers=analyst).json()
    after = by_category(body)

    assert body["dimension"] == "age_band"
    assert list(after) == ["under 18", "18-25", "26-35", "36-45", "46-55", "56-64", "65+"]
    assert (after["18-25"]["lower_bound"], after["18-25"]["upper_bound"]) == (18, 26)
    assert (after["65+"]["lower_bound"], after["65+"]["upper_bound"]) == (65, None)
    added = {
        "under 18": "1.00", "18-25": "10.00", "26-35": "20.00", "56-64": "40.00", "65+": "80.00"
    }  # fmt: skip
    for band, row in after.items():
        delta = Decimal(row["total_claimed"]) - Decimal(before[band]["total_claimed"])
        assert delta == Decimal(added.get(band, "0")), band
        assert row["claim_count"] - before[band]["claim_count"] == (1 if band in added else 0)


def test_bmi_categories_use_who_thresholds(
    client: TestClient, db_session: Session, make_user
) -> None:
    _, analyst = make_user(UserRole.ANALYST)
    before = by_category(client.get(f"{BASE}/claims/by-bmi-category", headers=analyst).json())
    cases = [("18.49", "1.00"), ("18.50", "2.00"), ("24.99", "4.00"), ("25.00", "8.00"),
             ("29.99", "16.00"), ("30.00", "32.00")]  # fmt: skip
    for bmi, amount in cases:
        add_claims(db_session, add_person(db_session, bmi=bmi), [amount])

    body = client.get(f"{BASE}/claims/by-bmi-category", headers=analyst).json()
    after = by_category(body)

    assert list(after) == ["underweight", "normal", "overweight", "obese"]
    expected = {"underweight": "1.00", "normal": "6.00", "overweight": "24.00", "obese": "32.00"}
    for category, amount in expected.items():
        delta = Decimal(after[category]["total_claimed"]) - Decimal(
            before[category]["total_claimed"]
        )
        assert delta == Decimal(amount), category
    assert (after["normal"]["lower_bound"], after["normal"]["upper_bound"]) == (18.5, 25)


def test_smoker_breakdown(client: TestClient, db_session: Session, make_user) -> None:
    _, analyst = make_user(UserRole.ANALYST)
    before = by_category(client.get(f"{BASE}/claims/by-smoker-status", headers=analyst).json())
    add_claims(db_session, add_person(db_session, smoker=True), ["700.00", "300.00"])

    after = by_category(client.get(f"{BASE}/claims/by-smoker-status", headers=analyst).json())

    assert list(after) == ["smoker", "non-smoker"]
    assert after["smoker"]["claim_count"] - before["smoker"]["claim_count"] == 2
    smoker_delta = Decimal(after["smoker"]["total_claimed"]) - Decimal(
        before["smoker"]["total_claimed"]
    )
    assert smoker_delta == Decimal("1000.00")
    for field in ("claim_count", "total_claimed", "average_claimed"):
        assert after["non-smoker"][field] == before["non-smoker"][field], field


# --- monthly trends ---------------------------------------------------------------------------


def test_monthly_trends_fill_gaps_and_compute_lag_and_rolling_average(
    client: TestClient, db_session: Session, make_user
) -> None:
    _, analyst = make_user(UserRole.ANALYST)
    person = add_person(db_session)
    add_claims(db_session, person, ["100.00", "200.00"], incident_date=date(2001, 1, 15))
    add_claims(db_session, person, ["600.00"], incident_date=date(2001, 2, 3))
    add_claims(db_session, person, ["300.00"], incident_date=date(2001, 4, 30))

    months = client.get(f"{BASE}/claims/monthly-trends", headers=analyst).json()["months"]

    labels = [m["month"] for m in months]
    assert labels == sorted(labels)
    first_four = {m["month"]: m for m in months[:4]}
    assert list(first_four) == ["2001-01", "2001-02", "2001-03", "2001-04"]
    jan, feb, mar, apr = first_four.values()
    assert (jan["claim_count"], jan["total_claimed"]) == (2, "300.00")
    assert jan["mom_change_pct"] is None and jan["rolling_3m_avg_claimed"] is None
    assert feb["mom_change_pct"] == 100.0 and feb["rolling_3m_avg_claimed"] is None
    assert (mar["claim_count"], mar["total_claimed"]) == (0, "0.00")  # gap filled
    assert mar["mom_change_pct"] == -100.0
    assert mar["rolling_3m_avg_claimed"] == "300.00"  # (300 + 600 + 0) / 3
    assert apr["mom_change_pct"] is None  # previous month was 0
    assert apr["rolling_3m_avg_claimed"] == "300.00"  # (600 + 0 + 300) / 3


def test_months_are_consecutive(client: TestClient, db_session: Session, make_user) -> None:
    _, analyst = make_user(UserRole.ANALYST)
    person = add_person(db_session)
    add_claims(db_session, person, ["1.00"], incident_date=date(2026, 1, 1))

    months = client.get(f"{BASE}/claims/monthly-trends", headers=analyst).json()["months"]

    periods = pd.PeriodIndex([m["month"] for m in months], freq="M")
    assert list(periods) == list(pd.period_range(periods[0], periods[-1], freq="M"))


# --- regression -------------------------------------------------------------------------------


def _independent_fit(db: Session) -> tuple[dict[str, float], float, int, float]:
    """Plain numpy least squares on the same rows, to check the endpoint is really computing."""
    rows = db.execute(
        select(
            InsuredPerson.age,
            InsuredPerson.bmi,
            InsuredPerson.smoker,
            InsuredPerson.region,
            InsuredPerson.annual_charges,
        )
    ).all()
    df = pd.DataFrame(rows, columns=["age", "bmi", "smoker", "region", "charges"])
    df = df.astype({"age": float, "bmi": float, "smoker": float, "charges": float})
    regions = sorted(df["region"].unique())
    columns = {"intercept": np.ones(len(df)), "age": df["age"], "bmi": df["bmi"],
               "smoker": df["smoker"]}  # fmt: skip
    for region in regions[1:]:
        columns[f"region[{region}]"] = (df["region"] == region).astype(float)
    x = np.column_stack(list(columns.values()))
    y = df["charges"].to_numpy()
    beta, *_ = np.linalg.lstsq(x, y, rcond=None)
    residuals = y - x @ beta
    r_squared = 1 - (residuals @ residuals) / ((y - y.mean()) @ (y - y.mean()))
    ratio = df.loc[df.smoker == 1, "charges"].mean() / df.loc[df.smoker == 0, "charges"].mean()
    return dict(zip(columns, beta, strict=True)), float(r_squared), len(df), float(ratio)


def test_regression_matches_an_independent_fit_of_the_current_data(
    client: TestClient, db_session: Session, make_user
) -> None:
    add_regression_population(db_session)
    _, analyst = make_user(UserRole.ANALYST)
    expected_coefficients, expected_r2, expected_n, expected_ratio = _independent_fit(db_session)

    body = client.get(f"{BASE}/regression-insight", headers=analyst).json()

    regression = body["regression"]
    assert regression["target"] == "annual_charges"
    assert regression["sample_size"] == expected_n
    assert regression["r_squared"] == pytest.approx(expected_r2, rel=1e-9)
    assert 0 <= regression["adjusted_r_squared"] <= regression["r_squared"] <= 1
    assert (
        regression["reference_region"]
        == sorted(db_session.scalars(select(InsuredPerson.region).distinct()))[0]
    )
    got = {c["term"]: c for c in regression["coefficients"]}
    assert set(got) == set(expected_coefficients)
    for term, value in expected_coefficients.items():
        assert got[term]["estimate"] == pytest.approx(value, rel=1e-6, abs=1e-6), term
        assert got[term]["std_error"] > 0
        assert 0 <= got[term]["p_value"] <= 1

    descriptive = body["descriptive"]
    assert descriptive["smoker_to_non_smoker_mean_charges_ratio"] == pytest.approx(
        expected_ratio, rel=1e-9
    )
    assert descriptive["smoker_count"] + descriptive["non_smoker_count"] == expected_n
    assert "computed_at" in body


def test_regression_is_recomputed_when_the_data_changes(
    client: TestClient, db_session: Session, make_user
) -> None:
    add_regression_population(db_session)
    _, analyst = make_user(UserRole.ANALYST)
    first = client.get(f"{BASE}/regression-insight", headers=analyst).json()

    add_regression_population(db_session, size=8, seed=99)
    for _ in range(3):
        add_person(db_session, age=20, bmi="20.00", smoker=True, annual_charges="99999.00")
    second = client.get(f"{BASE}/regression-insight", headers=analyst).json()

    assert second["regression"]["sample_size"] == first["regression"]["sample_size"] + 11
    assert second["regression"]["r_squared"] != first["regression"]["r_squared"]
    assert (
        second["descriptive"]["smoker_mean_annual_charges"]
        != first["descriptive"]["smoker_mean_annual_charges"]
    )


def test_regression_returns_409_when_the_data_cannot_support_a_fit(
    client: TestClient, make_user, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, analyst = make_user(UserRole.ANALYST)
    empty = pd.DataFrame(columns=["age", "bmi", "smoker", "region", "annual_charges"])
    monkeypatch.setattr("app.api.v1.analytics.load_insured_persons", lambda db: empty)

    response = client.get(f"{BASE}/regression-insight", headers=analyst)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "insufficient_data"


def test_fit_refuses_too_little_data() -> None:
    tiny = pd.DataFrame(
        {
            "age": [30, 40, 50],
            "bmi": [25.0, 30.0, 22.0],
            "smoker": [True, False, False],
            "region": ["northeast", "northwest", "southeast"],
            "annual_charges": [20000.0, 8000.0, 9000.0],
        }
    )

    with pytest.raises(InsufficientDataError):
        fit_charges_model(tiny)


def test_fit_refuses_data_without_both_smokers_and_non_smokers() -> None:
    rng = random.Random(3)  # noqa: S311 (test data)
    frame = pd.DataFrame(
        {
            "age": [rng.randint(18, 64) for _ in range(30)],
            "bmi": [rng.uniform(18, 40) for _ in range(30)],
            "smoker": [False] * 30,
            "region": [REGIONS[i % 4] for i in range(30)],
            "annual_charges": [rng.uniform(2000, 20000) for _ in range(30)],
        }
    )

    with pytest.raises(InsufficientDataError):
        fit_charges_model(frame)
