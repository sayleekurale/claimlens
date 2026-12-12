import itertools
import threading
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.assistant.provider import ProviderError, get_assistant_provider
from app.assistant.rate_limit import Limits, request_time, reserve
from app.core.config import get_settings
from app.db.session import engine
from app.main import app
from app.models import AssistantRequest, User, UserRole
from tests.assistant_fakes import FakeProvider
from tests.conftest import UserFactory

URL = "/api/v1/assistant/ask"
QUESTION = {"question": "What is the waiting period?"}
T0 = datetime(2030, 6, 1, 12, 0, tzinfo=UTC)


class Clock:
    def __init__(self, now: datetime) -> None:
        self.now = now

    def advance(self, **delta: float) -> None:
        self.now += timedelta(**delta)


@pytest.fixture
def clock() -> Iterator[Clock]:
    clock = Clock(T0)
    app.dependency_overrides[request_time] = lambda: clock.now
    yield clock
    app.dependency_overrides.pop(request_time, None)


@pytest.fixture
def provider() -> Iterator[FakeProvider]:
    fake = FakeProvider(answer="NOT_FOUND")
    app.dependency_overrides[get_assistant_provider] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_assistant_provider, None)


@pytest.fixture
def limits(monkeypatch) -> None:
    """The production defaults, set explicitly so an env override cannot change the tests."""
    settings = get_settings()
    monkeypatch.setattr(settings, "assistant_user_limit", 10)
    monkeypatch.setattr(settings, "assistant_user_window_seconds", 3600)
    monkeypatch.setattr(settings, "assistant_daily_limit", 150)


@pytest.fixture(autouse=True)
def no_recorded_requests(db_session: Session) -> None:
    """Start from an empty table, whatever the database holds; rolled back after the test."""
    db_session.execute(delete(AssistantRequest))
    db_session.commit()


def _recorded(session: Session, user: User | None = None) -> int:
    stmt = select(func.count()).select_from(AssistantRequest)
    if user is not None:
        stmt = stmt.where(AssistantRequest.user_id == user.id)
    return session.scalar(stmt) or 0


def _ask(client: TestClient, headers: dict[str, str]):
    return client.post(URL, json=QUESTION, headers=headers)


# Per-user limit ------------------------------------------------------------------------------


def test_requests_under_the_limit_succeed_and_are_recorded(
    client: TestClient, make_user: UserFactory, db_session, clock, provider, limits
) -> None:
    user, headers = make_user(UserRole.CUSTOMER)
    for _ in range(10):
        assert _ask(client, headers).status_code == 200
        clock.advance(minutes=1)
    assert _recorded(db_session, user) == 10
    assert len(provider.queries) == 10


def test_eleventh_request_in_an_hour_gets_429_with_retry_after(
    client: TestClient, make_user: UserFactory, db_session, clock, provider, limits
) -> None:
    user, headers = make_user(UserRole.CUSTOMER)
    for _ in range(10):
        assert _ask(client, headers).status_code == 200
        clock.advance(minutes=1)
    # Now T0+10min; the oldest request (T0) leaves the window at T0+60min.

    response = _ask(client, headers)

    assert response.status_code == 429
    assert response.headers["retry-after"] == str(50 * 60)
    assert response.json() == {
        "error": {
            "code": "too_many_requests",
            "message": "Too many questions. Please try again later.",
        }
    }
    # A rejected request is not recorded and never reaches the provider.
    assert _recorded(db_session, user) == 10
    assert len(provider.queries) == 10


def test_the_limit_is_per_user(
    client: TestClient, make_user: UserFactory, clock, provider, limits
) -> None:
    _, busy = make_user(UserRole.CUSTOMER)
    _, other = make_user(UserRole.ANALYST)
    for _ in range(10):
        _ask(client, busy)
    assert _ask(client, busy).status_code == 429

    assert _ask(client, other).status_code == 200


def test_the_window_rolls_instead_of_resetting_all_at_once(
    client: TestClient, make_user: UserFactory, clock, provider, limits
) -> None:
    _, headers = make_user(UserRole.CUSTOMER)
    for _ in range(10):
        assert _ask(client, headers).status_code == 200
        clock.advance(minutes=5)
    # Requests at T0, T0+5, ..., T0+45min; now T0+50min.
    assert _ask(client, headers).status_code == 429

    clock.now = T0 + timedelta(minutes=59, seconds=59)
    response = _ask(client, headers)
    assert response.status_code == 429
    assert response.headers["retry-after"] == "1"

    clock.now = T0 + timedelta(minutes=60)  # the T0 request has left the window
    assert _ask(client, headers).status_code == 200
    # Only one slot came free: the T0+5min request is still inside the window.
    assert _ask(client, headers).status_code == 429


