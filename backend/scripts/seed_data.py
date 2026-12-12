"""Load the Medical Cost Personal Datasets rows and generate synthetic claims against them.

Usage, from backend/:

    uv run python -m scripts.seed_data [--as-of YYYY-MM-DD] [--allow-remote]

Every dataset row becomes a customer user, an insured person and one policy with 1-4 claims.
With SEED_DEMO_PASSWORD set, it also creates the read-only demo account (role viewer).
The script writes to whatever DATABASE_URL is configured, in one transaction, and is safe to
re-run: a row whose policy number already exists is skipped. The formulas and distributions
are documented in docs/decisions.md ("Seed data").
"""

import argparse
import csv
import os
import random
import sys
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from sqlalchemy import func, insert, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import Claim, ClaimStatus, InsuredPerson, Policy, User, UserRole
from app.schemas.auth import MIN_PASSWORD_LENGTH

BACKEND_DIR = Path(__file__).resolve().parents[1]
CSV_PATH = BACKEND_DIR / "data" / "insurance.csv"
CSV_COLUMNS = ["age", "sex", "bmi", "children", "smoker", "region", "charges"]

# --- Documented generation rules (docs/decisions.md, "Seed data") ----------------------------

POLICY_TYPE = "health"
PREMIUM_DIVISOR = Decimal(10)  # premium = annual_charges / 10, rounded to whole units
COVERAGE_MULTIPLE = 50  # coverage_amount = 50 x premium (about 5x annual charges)
CLAIMS_FRACTION = Decimal("0.80")  # a policy's claims sum to 80% of its annual_charges

POLICY_STATUS_WEIGHTS = {"active": 90, "lapsed": 7, "cancelled": 3}
CLAIM_COUNT_WEIGHTS = {1: 35, 2: 30, 3: 20, 4: 15}
CLAIM_STATUS_WEIGHTS = {
    ClaimStatus.APPROVED: 70,
    ClaimStatus.PARTIALLY_APPROVED: 7,
    ClaimStatus.SUBMITTED: 15,  # "pending": filed, nobody has picked it up yet
    ClaimStatus.REJECTED: 8,
}
CLAIM_TYPE_WEIGHTS = {
    "outpatient": 40,
    "pharmacy": 25,
    "diagnostic": 15,
    "inpatient": 10,
    "emergency": 10,
}
DECIDED_STATUSES = frozenset(
    {ClaimStatus.APPROVED, ClaimStatus.PARTIALLY_APPROVED, ClaimStatus.REJECTED}
)
PARTIAL_APPROVAL_RANGE = (0.40, 0.90)  # share of the claimed amount approved

CLAIM_WINDOW_DAYS = 365  # claims fall in the trailing 12 months
PENDING_WINDOW_DAYS = 44  # pending claims are recent: incident in the last 44 days
MAX_FILING_DELAY_DAYS = 14
DECISION_DELAY_DAYS = (3, 30)

# Fixed staff accounts. Only admins may record a claim decision (docs/decisions.md, role
# rules), so decided claims are attributed to the seeded admins; analysts get logins only.
STAFF_ACCOUNTS: tuple[tuple[str, UserRole], ...] = (
    ("seed.admin1@example.com", UserRole.ADMIN),
    ("seed.admin2@example.com", UserRole.ADMIN),
    ("seed.analyst1@example.com", UserRole.ANALYST),
    ("seed.analyst2@example.com", UserRole.ANALYST),
)
REVIEWER_INDEXES = tuple(i for i, (_, role) in enumerate(STAFF_ACCOUNTS) if role is UserRole.ADMIN)

# The public demo login (role viewer: analytics and the assistant, no changes). Its password
# always comes from SEED_DEMO_PASSWORD; without it the account is not created.
DEMO_ACCOUNT_EMAIL = "demo.viewer@example.com"

# Local-only passwords, documented in the README. Remote databases must set the env vars.
DEFAULT_CUSTOMER_PASSWORD = "seed-customer-pass"  # noqa: S105 (documented local-only seed value)
DEFAULT_STAFF_PASSWORD = "seed-staff-password"  # noqa: S105 (documented local-only seed value)
LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1", "::1", "db"})

# Serializes concurrent seed runs on the same database (pg_advisory_xact_lock key).
ADVISORY_LOCK_KEY = 0x5EED_C1A1

