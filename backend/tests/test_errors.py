from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.errors import register_exception_handlers


def test_unknown_route_returns_the_error_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "not_found", "message": "Not Found"}}


def test_wrong_method_returns_the_error_envelope(client: TestClient) -> None:
    response = client.delete("/api/v1/health")

    assert response.status_code == 405
    assert response.json()["error"]["code"] == "method_not_allowed"


def test_validation_errors_use_the_envelope_and_never_echo_submitted_values(
    client: TestClient,
) -> None:
    secret = "Zq81-pw"  # fails the 12-character minimum
    response = client.post(
        "/api/v1/auth/register", json={"email": "not-an-email", "password": secret}
    )

    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert {detail["field"] for detail in error["details"]} == {"body.email", "body.password"}
    assert secret not in response.text
    assert "not-an-email" not in response.text


def test_401_keeps_the_www_authenticate_header_inside_the_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/auth/me")

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json() == {"error": {"code": "unauthorized", "message": "Not authenticated"}}


def test_unhandled_exceptions_become_a_generic_500_without_internals() -> None:
    broken_app = FastAPI()
    register_exception_handlers(broken_app)

    @broken_app.get("/boom")
    def boom() -> None:
        raise RuntimeError("database password is hunter2")

    response = TestClient(broken_app, raise_server_exceptions=False).get("/boom")

    assert response.status_code == 500
    assert response.json() == {
        "error": {"code": "internal_error", "message": "Internal server error"}
    }
