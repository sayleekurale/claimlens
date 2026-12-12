"""The read-only viewer role: analytics and the assistant, and nothing that changes data."""

from collections.abc import Callable, Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.assistant.provider import get_assistant_provider
from app.core.config import get_settings
from app.main import app
from app.models import AssistantRequest, Claim, Policy, UserRole
from tests.assistant_fakes import FakeProvider
from tests.conftest import UserFactory
from tests.test_analytics import add_regression_population
from tests.test_claims import claim_payload
from tests.test_policies import policy_payload

ANALYTICS = [
    "/api/v1/analytics/claims/by-region",
    "/api/v1/analytics/claims/by-age-band",
    "/api/v1/analytics/claims/by-bmi-category",
    "/api/v1/analytics/claims/by-smoker-status",
    "/api/v1/analytics/claims/monthly-trends",
    "/api/v1/analytics/regression-insight",
]


@pytest.fixture
def viewer(make_user: UserFactory) -> dict[str, str]:
    _, headers = make_user(UserRole.VIEWER)
    return headers


@pytest.fixture
def records(make_insured_person, make_policy, make_claim) -> dict[str, Any]:
    person = make_insured_person()
    policy = make_policy(person)
    claim = make_claim(policy)
    # A policy with claims cannot be deleted (409), so deletes target one without.
    bare_policy = make_policy(person)
    return {"person": person, "policy": policy, "claim": claim, "bare_policy": bare_policy}


def test_viewer_can_read_who_they_are(client: TestClient, viewer: dict[str, str]) -> None:
    response = client.get("/api/v1/auth/me", headers=viewer)

    assert response.status_code == 200
    assert response.json()["role"] == "viewer"


@pytest.mark.parametrize("path", ANALYTICS)
def test_viewer_reads_every_analytics_endpoint_exactly_as_staff_do(
    client: TestClient, db_session: Session, make_user: UserFactory, viewer, records, path: str
) -> None:
    # Enough insured people for the regression to fit, as in the staff analytics tests.
    add_regression_population(db_session)
    _, analyst = make_user(UserRole.ANALYST)

    as_viewer = client.get(path, headers=viewer)
    as_analyst = client.get(path, headers=analyst)

    assert as_viewer.status_code == 200
    # Same data; only the regression's computed_at timestamp may differ between two requests.
    assert _without_timestamp(as_viewer.json()) == _without_timestamp(as_analyst.json())


def _without_timestamp(body: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in body.items() if key != "computed_at"}


@pytest.fixture
def fake_provider() -> Iterator[FakeProvider]:
    fake = FakeProvider(answer="NOT_FOUND")
    app.dependency_overrides[get_assistant_provider] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_assistant_provider, None)


def test_viewer_can_ask_the_assistant_and_is_rate_limited_like_everyone(
    client: TestClient,
    db_session: Session,
    viewer: dict[str, str],
    fake_provider: FakeProvider,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db_session.execute(delete(AssistantRequest))
    db_session.commit()
    monkeypatch.setattr(get_settings(), "assistant_user_limit", 2)
    question = {"question": "What is the waiting period?"}

    statuses = [
        client.post("/api/v1/assistant/ask", json=question, headers=viewer).status_code
        for _ in range(3)
    ]

    assert statuses == [200, 200, 429]


# --- writes: every create, update and delete endpoint is 403 for a viewer -------------------

WriteRequest = Callable[[dict[str, Any]], tuple[str, str, dict[str, Any]]]

WRITES: dict[str, WriteRequest] = {
    "create policy": lambda r: (
        "POST",
        "/api/v1/policies",
        policy_payload(r["person"].id, status="active"),
    ),
    "update policy": lambda r: (
        "PATCH",
        f"/api/v1/policies/{r['policy'].id}",
        {"premium": "999.00"},
    ),
    "delete policy": lambda r: ("DELETE", f"/api/v1/policies/{r['bare_policy'].id}", {}),
    "file claim": lambda r: ("POST", "/api/v1/claims", claim_payload(r["policy"].id)),
    "change claim status": lambda r: (
        "PATCH",
        f"/api/v1/claims/{r['claim'].id}",
        {"status": "under_review"},
    ),
    "record claim decision": lambda r: (
        "PATCH",
        f"/api/v1/claims/{r['claim'].id}",
        {"status": "approved"},
    ),
}


def _send(client: TestClient, request: tuple[str, str, dict[str, Any]], headers: dict[str, str]):
    method, path, body = request
    return client.request(method, path, json=body or None, headers=headers)


def _snapshot(db: Session, records: dict[str, Any]) -> tuple:
    db.expire_all()
    policy = db.get(Policy, records["policy"].id)
    claim = db.get(Claim, records["claim"].id)
    return (
        db.scalar(select(func.count()).select_from(Policy)),
        db.scalar(select(func.count()).select_from(Claim)),
        policy.premium,
        claim.status,
        claim.reviewed_by,
    )


@pytest.mark.parametrize("name", WRITES)
def test_viewer_gets_403_on_every_write_and_nothing_changes(
    client: TestClient, db_session: Session, viewer: dict[str, str], records, name: str
) -> None:
    before = _snapshot(db_session, records)

    response = _send(client, WRITES[name](records), viewer)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden"
    assert _snapshot(db_session, records) == before


@pytest.mark.parametrize("name", WRITES)
def test_the_same_write_succeeds_for_an_admin(
    client: TestClient, make_user: UserFactory, records, name: str
) -> None:
    """Shows the viewer's 403 comes from the role, not from an invalid request."""
    _, admin = make_user(UserRole.ADMIN)

    response = _send(client, WRITES[name](records), admin)

    assert response.status_code in (200, 201, 204)


# --- reads of individual records stay with the roles that work on them ----------------------


@pytest.mark.parametrize(
    "path",
    ["/api/v1/policies", "/api/v1/policies/{policy}", "/api/v1/claims", "/api/v1/claims/{claim}"],
)
def test_viewer_cannot_list_or_open_policy_and_claim_records(
    client: TestClient, viewer: dict[str, str], records, path: str
) -> None:
    url = path.format(policy=records["policy"].id, claim=records["claim"].id)

    assert client.get(url, headers=viewer).status_code == 403