FIRST_NAMES = (
    "alex", "jordan", "taylor", "morgan", "casey", "riley", "jamie", "avery", "quinn", "rowan",
    "sam", "drew", "robin", "kai", "emery", "harper", "logan", "reese", "skyler", "parker",
)  # fmt: skip
LAST_NAMES = (
    "patel", "garcia", "nguyen", "smith", "johnson", "brown", "lee", "martin", "clark", "lewis",
    "walker", "hall", "young", "king", "wright", "lopez", "hill", "scott", "green", "adams",
)  # fmt: skip

CENT = Decimal("0.01")


class SeedConfigError(Exception):
    """The seed cannot run safely with the current configuration or data."""


# --- Plans: everything generated for one dataset row, before touching the database -----------


@dataclass(frozen=True)
class DatasetRow:
    age: int
    sex: str
    bmi: Decimal
    children: int
    smoker: bool
    region: str
    annual_charges: Decimal


@dataclass(frozen=True)
class PolicyPlan:
    policy_number: str
    type: str
    premium: Decimal
    coverage_amount: Decimal
    start_date: date
    end_date: date
    status: str


@dataclass(frozen=True)
class ClaimPlan:
    claim_number: str
    type: str
    amount_claimed: Decimal
    amount_approved: Decimal | None
    status: ClaimStatus
    incident_date: date
    filed_at: datetime
    decided_at: datetime | None
    reviewer_index: int | None  # index into STAFF_ACCOUNTS


@dataclass(frozen=True)
class RowPlan:
    index: int
    email: str
    policy: PolicyPlan
    claims: tuple[ClaimPlan, ...]


@dataclass
class SeedReport:
    rows_inserted: int = 0
    rows_skipped: int = 0
    claims_inserted: int = 0
    staff_created: list[str] = field(default_factory=list)
    demo_account: str = "skipped: SEED_DEMO_PASSWORD not set"


