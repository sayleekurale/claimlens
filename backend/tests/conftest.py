import itertools
from collections.abc import Callable, Iterator
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.security import create_access_token
from app.db.session import engine, get_db
from app.main import app
from app.models import Claim, ClaimStatus, InsuredPerson, Policy, User, UserRole


@pytest.fixture
def db_session() -> Iterator[Session]:
    """A session inside an outer transaction that is rolled back after each test.

    Endpoint code still calls `commit()`; with `create_savepoint` those commits only
    release a savepoint, so nothing a test writes survives into the compose database.
    """
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(
        bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False
    )
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture
def client(db_session: Session) -> Iterator[TestClient]:
    def override_get_db() -> Iterator[Session]:
        try:
            yield db_session
        except Exception:
            # Mirrors what closing a real request session does after a failed request.
            db_session.rollback()
            raise

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.pop(get_db, None)


UserFactory = Callable[[UserRole], tuple[User, dict[str, str]]]


@pytest.fixture
def make_user(db_session: Session) -> UserFactory:
    """Create a user of the given role and return it with ready-to-use auth headers.

    The factories commit (which only releases a savepoint here) so that a request that fails
    and rolls back its own work cannot also roll back the rows a test set up.
    """
    counter = itertools.count()

    def _make(role: UserRole) -> tuple[User, dict[str, str]]:
        user = User(
            email=f"{role.value}.{next(counter)}@example.com",
            password_hash="not-used-by-these-tests",
            role=role,
        )
        db_session.add(user)
        db_session.commit()
        token = create_access_token(user_id=user.id, role=role)
        return user, {"Authorization": f"Bearer {token}"}

    return _make


@pytest.fixture
def make_insured_person(db_session: Session) -> Callable[..., InsuredPerson]:
    def _make(user: User | None = None, region: str = "northeast") -> InsuredPerson:
        person = InsuredPerson(
            user_id=user.id if user else None,
            age=40,
            sex="female",
            bmi=Decimal("24.50"),
            children=1,
            smoker=False,
            region=region,
            annual_charges=Decimal("8000.00"),
        )
        db_session.add(person)
        db_session.commit()
        return person

    return _make


@pytest.fixture
def make_policy(db_session: Session) -> Callable[..., Policy]:
    counter = itertools.count()

    def _make(person: InsuredPerson, status: str = "active") -> Policy:
        policy = Policy(
            policy_number=f"POL-TEST-{next(counter)}",
            insured_person_id=person.id,
            type="health",
            premium=Decimal("1200.00"),
            coverage_amount=Decimal("50000.00"),
            start_date=date(2026, 1, 1),
            end_date=date(2026, 12, 31),
            status=status,
        )
        db_session.add(policy)
        db_session.commit()
        return policy

    return _make


@pytest.fixture
def make_claim(db_session: Session) -> Callable[..., Claim]:
    counter = itertools.count()

    def _make(
        policy: Policy,
        status: ClaimStatus = ClaimStatus.SUBMITTED,
        is_synthetic: bool = False,
    ) -> Claim:
        claim = Claim(
            claim_number=f"CLM-TEST-{next(counter)}",
            policy_id=policy.id,
            type="medical",
            amount_claimed=Decimal("2500.00"),
            status=status,
            incident_date=date(2026, 6, 1),
            is_synthetic=is_synthetic,
        )
        db_session.add(claim)
        db_session.commit()
        return claim

    return _make
