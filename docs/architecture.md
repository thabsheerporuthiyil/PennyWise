# PennyWise architecture

## Repository and runtime shape

PennyWise is a monorepo with a Next.js App Router frontend and a FastAPI modular monolith. The API
owns authentication, validation, finance rules, and database writes. Supabase currently provides
PostgreSQL only; PennyWise owns its credentials and JWT lifecycle.

```text
Browser -- HTTPS + short-lived bearer access token --> Next.js web
   |                                                       |
   | HttpOnly refresh cookie                               | HTTPS / bearer token
   +------------------------> FastAPI API <----------------+
                                  |
                             SQLAlchemy / Alembic
                                  |
                         Supabase PostgreSQL
```

## Authentication boundary

The API hashes passwords with Argon2id, signs short-lived access JWTs, and stores only hashes of
opaque rotating refresh tokens, one-time email OTPs, and password-recovery tokens. Access tokens
include issuer, audience, subject, session ID, token use, issue time, expiry, and a unique ID; the API pins the
accepted signing algorithm and checks the live session on protected requests. Refresh token reuse
revokes its full token family. Email verification gates login, password recovery tokens are
single-use, and password changes revoke all sessions. Refresh tokens are delivered in an HttpOnly,
SameSite cookie; browser clients should keep access tokens in memory and never localStorage.

Email verification and password recovery require SMTP configuration. Configure a unique random
`JWT_SECRET_KEY` of at least 32 bytes, and set `AUTH_COOKIE_SECURE=true` in HTTPS deployments.
Trusted reverse-proxy headers must be configured explicitly before they are used for client IP
rate limiting.

`users.id` is PennyWise's internal UUID and is the owner key for financial data. The nullable
`users.auth_subject` column is retained only for migration compatibility with the prior Supabase Auth
design. Never trust a user ID supplied by the browser. Keep Supabase credentials out of frontend
environment variables; the frontend only needs `PENNYWISE_API_URL`.

## Backend module boundaries

```text
backend/app/
  api/            versioned routes and authentication dependencies
  core/           settings, logging, JWT/password primitives, typed auth errors
  database/       SQLAlchemy models, async sessions, repositories
  integrations/   SMTP and external adapters
  schemas/        request and response contracts
  services/       authentication workflows, rate limiting, finance use cases
  main.py         FastAPI application composition
backend/migrations/ Alembic schema history
backend/tests/     API integration and unit tests
```

Route handlers map HTTP requests to response contracts. Services enforce workflow rules.
Repositories own persistence queries. Schemas validate external input; SQLAlchemy models are not
API responses. Finance queries must always include the authenticated internal owner ID.

## Frontend module boundaries

```text
frontend/src/
  app/          routes, layouts, and page composition
  components/   shared navigation, forms, tables, and finance widgets
  features/     account, transaction, budget, and analytics UI by domain
  lib/api/      FastAPI client utilities
  types/        frontend-only contracts
```

Keep financial calculations in the backend. Use server components for page data and client
components for interactive controls. Registration, sign-in, email OTP verification, and password
reset pages call the API. API contracts are available under `/api/v1/auth`.

## Data and migrations

- PostgreSQL is the source of truth; SQLAlchemy is the application data-access path.
- Alembic owns schema changes. Do not edit an applied migration; add a new revision.
- `0001_create_users` is the pre-release baseline; `0002_custom_auth` adds first-party auth tables.
- Store money as `NUMERIC` and Python `Decimal`, never floats.
- Store timestamps in UTC. Apply a user's timezone only for display and date ranges.
- Financial writes need explicit transaction boundaries and idempotency protection.

## Local development

Copy `.env.example` to `.env`, set the PostgreSQL URL, generate a JWT secret, and configure SMTP
before testing verification or recovery mail. Copy `frontend/.env.local.example` to
`frontend/.env.local`. Use `localhost` for the API host when the web app is also opened at
`localhost` so the refresh cookie remains same-site. Never place database credentials in a
`NEXT_PUBLIC_` variable.

```powershell
Set-Location backend
uv sync --all-groups
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000

# In another terminal from the repository root:
Set-Location frontend
npm install
npm run dev
```

The API runs at `http://127.0.0.1:8000`; the web app runs at `http://localhost:3000`.

## Milestones

1. Monorepo foundation and first-party authentication API.
2. Authentication UI, email verification and password recovery pages, and user settings.
3. Accounts, categories, and transaction API workflows (implemented in migration `0003_finance_core`).
4. Responsive analytics dashboard backed by owner-scoped aggregation (`GET /api/v1/analytics/overview`).
5. Budgets and alerts.
6. Production deployment, security review, backups, and recovery runbook.
