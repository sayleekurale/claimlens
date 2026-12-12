from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.security import InvalidAccessTokenError, decode_access_token
from app.db.session import get_db
from app.models import User, UserRole
from app.schemas.auth import AccessTokenClaims

# auto_error=False so a missing or non-Bearer header is reported as 401 by us,
# with a WWW-Authenticate header, instead of FastAPI's built-in response.
_bearer_scheme = HTTPBearer(auto_error=False)


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_access_token_claims(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
) -> AccessTokenClaims:
    """401 for a missing, malformed, badly signed or expired access token."""
    if credentials is None:
        raise _unauthorized("Not authenticated")
    try:
        return decode_access_token(credentials.credentials)
    except InvalidAccessTokenError:
        raise _unauthorized("Invalid or expired token") from None


def get_current_user(
    claims: Annotated[AccessTokenClaims, Depends(get_access_token_claims)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    user = db.get(User, claims.sub)
    if user is None:
        raise _unauthorized("Invalid or expired token")
    return user


def require_role(*roles: UserRole) -> Callable[..., AccessTokenClaims]:
    """Dependency factory: 401 if the access token is unusable, 403 if its role is not allowed.

    The role is read from the token's `role` claim, so a role change in the database takes
    effect when the user's current access token expires (at most 15 minutes).
    """
    if not roles:
        raise ValueError("require_role needs at least one role")
    allowed = frozenset(UserRole(role) for role in roles)

    def check_role(
        claims: Annotated[AccessTokenClaims, Depends(get_access_token_claims)],
    ) -> AccessTokenClaims:
        if claims.role not in allowed:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient role")
        return claims

    return check_role
