from collections import Counter
from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.security import verify_password
from app.models import Claim, ClaimStatus, InsuredPerson, Policy, User, UserRole
from scripts.seed_data import (
    CLAIMS_FRACTION,
    DECIDED_STATUSES,
    DEMO_ACCOUNT_EMAIL,
    STAFF_ACCOUNTS,
    SeedConfigError,
    claim_number,
    coverage_for,
    is_local_database,
    load_dataset,
    plan_row,
    policy_number,
    premium_for,
    resolve_demo_password,
    resolve_passwords,
    seed,
    split_amount,
)

AS_OF = date(2026, 12, 12)


@pytest.fixture(scope="module")
def dataset():
    return load_dataset()


@pytest.fixture(scope="module")
def plans(dataset):
    return [plan_row(index, row, as_of=AS_OF) for index, row in enumerate(dataset, start=1)]


# --- dataset --------------------------------------------------------------------------


def test_dataset_has_the_1337_unique_rows(dataset) -> None:
    assert len(dataset) == 1337
    assert len({tuple(vars(row).values()) for row in dataset}) == 1337


def test_dataset_rows_are_parsed_to_column_types(dataset) -> None:
    first = dataset[0]
    assert (first.age, first.sex, first.children, first.smoker, first.region) == (
        19,
        "female",
        0,
        True,
        "southwest",
    )
    # Stored at the columns' scale: bmi numeric(5,2), annual_charges numeric(12,2).
    assert first.bmi == Decimal("27.90")
    assert first.annual_charges == Decimal("16884.92")


# --- formulas -------------------------------------------------------------------------


def test_premium_is_a_tenth_of_annual_charges_rounded_to_whole_units() -> None:
    assert premium_for(Decimal("16884.92")) == Decimal("1688.00")
    assert premium_for(Decimal("1725.55")) == Decimal("173.00")  # 172.555 rounds half up


def test_coverage_is_fifty_premiums() -> None:
    assert coverage_for(Decimal("1688.00")) == Decimal("84400.00")


@pytest.mark.parametrize("total", [Decimal("897.50"), Decimal("12345.67"), Decimal("51016.34")])
@pytest.mark.parametrize("parts", [1, 2, 3, 4])
def test_split_amount_sums_exactly_and_every_part_is_positive(total, parts) -> None:
    import random

    amounts = split_amount(total, parts, random.Random(7))  # noqa: S311

    assert len(amounts) == parts
    assert sum(amounts) == total
    assert all(amount > 0 and amount == amount.quantize(Decimal("0.01")) for amount in amounts)


def test_keys_are_deterministic_from_the_row_index() -> None:
    assert policy_number(7) == "POL-SEED-0007"
    assert claim_number(7, 2) == "CLM-SEED-0007-2"


# --- generated plans ------------------------------------------------------------------


def test_plans_are_deterministic(dataset, plans) -> None:
    assert plan_row(42, dataset[41], as_of=AS_OF) == plans[41]


def test_policies_follow_the_formula_and_status_rules(dataset, plans) -> None:
    for row, plan in zip(dataset, plans, strict=True):
        policy = plan.policy
        assert policy.premium == premium_for(row.annual_charges)
        assert policy.coverage_amount == policy.premium * 50
        assert policy.status in {"active", "lapsed", "cancelled"}
        assert policy.start_date <= AS_OF - timedelta(days=365)
        assert policy.end_date > policy.start_date
        if policy.status == "active":
            assert policy.end_date > AS_OF
        else:
            assert policy.end_date < AS_OF


def test_claims_respect_policy_period_amount_split_and_review_rules(dataset, plans) -> None:
    for row, plan in zip(dataset, plans, strict=True):
        policy, claims = plan.policy, plan.claims
        assert 1 <= len(claims) <= 4
        expected_total = (row.annual_charges * CLAIMS_FRACTION).quantize(Decimal("0.01"))
        assert sum(claim.amount_claimed for claim in claims) == expected_total
        for claim in claims:
            assert claim.amount_claimed <= policy.coverage_amount
            assert max(policy.start_date, AS_OF - timedelta(days=365)) <= claim.incident_date
            assert claim.incident_date <= min(policy.end_date, AS_OF)
            assert claim.incident_date < claim.filed_at.date() < AS_OF
            if claim.status in DECIDED_STATUSES:
                assert claim.reviewer_index is not None
                assert claim.filed_at < claim.decided_at
                assert claim.decided_at.date() < AS_OF
            else:
                assert claim.status is ClaimStatus.SUBMITTED
                assert claim.reviewer_index is None
                assert claim.decided_at is None
            if claim.status is ClaimStatus.APPROVED:
                assert claim.amount_approved == claim.amount_claimed
            elif claim.status is ClaimStatus.PARTIALLY_APPROVED:
                assert 0 < claim.amount_approved < claim.amount_claimed
            else:
                assert claim.amount_approved is None


