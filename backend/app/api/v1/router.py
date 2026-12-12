from fastapi import APIRouter

from app.api.v1 import analytics, assistant, auth, claims, health, policies

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(policies.router)
api_router.include_router(claims.router)
api_router.include_router(analytics.router)
api_router.include_router(assistant.router)
