import re
from collections.abc import Iterator

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.api.v1.router import api_router
from app.db.session import get_db
from app.main import app
from app.schemas.common import ErrorResponse


def test_landing_page_is_html_and_links_to_docs_and_source(client: TestClient) -> None:
    response = client.get("/")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    body = response.text
    assert "<title>ClaimLens API</title>" in body
    assert 'href="/docs"' in body
    assert 'href="https://github.com/sayleekurale/claimlens"' in body
    # The status pill reads the health endpoint from the page itself.
    assert "fetch('/api/v1/health'" in body


def test_pages_are_left_out_of_the_openapi_schema(client: TestClient) -> None:
    paths = client.get("/openapi.json").json()["paths"]

    for page in ("/", "/docs", "/swagger", "/redoc"):
        assert page not in paths
    assert all(path.startswith("/api/v1/") for path in paths)


def test_openapi_document_only_describes_the_api(client: TestClient) -> None:
    # The same app without the pages or the doc routes must produce the identical document.
    api_only = FastAPI(
        title="ClaimLens API",
        version="0.1.0",
        responses={422: {"model": ErrorResponse, "description": "Request validation failed"}},
    )
    api_only.include_router(api_router)

    assert client.get("/openapi.json").json() == api_only.openapi()


def test_docs_serves_the_themed_reference_for_the_openapi_document(client: TestClient) -> None:
    response = client.get("/docs")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    body = response.text
    assert "url: '/openapi.json'" in body
    script = re.search(r'<script\s+src="([^"]+)"\s+integrity="(sha384-[A-Za-z0-9+/=]+)"', body)
    assert script is not None
    # A pinned version, never a floating "latest".
    assert re.search(r"@scalar/api-reference@\d+\.\d+\.\d+/", script.group(1))
    assert 'href="/swagger"' in body


def test_swagger_ui_stays_available_as_a_fallback(client: TestClient) -> None:
    response = client.get("/swagger")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert "swagger-ui" in response.text
    assert "/openapi.json" in response.text


def test_pages_do_not_need_the_database() -> None:
    def unreachable_db() -> Iterator[None]:
        raise OperationalError("SELECT 1", {}, Exception("database is down"))
        yield  # pragma: no cover

    app.dependency_overrides[get_db] = unreachable_db
    try:
        with TestClient(app, raise_server_exceptions=False) as client:
            pages = [client.get(path) for path in ("/", "/docs", "/swagger", "/openapi.json")]
            health = client.get("/api/v1/health")
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert [page.status_code for page in pages] == [200, 200, 200, 200]
    # The override really cut the database off: the health check could not answer.
    assert health.status_code != 200


def test_health_endpoint_still_reports_ok(client: TestClient) -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "db": "ok"}
