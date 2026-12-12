import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.assistant.provider import get_assistant_provider
from app.core.config import get_settings
from app.main import app
from app.models import AssistantRequest, UserRole
from tests.assistant_fakes import FakeProvider
from tests.conftest import UserFactory

DISALLOWED = "https://evil.example.com"


def allowed_origin() -> str:
    return get_settings().allowed_origins[0]


def test_preflight_from_an_allowed_origin_is_accepted(client: TestClient) -> None:
    response = client.options(
        "/api/v1/policies",
        headers={
            "Origin": allowed_origin(),
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization, content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == allowed_origin()
    assert "POST" in response.headers["access-control-allow-methods"]
    assert "authorization" in response.headers["access-control-allow-headers"].lower()
    # Bearer tokens, not cookies: credentials mode stays off.
    assert "access-control-allow-credentials" not in response.headers


def test_preflight_from_another_origin_gets_no_allow_origin(client: TestClient) -> None:
    response = client.options(
        "/api/v1/policies",
        headers={"Origin": DISALLOWED, "Access-Control-Request-Method": "POST"},
    )

    assert "access-control-allow-origin" not in response.headers


def test_responses_to_an_allowed_origin_carry_the_header(client: TestClient) -> None:
    response = client.get("/api/v1/health", headers={"Origin": allowed_origin()})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == allowed_origin()


def test_error_envelopes_also_carry_the_header(client: TestClient) -> None:
    response = client.get("/api/v1/auth/me", headers={"Origin": allowed_origin()})

    assert response.status_code == 401
    assert response.headers["access-control-allow-origin"] == allowed_origin()


def test_responses_to_another_origin_do_not(client: TestClient) -> None:
    response = client.get("/api/v1/health", headers={"Origin": DISALLOWED})

    assert "access-control-allow-origin" not in response.headers


@pytest.fixture
def rate_limited_ask(
    client: TestClient,
    db_session: Session,
    make_user: UserFactory,
    monkeypatch: pytest.MonkeyPatch,
):
    """Sends a question from `origin` after the user has used their only allowed question."""
    # Rows recorded by real use of a local database must not count; rolled back after the test.
    db_session.execute(delete(AssistantRequest))
    db_session.commit()
    monkeypatch.setattr(get_settings(), "assistant_user_limit", 1)
    app.dependency_overrides[get_assistant_provider] = lambda: FakeProvider(answer="NOT_FOUND")
    _, headers = make_user(UserRole.CUSTOMER)
    question = {"question": "What is the waiting period?"}
    assert client.post("/api/v1/assistant/ask", json=question, headers=headers).status_code == 200

    def ask(origin: str):
        return client.post(
            "/api/v1/assistant/ask", json=question, headers={**headers, "Origin": origin}
        )

    yield ask
    app.dependency_overrides.pop(get_assistant_provider, None)


def test_a_rate_limited_response_exposes_retry_after_to_an_allowed_origin(rate_limited_ask) -> None:
    response = rate_limited_ask(allowed_origin())

    assert response.status_code == 429
    assert int(response.headers["retry-after"]) > 0
    assert response.headers["access-control-allow-origin"] == allowed_origin()
    # Exactly Retry-After: no other response header is made readable to the page.
    assert response.headers["access-control-expose-headers"] == "Retry-After"
    assert "access-control-allow-credentials" not in response.headers


def test_a_rate_limited_response_to_another_origin_has_no_cors_headers(rate_limited_ask) -> None:
    response = rate_limited_ask(DISALLOWED)

    assert response.status_code == 429
    # No Allow-Origin, so the browser refuses the page any access to the response. Starlette adds
    # the static Expose-Headers line to every response to a request with an Origin header, allowed
    # or not; without Allow-Origin it has no effect. Nothing else may appear.
    cors_headers = {
        name.lower(): value
        for name, value in response.headers.items()
        if name.lower().startswith("access-control-")
    }
    assert cors_headers == {"access-control-expose-headers": "Retry-After"}
