from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models.enums import UserRole

# Upper bound keeps a single request from forcing an arbitrarily expensive hash.
MAX_PASSWORD_LENGTH = 128
MIN_PASSWORD_LENGTH = 12


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class _EmailRequest(_Request):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def lowercase_email(cls, value: str) -> str:
        return value.lower()


class RegisterRequest(_EmailRequest):
    password: Annotated[str, Field(min_length=MIN_PASSWORD_LENGTH, max_length=MAX_PASSWORD_LENGTH)]


class LoginRequest(_EmailRequest):
    password: Annotated[str, Field(min_length=1, max_length=MAX_PASSWORD_LENGTH)]


class RefreshTokenRequest(_Request):
    refresh_token: Annotated[str, Field(min_length=1, max_length=512)]


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105 (OAuth token type, not a secret)
    expires_in: int = Field(description="Access token lifetime in seconds.")


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    role: UserRole


class AccessTokenClaims(BaseModel):
    model_config = ConfigDict(frozen=True)

    sub: int
    role: UserRole
    iat: int
    exp: int
