from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from psycopg.errors import UniqueViolation
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.security import (
    ACCESS_TOKEN_TTL,
    REFRESH_TOKEN_TTL,
    burn_password_check,
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    password_needs_rehash,
    verify_password,
)
from app.db.session import get_db
from app.models import RefreshToken, User, UserRole
from app.schemas.auth import (
    LoginRequest,
    RefreshTokenRequest,
    RegisterRequest,
    TokenResponse,
    UserRead,
)

router = APIRouter(prefix="/auth", tags=["auth"])

DbSession = Annotated[Session, Depends(get_db)]

_INVALID_CREDENTIALS = "Invalid email or password"
_REFRESH_REJECTED = "Invalid or expired refresh token"


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _issue_tokens(db: Session, user: User) -> TokenResponse:
    now = datetime.now(UTC)
    refresh_token = generate_refresh_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_refresh_token(refresh_token),
            created_at=now,
            expires_at=now + REFRESH_TOKEN_TTL,
        )
    )
    return TokenResponse(
        access_token=create_access_token(user_id=user.id, role=user.role),
        refresh_token=refresh_token,
        expires_in=int(ACCESS_TOKEN_TTL.total_seconds()),
    )


@router.post(
    "/register",
    status_code=status.HTTP_201_CREATED,
    response_model=UserRead,
    responses={409: {"description": "Email already registered"}},
)
def register(payload: RegisterRequest, db: DbSession) -> User:
    """Create a customer account. Admin and analyst accounts are not created through the API."""
    user = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        role=UserRole.CUSTOMER,
    )
    db.add(user)
    # No existence check first: the unique constraint decides, so two concurrent
    # registrations for the same email cannot both succeed.
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if isinstance(exc.orig, UniqueViolation):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="Email already registered"
            ) from None
        raise
    return user


@router.post(
    "/login",
    response_model=TokenResponse,
    responses={401: {"description": "Invalid email or password"}},
)
def login(payload: LoginRequest, db: DbSession) -> TokenResponse:
    user = db.scalars(select(User).where(User.email == payload.email)).one_or_none()
    if user is None:
        burn_password_check(payload.password)
        raise _unauthorized(_INVALID_CREDENTIALS)
    if not verify_password(user.password_hash, payload.password):
        raise _unauthorized(_INVALID_CREDENTIALS)

    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(payload.password)
    tokens = _issue_tokens(db, user)
    db.commit()
    return tokens


@router.post(
    "/refresh",
    response_model=TokenResponse,
    responses={401: {"description": "Refresh token unknown, revoked or expired"}},
)
def refresh(payload: RefreshTokenRequest, db: DbSession) -> TokenResponse:
    """Exchange a refresh token for a new token pair. The presented token is revoked."""
    now = datetime.now(UTC)
    # Revoke and validate in one statement: of two concurrent requests with the same
    # token, only one can match `revoked_at IS NULL`, so a token is never used twice.
    user_id = db.scalar(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == hash_refresh_token(payload.refresh_token),
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
        .values(revoked_at=now)
        .returning(RefreshToken.user_id)
        .execution_options(synchronize_session=False)
    )
    if user_id is None:
        db.rollback()
        raise _unauthorized(_REFRESH_REJECTED)

    user = db.get(User, user_id)
    if user is None:
        db.rollback()
        raise _unauthorized(_REFRESH_REJECTED)
    tokens = _issue_tokens(db, user)
    db.commit()
    return tokens


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(payload: RefreshTokenRequest, db: DbSession) -> Response:
    """Revoke a refresh token. Always 204, so the response does not reveal whether it was valid."""
    db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == hash_refresh_token(payload.refresh_token),
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(UTC))
        .execution_options(synchronize_session=False)
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/me",
    response_model=UserRead,
    responses={401: {"description": "Missing, invalid or expired access token"}},
)
def me(user: Annotated[User, Depends(get_current_user)]) -> User:
    return user