def _cents(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def load_dataset(path: Path = CSV_PATH) -> list[DatasetRow]:
    """Read the deduplicated CSV, rounding bmi and charges to their columns' two decimals."""
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != CSV_COLUMNS:
            raise SeedConfigError(
                f"{path}: expected columns {CSV_COLUMNS}, got {reader.fieldnames}"
            )
        rows = []
        for line, record in enumerate(reader, start=2):
            if record["smoker"] not in ("yes", "no"):
                raise SeedConfigError(f"{path}:{line}: smoker must be yes/no")
            rows.append(
                DatasetRow(
                    age=int(record["age"]),
                    sex=record["sex"],
                    bmi=_cents(Decimal(record["bmi"])),
                    children=int(record["children"]),
                    smoker=record["smoker"] == "yes",
                    region=record["region"],
                    annual_charges=_cents(Decimal(record["charges"])),
                )
            )
    return rows


def policy_number(index: int) -> str:
    return f"POL-SEED-{index:04d}"


def claim_number(index: int, ordinal: int) -> str:
    return f"CLM-SEED-{index:04d}-{ordinal}"


def premium_for(annual_charges: Decimal) -> Decimal:
    whole = (annual_charges / PREMIUM_DIVISOR).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    return whole.quantize(CENT)


def coverage_for(premium: Decimal) -> Decimal:
    return premium * COVERAGE_MULTIPLE


def split_amount(total: Decimal, parts: int, rng: random.Random) -> list[Decimal]:
    """Split `total` into `parts` positive cent amounts that add up to it exactly."""
    total_cents = int(total / CENT)
    weights = [rng.uniform(1.0, 3.0) for _ in range(parts)]
    scale = sum(weights)
    shares = [int(total_cents * weight / scale) for weight in weights[:-1]]
    shares.append(total_cents - sum(shares))
    return [Decimal(share) * CENT for share in shares]


def _weighted[T](rng: random.Random, weights: dict[T, int]) -> T:
    return rng.choices(list(weights), weights=list(weights.values()))[0]


def _random_day(rng: random.Random, low: date, high: date) -> date:
    return low + timedelta(days=rng.randint(0, (high - low).days))


def _office_hours(rng: random.Random, day: date) -> datetime:
    return datetime.combine(day, time(rng.randint(8, 17), rng.randint(0, 59)), tzinfo=UTC)


def _plan_policy(index: int, row: DatasetRow, as_of: date, rng: random.Random) -> PolicyPlan:
    status = _weighted(rng, POLICY_STATUS_WEIGHTS)
    # Two-year terms that started 12-18 months ago, so the whole claim window is covered.
    start = as_of - timedelta(days=CLAIM_WINDOW_DAYS + rng.randint(0, 180))
    if status == "active":
        end = start + timedelta(days=730)
    else:  # lapsed or cancelled 1-5 months ago
        end = as_of - timedelta(days=rng.randint(30, 150))
    premium = premium_for(row.annual_charges)
    return PolicyPlan(
        policy_number=policy_number(index),
        type=POLICY_TYPE,
        premium=premium,
        coverage_amount=coverage_for(premium),
        start_date=start,
        end_date=end,
        status=status,
    )


def _plan_claim(
    index: int,
    ordinal: int,
    amount: Decimal,
    policy: PolicyPlan,
    as_of: date,
    rng: random.Random,
) -> ClaimPlan:
    first_day = max(policy.start_date, as_of - timedelta(days=CLAIM_WINDOW_DAYS))
    last_day = min(policy.end_date, as_of - timedelta(days=2))
    pending_from = max(first_day, as_of - timedelta(days=PENDING_WINDOW_DAYS))
    decided_until = min(last_day, as_of - timedelta(days=PENDING_WINDOW_DAYS + 1))

    weights = CLAIM_STATUS_WEIGHTS
    if pending_from > last_day:  # policy ended too long ago for a claim to still be pending
        weights = {s: w for s, w in weights.items() if s in DECIDED_STATUSES}
    status = _weighted(rng, weights)

    if status in DECIDED_STATUSES:
        incident = _random_day(rng, first_day, decided_until)
    else:
        incident = _random_day(rng, pending_from, last_day)
    filed_day = min(
        incident + timedelta(days=rng.randint(1, MAX_FILING_DELAY_DAYS)),
        as_of - timedelta(days=1),
    )
    filed_at = _office_hours(rng, filed_day)

    decided_at = None
    reviewer_index = None
    amount_approved = None
    if status in DECIDED_STATUSES:
        decided_at = _office_hours(
            rng, filed_day + timedelta(days=rng.randint(*DECISION_DELAY_DAYS))
        )
        reviewer_index = rng.choice(REVIEWER_INDEXES)
        if status is ClaimStatus.APPROVED:
            amount_approved = amount
        elif status is ClaimStatus.PARTIALLY_APPROVED:
            share = Decimal(str(round(rng.uniform(*PARTIAL_APPROVAL_RANGE), 4)))
            amount_approved = min(max(_cents(amount * share), CENT), amount - CENT)

    return ClaimPlan(
        claim_number=claim_number(index, ordinal),
        type=_weighted(rng, CLAIM_TYPE_WEIGHTS),
        amount_claimed=amount,
        amount_approved=amount_approved,
        status=status,
        incident_date=incident,
        filed_at=filed_at,
        decided_at=decided_at,
        reviewer_index=reviewer_index,
    )


def plan_row(index: int, row: DatasetRow, *, as_of: date) -> RowPlan:
    """Everything generated for one dataset row. Same index and as_of always give the same plan."""
    rng = random.Random(f"claimlens-seed:{index}")  # noqa: S311 (reproducible test data, not security)
    email = f"{rng.choice(FIRST_NAMES)}.{rng.choice(LAST_NAMES)}.{index:04d}@example.com"
    policy = _plan_policy(index, row, as_of, rng)
    count = _weighted(rng, CLAIM_COUNT_WEIGHTS)
    amounts = split_amount(_cents(row.annual_charges * CLAIMS_FRACTION), count, rng)
    claims = tuple(
        _plan_claim(index, ordinal, amount, policy, as_of, rng)
        for ordinal, amount in enumerate(amounts, start=1)
    )
    return RowPlan(index=index, email=email, policy=policy, claims=claims)


# --- Safety -----------------------------------------------------------------------------------


def is_local_database(database_url: str) -> bool:
    host = make_url(database_url).host
    return host is None or host in LOCAL_HOSTS


def resolve_passwords(*, local: bool) -> tuple[str, str]:
    """Seed passwords from SEED_CUSTOMER_PASSWORD / SEED_STAFF_PASSWORD.

    The documented defaults are only allowed against a local database: anyone can read them in
    the README, so they must never protect accounts on a shared or production database.
    """
    passwords = []
    for var, default in (
        ("SEED_CUSTOMER_PASSWORD", DEFAULT_CUSTOMER_PASSWORD),
        ("SEED_STAFF_PASSWORD", DEFAULT_STAFF_PASSWORD),
    ):
        value = os.environ.get(var)
        if not value:
            if not local:
                raise SeedConfigError(
                    f"{var} must be set when seeding a non-local database; the README "
                    "defaults are public and only allowed locally"
                )
            value = default
        if len(value) < MIN_PASSWORD_LENGTH:
            raise SeedConfigError(f"{var} must be at least {MIN_PASSWORD_LENGTH} characters")
        passwords.append(value)
    return passwords[0], passwords[1]


def resolve_demo_password() -> str | None:
    """The demo account's password from SEED_DEMO_PASSWORD, or None to skip the account.

    There is no default: the demo password is published on purpose, so it is set explicitly
    wherever the account should exist, local or remote.
    """
    value = os.environ.get("SEED_DEMO_PASSWORD")
    if not value:
        return None
    if len(value) < MIN_PASSWORD_LENGTH:
        raise SeedConfigError(
            f"SEED_DEMO_PASSWORD must be at least {MIN_PASSWORD_LENGTH} characters"
        )
    return value


# --- Database ---------------------------------------------------------------------------------


def _ensure_staff(session: Session, password: str, report: SeedReport) -> list[int]:
    emails = [email for email, _ in STAFF_ACCOUNTS]
    existing = {
        email: (user_id, role)
        for email, user_id, role in session.execute(
            select(User.email, User.id, User.role).where(User.email.in_(emails))
        )
    }
    missing = [(email, role) for email, role in STAFF_ACCOUNTS if email not in existing]
    if missing:
        password_hash = hash_password(password)
        new_ids = session.scalars(
            insert(User).returning(User.id, sort_by_parameter_order=True),
            [{"email": e, "password_hash": password_hash, "role": r} for e, r in missing],
        ).all()
        for (email, role), user_id in zip(missing, new_ids, strict=True):
            existing[email] = (user_id, role)
            report.staff_created.append(email)
    ids = []
    for email, role in STAFF_ACCOUNTS:
        user_id, actual_role = existing[email]
        if actual_role is not role:
            raise SeedConfigError(f"{email} exists with role {actual_role}, expected {role}")
        ids.append(user_id)
    return ids


def _ensure_demo(session: Session, password: str, report: SeedReport) -> None:
    """Create the demo viewer once. An existing account is left exactly as it is."""
    role = session.scalar(select(User.role).where(User.email == DEMO_ACCOUNT_EMAIL))
    if role is None:
        session.execute(
            insert(User),
            [
                {
                    "email": DEMO_ACCOUNT_EMAIL,
                    "password_hash": hash_password(password),
                    "role": UserRole.VIEWER,
                }
            ],
        )
        report.demo_account = f"created {DEMO_ACCOUNT_EMAIL}"
    elif role is not UserRole.VIEWER:
        raise SeedConfigError(f"{DEMO_ACCOUNT_EMAIL} exists with role {role}, expected viewer")
    else:
        report.demo_account = f"{DEMO_ACCOUNT_EMAIL} already exists, unchanged"


def seed(
    session: Session,
    rows: Sequence[DatasetRow],
    *,
    as_of: date,
    customer_password: str,
    staff_password: str,
    demo_password: str | None = None,
    start_index: int = 1,
) -> SeedReport:
    """Insert every row whose policy number does not exist yet. Does not commit.

    The policy number (POL-SEED-<row index>) is the idempotency key: a row whose policy exists
    is skipped as a whole, user and claims included.
    """
    report = SeedReport()
    session.execute(select(func.pg_advisory_xact_lock(ADVISORY_LOCK_KEY)))
    staff_ids = _ensure_staff(session, staff_password, report)
    if demo_password is not None:
        _ensure_demo(session, demo_password, report)

    plans = [plan_row(i, row, as_of=as_of) for i, row in enumerate(rows, start=start_index)]
    done = set(
        session.scalars(
            select(Policy.policy_number).where(
                Policy.policy_number.in_([plan.policy.policy_number for plan in plans])
            )
        )
    )
    todo = [
        (plan, row)
        for plan, row in zip(plans, rows, strict=True)
        if plan.policy.policy_number not in done
    ]
    report.rows_skipped = len(plans) - len(todo)
    if not todo:
        return report

    # Users: reuse one that already has the seed email (e.g. an earlier partial import).
    user_ids: dict[str, int] = {}
    for email, user_id, role in session.execute(
        select(User.email, User.id, User.role).where(User.email.in_([p.email for p, _ in todo]))
    ):
        if role is not UserRole.CUSTOMER:
            raise SeedConfigError(f"{email} exists with role {role}, expected customer")
        user_ids[email] = user_id
    new_emails = [plan.email for plan, _ in todo if plan.email not in user_ids]
    if new_emails:
        customer_hash = hash_password(customer_password)  # one hash, shared by all seed customers
        new_ids = session.scalars(
            insert(User).returning(User.id, sort_by_parameter_order=True),
            [
                {"email": e, "password_hash": customer_hash, "role": UserRole.CUSTOMER}
                for e in new_emails
            ],
        ).all()
        user_ids.update(zip(new_emails, new_ids, strict=True))

    person_ids = session.scalars(
        insert(InsuredPerson).returning(InsuredPerson.id, sort_by_parameter_order=True),
        [
            {
                "user_id": user_ids[plan.email],
                "age": row.age,
                "sex": row.sex,
                "bmi": row.bmi,
                "children": row.children,
                "smoker": row.smoker,
                "region": row.region,
                "annual_charges": row.annual_charges,
            }
            for plan, row in todo
        ],
    ).all()

    policy_ids = session.scalars(
        insert(Policy).returning(Policy.id, sort_by_parameter_order=True),
        [
            {**vars(plan.policy), "insured_person_id": person_id}
            for (plan, _), person_id in zip(todo, person_ids, strict=True)
        ],
    ).all()

    claim_rows = [
        {
            "claim_number": claim.claim_number,
            "policy_id": policy_id,
            "type": claim.type,
            "amount_claimed": claim.amount_claimed,
            "amount_approved": claim.amount_approved,
            "status": claim.status,
            "incident_date": claim.incident_date,
            "filed_at": claim.filed_at,
            "decided_at": claim.decided_at,
            "reviewed_by": (
                staff_ids[claim.reviewer_index] if claim.reviewer_index is not None else None
            ),
            "is_synthetic": True,
        }
        for (plan, _), policy_id in zip(todo, policy_ids, strict=True)
        for claim in plan.claims
    ]
    session.execute(insert(Claim), claim_rows)

    report.rows_inserted = len(todo)
    report.claims_inserted = len(claim_rows)
    return report


def _print_totals(session: Session) -> None:
    seeded_policies = select(Policy.id).where(Policy.policy_number.like("POL-SEED-%"))
    counts = {
        "insured_persons": select(func.count(InsuredPerson.id))
        .join(Policy, Policy.insured_person_id == InsuredPerson.id)
        .where(Policy.id.in_(seeded_policies)),
        "policies": select(func.count()).select_from(seeded_policies.subquery()),
        "claims": select(func.count(Claim.id)).where(Claim.policy_id.in_(seeded_policies)),
    }
    print("Seeded rows now in the database:")
    for name, stmt in counts.items():
        print(f"  {name:<16} {session.scalar(stmt)}")
    by_status = session.execute(
        select(Claim.status, func.count())
        .where(Claim.policy_id.in_(seeded_policies))
        .group_by(Claim.status)
        .order_by(func.count().desc())
    ).all()
    print("  claims by status " + ", ".join(f"{status.value}={n}" for status, n in by_status))


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "--as-of",
        type=date.fromisoformat,
        default=date.today(),
        help="Date the trailing 12-month claim window ends at (default: today).",
    )
    parser.add_argument(
        "--allow-remote",
        action="store_true",
        help="Required to seed a database that is not on localhost (e.g. Neon).",
    )
    args = parser.parse_args(argv)

    from app.core.config import get_settings
    from app.db.session import SessionLocal

    database_url = get_settings().database_url
    target = make_url(database_url).render_as_string(hide_password=True)
    local = is_local_database(database_url)
    try:
        if not local and not args.allow_remote:
            raise SeedConfigError(f"{target} is not local; pass --allow-remote to seed it")
        customer_password, staff_password = resolve_passwords(local=local)
        demo_password = resolve_demo_password()
        rows = load_dataset()
    except SeedConfigError as exc:
        print(f"seed_data: {exc}", file=sys.stderr)
        return 2

    print(f"Seeding {len(rows)} dataset rows into {target} (as of {args.as_of})")
    with SessionLocal() as session:
        report = seed(
            session,
            rows,
            as_of=args.as_of,
            customer_password=customer_password,
            staff_password=staff_password,
            demo_password=demo_password,
        )
        session.commit()
        print(
            f"Inserted {report.rows_inserted} rows ({report.claims_inserted} claims), "
            f"skipped {report.rows_skipped} already seeded; "
            f"staff created: {', '.join(report.staff_created) or 'none'}; "
            f"demo account: {report.demo_account}"
        )
        _print_totals(session)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