def test_the_limit_resets_after_the_window(
    client: TestClient, make_user: UserFactory, clock, provider, limits
) -> None:
    _, headers = make_user(UserRole.CUSTOMER)
    for _ in range(10):
        _ask(client, headers)
    assert _ask(client, headers).status_code == 429

    clock.advance(hours=1)
    for _ in range(10):
        assert _ask(client, headers).status_code == 200


def test_limits_come_from_settings(
    client: TestClient, make_user: UserFactory, clock, provider, monkeypatch
) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "assistant_user_limit", 2)
    monkeypatch.setattr(settings, "assistant_user_window_seconds", 600)
    monkeypatch.setattr(settings, "assistant_daily_limit", 150)
    _, headers = make_user(UserRole.CUSTOMER)

    assert [_ask(client, headers).status_code for _ in range(3)] == [200, 200, 429]
    clock.advance(minutes=10)
    assert _ask(client, headers).status_code == 200


# Global daily cap ----------------------------------------------------------------------------


def test_the_global_daily_cap_applies_to_everyone(
    client: TestClient, make_user: UserFactory, db_session, clock, provider, monkeypatch, limits
) -> None:
    monkeypatch.setattr(get_settings(), "assistant_daily_limit", 3)
    users = [make_user(role) for role in (UserRole.CUSTOMER, UserRole.ANALYST, UserRole.ADMIN)]
    for _, headers in users:
        assert _ask(client, headers).status_code == 200

    _, newcomer = make_user(UserRole.CUSTOMER)
    for headers in [newcomer, *(h for _, h in users)]:
        response = _ask(client, headers)
        assert response.status_code == 429
        # T0 is 12:00 UTC: the daily count resets at the next UTC midnight, 12 hours away.
        assert response.headers["retry-after"] == str(12 * 3600)
        assert response.json()["error"]["message"] == "Too many questions. Please try again later."
    assert _recorded(db_session) == 3


def test_the_global_cap_resets_at_utc_midnight(
    client: TestClient, make_user: UserFactory, clock, provider, monkeypatch, limits
) -> None:
    monkeypatch.setattr(get_settings(), "assistant_daily_limit", 2)
    clock.now = datetime(2030, 6, 1, 23, 50, tzinfo=UTC)
    _, first = make_user(UserRole.CUSTOMER)
    _, second = make_user(UserRole.CUSTOMER)
    _ask(client, first)
    _ask(client, first)
    response = _ask(client, second)
    assert (response.status_code, response.headers["retry-after"]) == (429, "600")

    clock.now = datetime(2030, 6, 2, 0, 0, tzinfo=UTC)
    assert _ask(client, second).status_code == 200


def test_retry_after_is_the_later_of_two_limits(
    client: TestClient, make_user: UserFactory, clock, provider, monkeypatch, limits
) -> None:
    # Over the user limit (frees in about an hour) and the daily cap (frees in 12 hours).
    monkeypatch.setattr(get_settings(), "assistant_daily_limit", 10)
    _, headers = make_user(UserRole.CUSTOMER)
    for _ in range(10):
        _ask(client, headers)
    response = _ask(client, headers)
    assert response.headers["retry-after"] == str(12 * 3600)


# What is and is not counted ------------------------------------------------------------------


def test_rejected_auth_and_validation_requests_are_not_counted(
    client: TestClient, make_user: UserFactory, db_session, clock, provider, limits
) -> None:
    user, headers = make_user(UserRole.CUSTOMER)
    for _ in range(12):
        assert client.post(URL, json=QUESTION).status_code == 401
        assert (
            client.post(URL, json=QUESTION, headers={"Authorization": "Bearer nope"}).status_code
            == 401
        )
        assert client.post(URL, json={"question": "hi"}, headers=headers).status_code == 422
        assert client.post(URL, json={}, headers=headers).status_code == 422

    assert _recorded(db_session) == 0
    assert provider.queries == []
    # The user still has the full allowance.
    assert [_ask(client, headers).status_code for _ in range(11)] == [200] * 10 + [429]