def test_distributions_are_close_to_the_documented_weights(plans) -> None:
    policy_statuses = Counter(plan.policy.status for plan in plans)
    claim_statuses = Counter(claim.status for plan in plans for claim in plan.claims)
    total_claims = sum(claim_statuses.values())

    assert 0.86 <= policy_statuses["active"] / len(plans) <= 0.94
    assert 0.65 <= claim_statuses[ClaimStatus.APPROVED] / total_claims <= 0.78
    assert 0.09 <= claim_statuses[ClaimStatus.SUBMITTED] / total_claims <= 0.18
    assert 0.05 <= claim_statuses[ClaimStatus.REJECTED] / total_claims <= 0.11
    assert ClaimStatus.UNDER_REVIEW not in claim_statuses


# --- safety guards --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("url", "local"),
    [
        ("postgresql+psycopg://u:p@localhost:5433/claimlens", True),
        ("postgresql+psycopg://u:p@127.0.0.1/claimlens", True),
        ("postgresql+psycopg://u:p@db:5432/claimlens", True),
        ("postgresql+psycopg://u:p@ep-x.us-east-2.aws.neon.tech/neondb?sslmode=require", False),
    ],
)
def test_local_database_detection(url, local) -> None:
    assert is_local_database(url) is local


def test_remote_databases_require_explicit_passwords(monkeypatch) -> None:
    monkeypatch.delenv("SEED_CUSTOMER_PASSWORD", raising=False)
    monkeypatch.delenv("SEED_STAFF_PASSWORD", raising=False)

    with pytest.raises(SeedConfigError):
        resolve_passwords(local=False)


def test_local_databases_use_the_documented_defaults(monkeypatch) -> None:
    monkeypatch.delenv("SEED_CUSTOMER_PASSWORD", raising=False)
    monkeypatch.delenv("SEED_STAFF_PASSWORD", raising=False)

    customer, staff = resolve_passwords(local=True)

    assert customer != staff
    assert len(customer) >= 12 and len(staff) >= 12


# --- against the database -------------------------------------------------------------
# Rows are seeded at index 900001+, so these tests never collide with a database that already
# holds the real seed (rows 1-1337). Everything is rolled back after each test.

TEST_START = 900_001
PASSWORDS = {"customer_password": "customer-pass-123", "staff_password": "staff-pass-12345"}


def _counts(db: Session, numbers: list[str]) -> dict[str, int]:
    policies = select(Policy.id).where(Policy.policy_number.in_(numbers))
    return {
        "users": db.scalar(
            select(func.count())
            .select_from(User)
            .join(InsuredPerson, InsuredPerson.user_id == User.id)
            .join(Policy, Policy.insured_person_id == InsuredPerson.id)
            .where(Policy.policy_number.in_(numbers))
        ),
        "insured_persons": db.scalar(
            select(func.count())
            .select_from(InsuredPerson)
            .join(Policy, Policy.insured_person_id == InsuredPerson.id)
            .where(Policy.policy_number.in_(numbers))
        ),
        "policies": db.scalar(select(func.count()).select_from(policies.subquery())),
        "claims": db.scalar(select(func.count()).where(Claim.policy_id.in_(policies))),
        "staff": db.scalar(
            select(func.count()).where(User.email.in_([email for email, _ in STAFF_ACCOUNTS]))
        ),
    }


def test_seeding_twice_creates_nothing_the_second_time(db_session: Session, dataset) -> None:
    rows = dataset[:25]
    numbers = [policy_number(TEST_START + i) for i in range(25)]

    first = seed(db_session, rows, as_of=AS_OF, start_index=TEST_START, **PASSWORDS)
    after_first = _counts(db_session, numbers)
    second = seed(db_session, rows, as_of=AS_OF, start_index=TEST_START, **PASSWORDS)
    after_second = _counts(db_session, numbers)

    assert first.rows_inserted == 25
    assert after_first["users"] == after_first["insured_persons"] == after_first["policies"] == 25
    assert 25 <= after_first["claims"] <= 100
    assert after_first["staff"] == len(STAFF_ACCOUNTS)
    assert second.rows_inserted == 0
    assert second.rows_skipped == 25
    assert after_second == after_first


