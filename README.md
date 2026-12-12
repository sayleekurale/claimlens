# ClaimLens

ClaimLens is an insurance claims analytics and policy Q&A platform. It has a FastAPI backend on
PostgreSQL with pgvector, a React dashboard for staff, and a retrieval-augmented policy assistant
that answers questions only from policy documents and cites the passages it used. The data is
not real customer data. Insured people come from a public insurance dataset (Kaggle's "Medical
Cost Personal Datasets"), the claims are generated, and the four policy documents belong to a
fictional insurer, Northwind Assurance.

**Live demo:** [claimlens-beta-two.vercel.app](https://claimlens-beta-two.vercel.app) ·
**API docs:** [claimlens-o0e4.onrender.com/docs](https://claimlens-o0e4.onrender.com/docs)

> The API runs on a free instance that sleeps when idle, so the first request after a quiet spell
> can take about a minute.

## Try it

Sign in to the live demo with the read-only demo account (the login page has a button that fills
it in):

| Email | Password |
|---|---|
| `demo.viewer@example.com` | `ClaimLens-Demo-2026` |

It can browse the analytics dashboard and ask the policy assistant, but it cannot create, change
or delete anything, and it cannot open individual policies or claims.

## Screenshots

![Claims dashboard with monthly trends and the smoker comparison](docs/images/dashboard.png)
*Staff dashboard: monthly claim totals with a 3-month rolling average, claims by region and
smoker status.*

![Regression card showing R² 0.749 and the smoker coefficient](docs/images/regression.png)
*Regression insight: what drives annual charges, refitted from the insured-person data on every
request.*

![Policy assistant answering a motor policy question with a cited source](docs/images/assistant.png)
*Policy assistant: a grounded answer whose [1] marker links to the excerpt it came from.*

## Architecture

```mermaid
flowchart LR
    U[Browser] -- "loads the app" --> V["React frontend<br/>(Vercel)"]
    U -- "API calls: JSON + bearer token" --> A["FastAPI<br/>(Render)"]
    A -- "SQL + vector search" --> D[("Neon Postgres<br/>+ pgvector")]
    A -- "embeddings and answers" --> G["Google Gemini API"]
```

- **React frontend (Vercel):** Vite, React, TypeScript and Tailwind. It is static files only;
  the browser calls the API directly, and CORS allows only the frontend's origin.
- **FastAPI (Render):** authentication, claims and policy APIs, analytics, and the policy
  assistant. Sync SQLAlchemy 2.0 with Alembic migrations.
- **Neon Postgres + pgvector:** all application data, plus the policy chunks and their
  768-dimension embeddings for similarity search.
- **Google Gemini:** `gemini-embedding-001` embeds documents and questions;
  `gemini-3.5-flash-lite` writes the answers.

## What it does

**Data and API**
- 1,337 insured people from the public dataset (1,338 rows, one exact duplicate dropped), with
  their policies, and 2,953 generated claims. The generator is seeded per person, so it gives the
  same claims every time.
- Three roles:
  - Customers see and file only their own policies and claims.
  - Analysts triage claims.
  - Admins record the decisions.
- Every error uses one JSON shape, `{"error": {"code", "message"}}`.
- Tests: 223 backend (pytest, against real Postgres) and 46 frontend (Vitest).

**Analytics** (staff only)
- Six endpoints: claims by region, age band, BMI category and smoker status, monthly trends,
  and a regression insight.
- Shares, month-over-month changes and rolling averages are computed in SQL. The regression is
  ordinary least squares in Pandas and statsmodels.
- On the seed data the model explains 74.9% of the variation in annual charges (R² 0.749).
  Holding age, BMI and region equal, a smoker costs $23,851 more a year. In raw averages smokers
  cost 3.80 times as much as non-smokers ($32,050 vs $8,441).
- The dashboard draws every chart with Recharts, and each chart has a table view of the same
  numbers.

**Policy assistant**
- 4 fictional policy documents (health, motor, home, term life) are split into 80 chunks,
  embedded and stored in pgvector.
- A question is embedded, the 5 closest chunks are retrieved, and the model answers only from
  them, citing each claim as `[1]`, `[2]`.
- If nothing in the documents is close enough, the assistant refuses without calling the model.
  If the documents don't contain the answer, the model is told to refuse as well.
- Evaluation ([docs/eval-results.md](docs/eval-results.md)): 10/10 questions passed. Retrieval
  found the right document for 8/8 answerable questions, 8/8 answers held every expected fact,
  and both unanswerable questions were refused (2/2), with no false refusals.
- **What the eval does not prove:** it is 10 questions, from one run on 2026-12-12, against 4
  short documents. It is a regression check for this corpus, not a measure of accuracy on real
  policies or on questions phrased very differently.

## Engineering highlights

- **Auth:**
  - Argon2id password hashes and 15-minute JWT access tokens.
  - Opaque refresh tokens rotate on every use, in one atomic statement, and are stored only as
    SHA-256 hashes.
  - Role-based access keeps 401 (no valid credentials) apart from 403 (wrong role).
- **Rate limiting that protects the provider quota:**
  - The assistant allows 10 questions per user per hour and 150 per day across everyone,
    stored in Postgres so the limits survive restarts and multiple instances.
  - A transaction-level advisory lock makes the check-and-record race-free. A test fires 12
    simultaneous requests at a limit of 3: exactly 3 get through, and 11 did before the lock.
- **Grounded-answer guardrail with a measured threshold:**
  - The cut-off is 0.60 cosine similarity, chosen on a calibration set kept apart from the eval
    questions.
  - In that set, answerable questions scored at least 0.661 and off-topic ones at most 0.557.
- **CI (GitHub Actions):** a backend job and a frontend job run in parallel.
  - Backend: migrations on a real Postgres, a model-drift check, tests, lint and format.
  - Frontend: type-check, lint, tests and build.
- **Idempotent setup:**
  - Seeding skips rows that already exist.
  - Ingestion compares SHA-256 file hashes and skips unchanged PDFs.

## Known limitations

- **Synthetic claims and fictional policies.** The claim amounts and dates are generated, and
  the policy documents describe a made-up insurer. Nothing here is insurance advice.
- **Free tiers:**
  - The API sleeps when idle, so the first request after a quiet spell can take about a minute.
  - The Gemini free quota is small, so the assistant may refuse with a retry time when the
    daily cap is reached.
- **Registration is open.** Anyone can create a customer account. The assistant's global daily
  cap is there because per-user limits alone can be bypassed with many accounts.
- **Tokens are kept in `localStorage`**, not in an `httpOnly` cookie. That is a deliberate
  trade-off for a demo with synthetic data: see
  [the decision note](docs/decisions.md#2026-12-12-analytics-dashboard-frontend).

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

## Dashboard (frontend)

A React frontend with two pages: a staff-only analytics dashboard and a policy assistant for every
signed-in user. It needs Node 22.12 or later (Vitest's minimum) and the backend running (see
above).

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

- Sign in with a seeded account (see "Seed data" below).
  - Admins, analysts and the demo viewer land on the dashboard and have header links to both
    pages.
  - Customers land on the assistant and cannot open the dashboard. The browser sends no
    analytics requests for them, and the API would refuse them anyway.
- **Assistant page** (`/assistant`) asks `POST /api/v1/assistant/ask` (see "AI policy assistant"
  below).
  - Type a question of 3 to 500 characters, or pick an example. Send it with the button or
    Ctrl/⌘+Enter.
  - Each answer shows its `[1]`, `[2]` markers linked to a numbered list of sources: document,
    page and an excerpt you can expand.
  - Questions the documents don't cover get a plain "couldn't find that" note with no sources.
  - Over the rate limit, the page says when to try again. A 503 offers a retry.
  - Questions and answers stay only in the page's memory; reloading clears them.
- The API address comes from `VITE_API_BASE_URL` and defaults to `http://localhost:8000`. To
  point elsewhere, copy `frontend/.env.example` to `frontend/.env.local` and edit it.
- The backend must allow the dashboard's origin in `ALLOWED_ORIGINS`. The default allows
  `http://localhost:5173`.

| Command (run from `frontend/`) | Description |
|---------|-------------|
| `npm run dev` | Dev server with hot reload |
| `npm run typecheck` | TypeScript check (`tsc -b`) |
| `npm run lint` | Lint (oxlint) |
| `npm test` | Unit tests (Vitest) |
| `npm run build` | Type-check and build to `frontend/dist/` |

## Commands (run from `backend/`)

| Command | Description |
|---------|-------------|
| `uv sync` | Install dependencies, including dev tools |
| `uv run pytest` | Run tests (needs the compose `db` service running) |
| `uv run ruff check . && uv run ruff format --check .` | Lint and format check |
| `uv run alembic revision --autogenerate -m "..."` | New migration from model changes |
| `uv run alembic upgrade head` | Apply migrations to the database in `DATABASE_URL` |
| `uv run alembic check` | Fail if models and migrations have drifted (CI runs this) |
| `uv run python -m scripts.seed_data` | Load the insurance dataset and synthetic claims (idempotent) |

## Seed data (local development)

Load the 1337-row insurance dataset as customers, insured persons and policies, plus about
3000 synthetic claims and four staff accounts. Set `SEED_DEMO_PASSWORD` to also create the
read-only demo account, `demo.viewer@example.com` (role `viewer`):

```bash
cd backend
SEED_DEMO_PASSWORD='ClaimLens-Demo-2026' uv run python -m scripts.seed_data
```

It is safe to run again: rows already seeded are skipped, and an existing demo account is left
unchanged. The formulas and distributions are in
[docs/decisions.md](docs/decisions.md) ("Seed data").

> **Seed passwords: local development only. Never reuse them for a real account.**
>
> | Accounts | Password |
> |---|---|
> | Seed customers (`<first>.<last>.<nnnn>@example.com`, e.g. from `SELECT email FROM users`) | `seed-customer-pass` |
> | Seed staff: `seed.admin1@example.com`, `seed.admin2@example.com` (admin), `seed.analyst1@example.com`, `seed.analyst2@example.com` (analyst) | `seed-staff-password` |
>
> These defaults only work against a local database. For any other host (Neon included) the
> script needs `--allow-remote`, and it refuses to run unless you choose new passwords through
> `SEED_CUSTOMER_PASSWORD` and `SEED_STAFF_PASSWORD`. The defaults are published here, so they
> must never protect accounts on a shared database:
>
> ```bash
> SEED_CUSTOMER_PASSWORD='…' SEED_STAFF_PASSWORD='…' DATABASE_URL='<neon url>' \
>   uv run python -m scripts.seed_data --allow-remote
> ```
>
> The demo password is the one exception: it is public on purpose, because the account can
> change nothing. It has no default; the demo account exists only where `SEED_DEMO_PASSWORD` is
> set, and it must match the password shown on the login page (`frontend/src/demo.ts`).

## AI policy assistant

`POST /api/v1/assistant/ask` answers questions about four fictional sample policies from a
fictional insurer, Northwind Assurance (health, motor, home, term life). It answers only from
those documents and cites the excerpts it used. Any signed-in user can call it.

```bash
curl -s -X POST localhost:8000/api/v1/assistant/ask \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"question": "How long is the waiting period for pre-existing conditions?"}'
```

The response is `{answer, grounded, citations: [{document_title, page_number, excerpt, score}]}`.
When the documents don't cover the question, `grounded` is `false` and `citations` is empty.
Without a Gemini key the rest of the API works, and this endpoint returns 503.

To protect the free-tier Gemini quota, questions are rate limited:
- at most **10 per user per rolling hour**;
- at most **150 per UTC day across all users** (registration is open, so the shared cap matters).

Over either limit the response is `429` with a `Retry-After` header in seconds. Requests rejected
with 401 or 422 don't count; a request that reaches the provider counts even if the provider then
fails. Change the limits with `ASSISTANT_USER_LIMIT`, `ASSISTANT_USER_WINDOW_SECONDS` and
`ASSISTANT_DAILY_LIMIT`. Set the daily cap from the real limit on the AI Studio rate-limits page;
the reasoning is in [docs/decisions.md](docs/decisions.md) ("Rate limits on the policy
assistant").

Set it up locally (run from `backend/`):

1. Put a Google Gemini API key in `backend/.env` as `GEMINI_API_KEY=…`. That file is
   git-ignored; never commit a key. On Render, set it as an environment variable.
2. `uv run alembic upgrade head` creates the `documents`, `document_chunks` and
   `assistant_requests` tables.
3. `uv run python -m scripts.ingest_policies` extracts, chunks, embeds and stores the PDFs in
   `data/policies/`. Running it again skips unchanged files; `--force` re-ingests everything.
4. `uv run python -m scripts.eval_assistant` runs the 10 evaluation questions against the real
   API. The latest results are in [docs/eval-results.md](docs/eval-results.md).

The PDFs are generated from the Markdown sources next to them with
`uv run python -m scripts.build_policy_pdfs`. Models, chunking, the similarity threshold and the
guardrails are explained in [docs/decisions.md](docs/decisions.md) ("AI policy assistant").

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request to `main`:

1. It starts a `pgvector/pgvector:pg16` Postgres service.
2. It applies the migrations (`alembic upgrade head`) and checks the models match them
   (`alembic check`).
3. It runs `pytest`, then `ruff check` and `ruff format --check`.

It needs no repository secrets: the job generates a throwaway `JWT_SECRET` for each run.

## Deploying (Render + Neon)

The backend runs as a Docker web service on Render, with Postgres on Neon. The container already
does everything needed at start-up: it applies migrations, then serves on the port Render gives
it. There is no deploy script and no Render config file; set it up once in the two dashboards.
The reasoning is in [docs/decisions.md](docs/decisions.md).

### 1. Create the database on Neon

1. Create a Neon project on **Postgres 16** (the version CI and compose use) and note its
   database name.
2. In the project's **Connect** dialog, turn **connection pooling off** and copy the
   connection string. It looks like
   `postgresql://<user>:<password>@ep-<name>.<region>.aws.neon.tech/<db>?sslmode=require&channel_binding=require`.
   - Use the direct string (no `-pooler` in the host): the app runs migrations through it and
     keeps its own connection pool.
   - It must contain `sslmode=require`. If it does not, append `?sslmode=require` (or
     `&sslmode=require` if the string already has a `?`).
   - Paste it as is: the app accepts `postgresql://` and selects the psycopg driver itself.

You do not need to create tables or enable `vector`: the first deploy's migrations do both.

### 2. Create the web service on Render

1. **New → Web Service**, connect this GitHub repository, branch `main`.
2. **Language:** Docker. **Root Directory:** `backend`, so the Dockerfile and build context are
   `backend/`.
3. **Docker Command:** leave empty, so Render runs the image's `CMD`:
   ```sh
   sh -c 'alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"'
   ```
4. **Health Check Path:** `/api/v1/health`.
5. **Environment variables:**

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | The Neon connection string from step 1 |
   | `JWT_SECRET` | Output of `openssl rand -hex 32`, generated just for production |
   | `ALLOWED_ORIGINS` | Your frontend's origin(s), comma-separated, e.g. `https://claimlens.example.com` (no trailing slash) |
   | `ENV` | `production` |

   Do not set `PORT`: Render provides it. Keep `JWT_SECRET` only in Render. Rotating it
   invalidates outstanding access tokens (at most 15 minutes old); clients recover by calling
   `/auth/refresh`, since refresh tokens do not depend on it.
6. Create the service. The first deploy builds the image, runs the migrations against Neon, and
   goes live once the health check passes.

### 3. Check the deploy

```bash
curl -s https://<your-service>.onrender.com/api/v1/health   # {"status":"ok","db":"ok"}
```

- If the deploy fails, open the service's **Logs** on Render.
  - A failed migration or a bad `DATABASE_URL` stops the container before uvicorn starts.
  - An invalid `ALLOWED_ORIGINS` or a short `JWT_SECRET` fails settings validation at start-up,
    and the log names the variable.
- Admin and analyst accounts are seeded in SQL, as described in
  [docs/decisions.md](docs/decisions.md). Against Neon, use its SQL Editor instead of
  `docker compose exec db psql`.

### Things to know

- **Migrations run on every start.** That is safe for a single instance. Before scaling to two or
  more, move `alembic upgrade head` to Render's Pre-Deploy Command, so instances do not migrate
  at the same time.
- **Old and new code overlap during a deploy.** Render keeps the previous version serving until
  the new one is healthy, so the old code briefly runs against the new schema. Write migrations
  that the previous release can live with.
- **Locally nothing changes:** `docker compose up` still serves on http://localhost:8000.

Design decisions are logged in [docs/decisions.md](docs/decisions.md).
