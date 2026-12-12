from fastapi import FastAPI

from app.api.v1.router import api_router
from app.core.errors import register_exception_handlers
from app.schemas.common import ErrorResponse

app = FastAPI(
    title="ClaimLens API",
    version="0.1.0",
    responses={422: {"model": ErrorResponse, "description": "Request validation failed"}},
)
register_exception_handlers(app)
app.include_router(api_router)
