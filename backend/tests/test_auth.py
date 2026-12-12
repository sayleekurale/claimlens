from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import require_role
from app.core.config import get_settings
from app.core.security import create_access_token, hash_refresh_token
from app.models import RefreshToken, User, UserRole
from app.schemas.auth import AccessTokenClaims

PASSWORD = "correct horse battery staple"


def register(client: TestClient, email: str, password: str = PASSWORD):
    return client.post("/api/v1/auth/register", json={"email": email, "password": password})


def login(client: TestClient, email: str, password: str = PASSWORD):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def sign(claims: dict, secret: str | None = None) -> str:
    key = secret or get_settings().jwt_secret.get_secret_value()
    return jwt.encode(claims, key, algorithm="HS256")


# --- register -------------------------------------------------------------------------


def test_register_creates_a_customer_and_stores_only_an_argon2_hash(
    client: TestClient, db_session: Session
) -> None:
    response = register(client, "new.customer@example.com")

    assert response.status_code == 201
    body = response.json()
    assert body["email"] == "new.customer@example.com"
    assert body["role"] == "customer"
    assert "password" not in body and "password_hash" not in body

    stored = db_session.scalars(select(User).where(User.id == body["id"])).one()
    assert stored.password_hash.startswith("$argon2id$")
    assert PASSWORD not in stored.password_hash


@pytest.mark.parametrize("role", ["admin", "analyst", "viewer", "customer"])
def test_register_rejects_a_client_supplied_role(
    client: TestClient, db_session: Session, role: str
) -> None:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "sneaky@example.com", "password": PASSWORD, "role": role},
    )

    assert response.status_code == 422
    assert (
        db_session.scalars(select(User).where(User.email == "sneaky@example.com")).first() is None
    )


def test_register_always_creates_a_customer(client: TestClient) -> None:
    response = register(client, "plain@example.com")

    assert response.status_code == 201
    assert response.json()["role"] == "customer"


def test_register_returns_409_for_an_email_that_differs_only_in_case(client: TestClient) -> None:
    assert register(client, "dup@example.com").status_code == 201

    response = register(client, "DUP@Example.com")

    assert response.status_code == 409


def test_database_rejects_duplicate_email_even_without_the_api(db_session: Session) -> None:
    db_session.add(User(email="raw@example.com", password_hash="x", role=UserRole.CUSTOMER))
    db_session.flush()
    db_session.add(User(email="raw@example.com", password_hash="y", role=UserRole.CUSTOMER))

    with pytest.raises(IntegrityError):
        db_session.flush()


# --- login ----------------------------------------------------------------------------


def test_login_returns_a_15_minute_access_token_and_a_hashed_refresh_token(
    client: TestClient, db_session: Session
) -> None:
    user_id = register(client, "login@example.com").json()["id"]

    response = login(client, "login@example.com")

    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 900

    claims = jwt.decode(
        body["access_token"], get_settings().jwt_secret.get_secret_value(), algorithms=["HS256"]
    )
    assert claims["sub"] == str(user_id)
    assert claims["role"] == "customer"
    assert claims["exp"] - claims["iat"] == 15 * 60

    stored = db_session.scalars(select(RefreshToken).where(RefreshToken.user_id == user_id)).one()
    assert stored.token_hash == hash_refresh_token(body["refresh_token"])
    assert stored.token_hash != body["refresh_token"]
    assert stored.expires_at - stored.created_at == pytest.approx(
        timedelta(days=7), abs=timedelta(seconds=5)
    )


def test_login_with_a_wrong_password_returns_401(client: TestClient) -> None:
    register(client, "wrongpw@example.com")

    response = login(client, "wrongpw@example.com", "not the right password")

    assert response.status_code == 401


def test_login_with_an_unknown_email_returns_the_same_401(client: TestClient) -> None:
    response = login(client, "nobody@example.com")

    assert response.status_code == 401
    assert response.json() == {
        "error": {"code": "unauthorized", "message": "Invalid email or password"}
    }


# --- /me and token validation ---------------------------------------------------------


