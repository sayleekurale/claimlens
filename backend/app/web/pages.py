"""Static HTML pages: the landing page at / and the themed API reference at /docs.

Both are plain files read once at import. They need no database, no settings and no auth,
and they are left out of the OpenAPI schema so /openapi.json only describes the API.
"""

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import HTMLResponse

_HTML_DIR = Path(__file__).parent / "html"
_LANDING = (_HTML_DIR / "landing.html").read_text(encoding="utf-8")
_DOCS = (_HTML_DIR / "docs.html").read_text(encoding="utf-8")

router = APIRouter(include_in_schema=False)


@router.get("/", response_class=HTMLResponse)
def landing() -> HTMLResponse:
    return HTMLResponse(_LANDING)


@router.get("/docs", response_class=HTMLResponse)
def docs() -> HTMLResponse:
    return HTMLResponse(_DOCS)
