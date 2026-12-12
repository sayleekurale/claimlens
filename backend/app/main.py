from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.errors import register_exception_handlers
from app.schemas.common import ErrorResponse

app = FastAPI(
    title="ClaimLens API",
    version="0.1.0",
    responses={422: {"model": ErrorResponse, "description": "Request validation failed"}},
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    # Auth is a bearer token in the Authorization header, never a cookie.
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
    # Lets the frontend read when a 429 can be retried; browsers hide it cross-origin otherwise.
    expose_headers=["Retry-After"],
)
register_exception_handlers(app)
app.include_router(api_router)
