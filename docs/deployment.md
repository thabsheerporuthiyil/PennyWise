# Deploy PennyWise with Northflank and Vercel

This repository can deploy as two services from the same GitHub repository:

- Northflank builds the FastAPI backend from `backend/Dockerfile`.
- Vercel builds the Next.js frontend from the `frontend` directory.
- Keep the existing PostgreSQL database provider, or configure a Northflank PostgreSQL addon.

## Northflank backend

Create a deployment service from the repository and branch you want to release. Configure:

- Build type: Dockerfile
- Build context: `/`
- Dockerfile path: `/backend/Dockerfile`
- Public HTTP port: container port `8000` (the container also honors Northflank's `PORT` variable)
- Health check path: `/api/v1/health`

Set these runtime variables in the Northflank service. Keep secrets in Northflank's secret
management; do not add their values to this repository.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL URL. The settings convert `postgresql://` to the async SQLAlchemy driver format. |
| `JWT_SECRET_KEY` | Unique random secret of at least 32 bytes. |
| `AUTH_COOKIE_SECURE` | `true` |
| `PUBLIC_APP_URL` | Vercel production URL, for example `https://pennywise.vercel.app`. |
| `CORS_ORIGINS` | JSON array containing the frontend origin, e.g. `["https://pennywise.vercel.app"]`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL` | Configure together using your email provider if registration verification and password recovery emails are needed. |

The repository currently uses Supabase PostgreSQL. You can use its connection string as
`DATABASE_URL`; use a password with URL-reserved characters percent-encoded. If you instead add a
Northflank PostgreSQL database, link its non-admin connection URI to the API service as a runtime
secret. Keep database backups enabled and confirm you can restore them before storing important
financial records.

Run Alembic migrations once against the production database before first use. In Northflank, create
a job using the same repository and Docker build, with command:

```sh
uv run --no-sync alembic upgrade head
```

Give the job the same `DATABASE_URL`. For later releases that change the schema, run the migration
job successfully before deploying code that depends on that schema.

## Vercel frontend

Import the same repository as a Vercel project and set **Root Directory** to `frontend`. Keep the
detected Next.js framework and default build command/output settings. Add this project environment
variable for Production (and Preview if preview deployments should use the same API):

| Variable | Value |
| --- | --- |
| `PENNYWISE_API_PROXY_TARGET` | Northflank backend's public HTTPS origin, without a trailing slash, e.g. `https://<your-backend-host>`. |

The existing `frontend/next.config.ts` rewrites `/api/v1/...` through this target. The browser then
talks to the Vercel origin, which keeps the HttpOnly refresh cookie on the same site. After adding or
changing the variable, redeploy the Vercel project.

Use the exact Vercel production URL in Northflank's `PUBLIC_APP_URL` and `CORS_ORIGINS`. If you add a
custom domain, update those values to include the custom origin and redeploy the backend. Preview
deployments use different origins; add them to CORS only if the browser will call the API directly
from those origins. The configured Next.js rewrite itself is same-origin from the browser.

## Release checklist

1. Push these files and the application code to GitHub.
2. Deploy the Northflank backend and check `https://<backend-host>/api/v1/health`.
3. Run `uv run alembic upgrade head` as a Northflank job against the configured database.
4. Set `PENNYWISE_API_PROXY_TARGET` in Vercel and deploy the `frontend` root.
5. Test registration, verification email delivery, sign-in, refresh after reload, and password reset.
6. Review Northflank logs and Vercel deployment logs; verify database backups and recovery.

Generate a JWT secret locally with:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Never commit `.env` or put database credentials, SMTP credentials, or the JWT secret in a
`NEXT_PUBLIC_` frontend variable.