def test_me_returns_the_current_user_for_a_valid_access_token(client: TestClient) -> None:
    user_id = register(client, "me@example.com").json()["id"]
    token = login(client, "me@example.com").json()["access_token"]

    response = client.get("/api/v1/auth/me", headers=bearer(token))

    assert response.status_code == 200
    assert response.json() == {"id": user_id, "email": "me@example.com", "role": "customer"}


def _expired_token() -> str:
    past = datetime.now(UTC) - timedelta(hours=1)
    return sign({"sub": "1", "role": "customer", "iat": past, "exp": past + timedelta(minutes=15)})


def _wrong_signature_token() -> str:
    now = datetime.now(UTC)
    claims = {"sub": "1", "role": "admin", "iat": now, "exp": now + timedelta(minutes=15)}
    return sign(claims, secret="an-attacker-controlled-secret-of-32+chars")


@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="missing"),
        pytest.param(bearer("not.a.jwt"), id="garbled"),
        pytest.param(bearer(_expired_token()), id="expired"),
        pytest.param(bearer(_wrong_signature_token()), id="wrong-signature"),
        pytest.param({"Authorization": "Basic dXNlcjpwYXNz"}, id="wrong-scheme"),
    ],
)
def test_me_rejects_a_missing_or_invalid_token_with_401(
    client: TestClient, headers: dict[str, str]
) -> None:
    response = client.get("/api/v1/auth/me", headers=headers)

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


# --- require_role ---------------------------------------------------------------------

# Test-only app with one admin-gated route; it exists only to exercise the dependency.
gated_app = FastAPI()


@gated_app.get("/admin-only")
def admin_only(
    claims: Annotated[AccessTokenClaims, Depends(require_role(UserRole.ADMIN))],
) -> dict[str, int]:
    return {"user_id": claims.sub}


def test_require_role_returns_403_for_an_authenticated_customer(client: TestClient) -> None:
    register(client, "customer@example.com")
    token = login(client, "customer@example.com").json()["access_token"]

    response = TestClient(gated_app).get("/admin-only", headers=bearer(token))

    assert response.status_code == 403


def test_require_role_returns_401_not_403_without_a_token() -> None:
    response = TestClient(gated_app).get("/admin-only")

    assert response.status_code == 401


def test_require_role_allows_a_matching_role() -> None:
    token = create_access_token(user_id=42, role=UserRole.ADMIN)

    response = TestClient(gated_app).get("/admin-only", headers=bearer(token))

    assert response.status_code == 200
    assert response.json() == {"user_id": 42}


# --- refresh rotation and logout ------------------------------------------------------


def test_refresh_rotates_the_token_and_rejects_reuse_of_the_old_one(client: TestClient) -> None:
    register(client, "rotate@example.com")
    first = login(client, "rotate@example.com").json()["refresh_token"]

    rotated = client.post("/api/v1/auth/refresh", json={"refresh_token": first})
    assert rotated.status_code == 200
    second = rotated.json()["refresh_token"]
    assert second != first
    assert client.get("/api/v1/auth/me", headers=bearer(rotated.json()["access_token"])).is_success

    reused = client.post("/api/v1/auth/refresh", json={"refresh_token": first})

    assert reused.status_code == 401


def test_refresh_rejects_an_expired_refresh_token(client: TestClient, db_session: Session) -> None:
    register(client, "stale@example.com")
    token = login(client, "stale@example.com").json()["refresh_token"]
    db_session.execute(
        update(RefreshToken)
        .where(RefreshToken.token_hash == hash_refresh_token(token))
        .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )

    response = client.post("/api/v1/auth/refresh", json={"refresh_token": token})

    assert response.status_code == 401


def test_refresh_rejects_an_unknown_token(client: TestClient) -> None:
    response = client.post("/api/v1/auth/refresh", json={"refresh_token": "made-up-token"})

    assert response.status_code == 401


def test_logout_revokes_the_refresh_token(client: TestClient) -> None:
    register(client, "logout@example.com")
    token = login(client, "logout@example.com").json()["refresh_token"]

    response = client.post("/api/v1/auth/logout", json={"refresh_token": token})

    assert response.status_code == 204
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": token}).status_code == 401
