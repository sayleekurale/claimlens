from fastapi.testclient import TestClient

from app.core.config import get_settings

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
