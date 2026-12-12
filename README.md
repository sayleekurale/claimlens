# ClaimLens

## Quick start (backend)

Requires Docker and [uv](https://docs.astral.sh/uv/).

```bash
cp backend/.env.example backend/.env   # then set JWT_SECRET (openssl rand -hex 32)
docker compose up --build
```

- API: http://localhost:8000/api/v1/health
- OpenAPI docs: http://localhost:8000/docs
- Postgres (pgvector, pg16): `localhost:5433`

The backend container runs `alembic upgrade head` before it starts uvicorn.

## Commands (run from `backend/`)

| Command | Description |
|---------|-------------|
| `uv sync` | Install dependencies, including dev tools |
| `uv run pytest` | Run tests (needs the compose `db` service running) |
| `uv run ruff check . && uv run ruff format --check .` | Lint and format check |
| `uv run alembic revision --autogenerate -m "..."` | New migration from model changes |
| `uv run alembic upgrade head` | Apply migrations to the database in `DATABASE_URL` |

Design decisions are logged in [docs/decisions.md](docs/decisions.md).
