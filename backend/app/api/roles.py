"""Named role gates built from `require_role`, shared by the resource routers."""

from typing import Annotated

from fastapi import Depends

from app.api.deps import require_role
from app.models import UserRole
from app.schemas.auth import AccessTokenClaims

AnyRole = Annotated[
    AccessTokenClaims,
    Depends(require_role(UserRole.CUSTOMER, UserRole.ANALYST, UserRole.ADMIN)),
]
CustomerOrAdmin = Annotated[
    AccessTokenClaims, Depends(require_role(UserRole.CUSTOMER, UserRole.ADMIN))
]
Staff = Annotated[AccessTokenClaims, Depends(require_role(UserRole.ANALYST, UserRole.ADMIN))]
AdminOnly = Annotated[AccessTokenClaims, Depends(require_role(UserRole.ADMIN))]
