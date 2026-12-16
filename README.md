# PennyWise

PennyWise is a web-first personal finance tracker. The repository is a monorepo with a Next.js
frontend and a Python/FastAPI backend. The backend remains a modular monolith; there are no
finance microservices.

## Repository layout

```text
PennyWise/
├── frontend/       Next.js App Router, TypeScript, Supabase SSR Auth
├── backend/        FastAPI, SQLAlchemy 2.x async, Pydantic, Alembic
├── docs/           Architecture decisions and development notes
├── .env.example    Local backend settings template
└── .gitignore
```

See [docs/architecture.md](docs/architecture.md) for service boundaries, auth/data flow, module
ownership, and the milestone sequence.

For production hosting, see [docs/deployment.md](docs/deployment.md) for the Northflank backend and
Vercel frontend setup.

## Local development on Windows

First create local configuration files and enter your own Supabase values. The shared Supabase
database password that appeared in chat should be reset before connecting. Keep `.env` and
`frontend/.env.local` private; never put a database password or secret key in a `NEXT_PUBLIC_`
variable.

```powershell
Copy-Item .env.example .env
Copy-Item frontend/.env.local.example frontend/.env.local
```

In the first PowerShell terminal:

```powershell
Set-Location backend
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000
```

In a second terminal from the repository root:

```powershell
Set-Location frontend
npm install
npm run dev
```

Frontend: <http://localhost:3000>. Backend health endpoint: <http://127.0.0.1:8000/api/v1/health>.
Authentication, account, category, transaction, and dashboard analytics workflows are implemented.
Budgets and alerts remain future milestones. The API never creates or changes the database schema at
startup; use Alembic for schema changes.