def test_a_provider_failure_still_counts(
    client: TestClient, make_user: UserFactory, db_session, clock, limits
) -> None:
    class Failing(FakeProvider):
        def embed_query(self, text: str) -> list[float]:
            raise ProviderError("rate_limited")

    app.dependency_overrides[get_assistant_provider] = lambda: Failing()
    try:
        user, headers = make_user(UserRole.CUSTOMER)
        statuses = [_ask(client, headers).status_code for _ in range(11)]
    finally:
        app.dependency_overrides.pop(get_assistant_provider, None)

    assert statuses == [503] * 10 + [429]
    assert _recorded(db_session, user) == 10


def test_old_rows_are_deleted_on_write(
    client: TestClient, make_user: UserFactory, db_session, clock, provider, limits
) -> None:
    user, headers = make_user(UserRole.CUSTOMER)
    for days in (5, 3, 2, 1):
        db_session.add(AssistantRequest(user_id=user.id, created_at=T0 - timedelta(days=days)))
    db_session.add(AssistantRequest(user_id=user.id, created_at=T0 - timedelta(days=2, seconds=-1)))
    db_session.commit()

    assert _ask(client, headers).status_code == 200

    kept = db_session.scalars(
        select(AssistantRequest.created_at).order_by(AssistantRequest.created_at)
    ).all()
    # Older than two days is gone; exactly two days old and younger stay, plus the new request.
    assert kept == [
        T0 - timedelta(days=2),
        T0 - timedelta(days=2, seconds=-1),
        T0 - timedelta(days=1),
        T0,
    ]


# Concurrency (real, separately committed transactions) ---------------------------------------


@pytest.fixture
def committed_user() -> Iterator[int]:
    """A user committed outside the test transaction, so other connections can see it.
    Deleting it afterwards removes its assistant_requests rows too (ON DELETE CASCADE)."""
    with Session(engine) as session:
        user = User(
            email=f"rate.limit.{datetime.now(UTC).timestamp()}@example.com",
            password_hash="not-used-by-these-tests",
            role=UserRole.CUSTOMER,
        )
        session.add(user)
        session.commit()
        user_id = user.id
    try:
        yield user_id
    finally:
        with Session(engine) as session:
            session.execute(delete(User).where(User.id == user_id))
            session.commit()


def _reserve_and_commit(user_id: int, limits: Limits, start: threading.Barrier) -> bool:
    with Session(engine) as session:
        start.wait()
        decision = reserve(session, user_id=user_id, now=datetime.now(UTC), limits=limits)
        if decision.allowed:
            session.commit()
        else:
            session.rollback()
        return decision.allowed


def test_concurrent_requests_cannot_exceed_the_limit(committed_user: int) -> None:
    # A large daily cap so other rows in the local database cannot affect the result.
    limits = Limits(per_user=3, window=timedelta(hours=1), daily=1_000_000)
    workers = 12
    start = threading.Barrier(workers)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(
            pool.map(
                _reserve_and_commit,
                itertools.repeat(committed_user, workers),
                itertools.repeat(limits, workers),
                itertools.repeat(start, workers),
            )
        )

    assert results.count(True) == 3
    with Session(engine) as session:
        recorded = session.scalar(
            select(func.count()).where(AssistantRequest.user_id == committed_user)
        )
    assert recorded == 3


def test_a_second_request_waits_for_the_first_to_commit(committed_user: int) -> None:
    """Deterministic version of the race: while one transaction holds the lock, another
    cannot read the counts; once the first commits, the second sees its row."""
    limits = Limits(per_user=1, window=timedelta(hours=1), daily=1_000_000)
    first = Session(engine)
    try:
        assert reserve(first, user_id=committed_user, now=datetime.now(UTC), limits=limits).allowed

        outcome: dict[str, bool] = {}

        def second() -> None:
            with Session(engine) as session:
                decision = reserve(
                    session, user_id=committed_user, now=datetime.now(UTC), limits=limits
                )
                outcome["allowed"] = decision.allowed
                session.rollback()

        thread = threading.Thread(target=second)
        thread.start()
        thread.join(timeout=0.5)
        assert thread.is_alive(), "the second request should block on the advisory lock"

        first.commit()
        thread.join(timeout=10)
        assert not thread.is_alive()
        assert outcome == {"allowed": False}
    finally:
        first.close()
