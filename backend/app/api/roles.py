"""Named role gates built from `require_role`, shared by the resource routers."""

from typing import Annotated

from fastapi import Depends

from app.api.deps import require_role
from app.models import UserRole
from app.schemas.auth import AccessTokenClaims

# The roles that work with policy and claim records. The read-only viewer is not one of them.
RecordRole = Annotated[
    AccessTokenClaims,
    Depends(require_role(UserRole.CUSTOMER, UserRole.ANALYST, UserRole.ADMIN)),
]
# Every role, the viewer included: only for endpoints that change no business data.
AnyRole = Annotated[
    AccessTokenClaims,
    Depends(require_role(UserRole.CUSTOMER, UserRole.ANALYST, UserRole.ADMIN, UserRole.VIEWER)),
]
CustomerOrAdmin = Annotated[
    AccessTokenClaims, Depends(require_role(UserRole.CUSTOMER, UserRole.ADMIN))
]
Staff = Annotated[AccessTokenClaims, Depends(require_role(UserRole.ANALYST, UserRole.ADMIN))]
AdminOnly = Annotated[AccessTokenClaims, Depends(require_role(UserRole.ADMIN))]
# Analytics: staff, plus the viewer, which can read but never change anything.
ANALYTICS_READERS = (UserRole.ANALYST, UserRole.ADMIN, UserRole.VIEWER)