def test_seeded_claims_are_synthetic_and_reviewed_only_when_decided(
    db_session: Session, dataset
) -> None:
    seed(db_session, dataset[:25], as_of=AS_OF, start_index=TEST_START, **PASSWORDS)
    numbers = [policy_number(TEST_START + i) for i in range(25)]
    # Only admins may record decisions (Day 3 role rules), so only seeded admins review.
    admin_ids = set(
        db_session.scalars(
            select(User.id).where(
                User.email.in_([email for email, _ in STAFF_ACCOUNTS]),
                User.role == UserRole.ADMIN,
            )
        )
    )

    claims = db_session.scalars(
        select(Claim).join(Policy).where(Policy.policy_number.in_(numbers))
    ).all()

    assert claims
    assert all(claim.is_synthetic for claim in claims)
    for claim in claims:
        if claim.status is ClaimStatus.SUBMITTED:
            assert claim.reviewed_by is None
        else:
            assert claim.reviewed_by in admin_ids


def test_seeded_rows_link_user_person_and_policy(db_session: Session, dataset) -> None:
    seed(db_session, dataset[:1], as_of=AS_OF, start_index=TEST_START, **PASSWORDS)

    policy = db_session.scalars(
        select(Policy).where(Policy.policy_number == policy_number(TEST_START))
    ).one()
    person = db_session.get(InsuredPerson, policy.insured_person_id)
    user = db_session.get(User, person.user_id)

    assert user.role is UserRole.CUSTOMER
    assert user.email == user.email.lower() and user.email.endswith("@example.com")
    assert verify_password(user.password_hash, "customer-pass-123")
    row = dataset[0]
    assert (person.age, person.sex, person.bmi, person.children, person.smoker) == (
        row.age,
        row.sex,
        row.bmi,
        row.children,
        row.smoker,
    )
    assert (person.region, person.annual_charges) == (row.region, row.annual_charges)


# --- demo viewer account ------------------------------------------------------------------------

DEMO_PASSWORD = "demo-password-1234"


def test_demo_password_comes_only_from_the_environment(monkeypatch) -> None:
    monkeypatch.delenv("SEED_DEMO_PASSWORD", raising=False)
    assert resolve_demo_password() is None

    monkeypatch.setenv("SEED_DEMO_PASSWORD", "short")
    with pytest.raises(SeedConfigError, match="at least"):
        resolve_demo_password()

    monkeypatch.setenv("SEED_DEMO_PASSWORD", DEMO_PASSWORD)
    assert resolve_demo_password() == DEMO_PASSWORD


@pytest.fixture
def no_demo_account(db_session: Session) -> None:
    """A local database may already hold the demo account; remove it inside the test."""
    db_session.execute(delete(User).where(User.email == DEMO_ACCOUNT_EMAIL))
    db_session.flush()


def _demo(db: Session) -> User | None:
    db.expire_all()
    return db.scalars(select(User).where(User.email == DEMO_ACCOUNT_EMAIL)).one_or_none()


def test_seeding_creates_the_demo_viewer_once(db_session: Session, no_demo_account) -> None:
    first = seed(db_session, [], as_of=AS_OF, demo_password=DEMO_PASSWORD, **PASSWORDS)
    created = _demo(db_session)

    assert first.demo_account == f"created {DEMO_ACCOUNT_EMAIL}"
    assert created is not None
    assert created.role is UserRole.VIEWER
    assert verify_password(created.password_hash, DEMO_PASSWORD)
    before = (created.id, created.password_hash, created.created_at)

    # A second run, even with another password, neither duplicates nor changes the account.
    second = seed(db_session, [], as_of=AS_OF, demo_password="another-password-99", **PASSWORDS)
    after = _demo(db_session)

    assert second.demo_account == f"{DEMO_ACCOUNT_EMAIL} already exists, unchanged"
    assert (after.id, after.password_hash, after.created_at) == before
    count = db_session.scalar(
        select(func.count()).select_from(User).where(User.email == DEMO_ACCOUNT_EMAIL)
    )
    assert count == 1


def test_no_demo_password_means_no_demo_account(db_session: Session, no_demo_account) -> None:
    report = seed(db_session, [], as_of=AS_OF, **PASSWORDS)

    assert report.demo_account == "skipped: SEED_DEMO_PASSWORD not set"
    assert _demo(db_session) is None


def test_demo_email_held_by_another_role_is_an_error(db_session: Session, no_demo_account) -> None:
    db_session.add(User(email=DEMO_ACCOUNT_EMAIL, password_hash="x", role=UserRole.CUSTOMER))
    db_session.flush()

    with pytest.raises(SeedConfigError, match="expected viewer"):
        seed(db_session, [], as_of=AS_OF, demo_password=DEMO_PASSWORD, **PASSWORDS)
