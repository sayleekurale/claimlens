import math
from typing import Any

from pydantic import BaseModel, Field


class ErrorBody(BaseModel):
    code: str = Field(examples=["not_found"])
    message: str = Field(examples=["Policy not found"])
    details: Any | None = Field(
        default=None, description="Present for validation errors: one entry per invalid field."
    )


class ErrorResponse(BaseModel):
    error: ErrorBody


_ERROR_DESCRIPTIONS = {
    401: "Missing, invalid or expired access token",
    403: "Authenticated, but the role is not allowed to do this",
    404: "Not found, or not visible to the caller",
    409: "Conflicts with related records",
    422: "Request validation failed",
    429: "Rate limit reached; retry after the number of seconds in Retry-After",
    503: "A dependency is unavailable",
}


def error_responses(*status_codes: int) -> dict[int | str, dict[str, Any]]:
    """OpenAPI `responses` entries documenting the error envelope for the given codes."""
    return {
        code: {"model": ErrorResponse, "description": _ERROR_DESCRIPTIONS[code]}
        for code in status_codes
    }


class PageMeta(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int

    @classmethod
    def build(cls, *, page: int, page_size: int, total_items: int) -> "PageMeta":
        return cls(
            page=page,
            page_size=page_size,
            total_items=total_items,
            total_pages=math.ceil(total_items / page_size),
        )


class Page[T](BaseModel):
    data: list[T]
    pagination: PageMeta
