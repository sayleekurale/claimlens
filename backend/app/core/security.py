import hashlib
import secrets
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from pydantic import ValidationError

from app.core.config import get_settings
from app.models.enums import UserRole
from app.schemas.auth import AccessTokenClaims

ACCESS_TOKEN_TTL = timedelta(minutes=15)
REFRESH_TOKEN_TTL = timedelta(days=7)
JWT_ALGORITHM = "HS256"

_password_hasher = PasswordHasher()
# Verified against when a login names an unknown email, so that case costs the same
# hashing time as a wrong password and response timing does not reveal which emails exist.
_DUMMY_PASSWORD_HASH = _password_hasher.hash(secrets.token_hex(16))


class InvalidAccessTokenError(Exception):
    """The access token is malformed, badly signed, expired, or has unusable claims."""


def hash_password(password: str) -> str:
    return _password_hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _password_hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    return _password_hasher.check_needs_rehash(password_hash)


def burn_password_check(password: str) -> None:
    verify_password(_DUMMY_PASSWORD_HASH, password)


def _jwt_key() -> str:
    return get_settings().jwt_secret.get_secret_value()


def create_access_token(*, user_id: int, role: UserRole) -> str:
    now = datetime.now(UTC)
    claims = {"sub": str(user_id), "role": role.value, "iat": now, "exp": now + ACCESS_TOKEN_TTL}
    return jwt.encode(claims, _jwt_key(), algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> AccessTokenClaims:
    try:
        payload = jwt.decode(
            token,
            _jwt_key(),
            algorithms=[JWT_ALGORITHM],
            options={"require": ["sub", "role", "iat", "exp"]},
        )
        return AccessTokenClaims.model_validate(payload)
    except (jwt.InvalidTokenError, ValidationError) as exc:
        raise InvalidAccessTokenError from exc


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(32)


def hash_refresh_token(token: str) -> str:
    # A fast hash is sufficient here: refresh tokens carry 256 bits of randomness, so
    # they cannot be brute-forced the way passwords can, and the digest must be
    # deterministic so it can be looked up through the unique index.
    return hashlib.sha256(token.encode()).hexdigest()
