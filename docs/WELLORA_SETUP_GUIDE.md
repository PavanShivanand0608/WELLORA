# WELLORA Local Setup Guide

This guide starts the existing source tree locally. It does not deploy the application. Use private ignored `.env` files; never paste credentials into documentation or chat.

## Prerequisites

- Node.js 20+ and npm.
- MongoDB reachable from the backend.
- PostgreSQL 12+ for relational routes; this is optional for Mongo-backed authentication and legacy features, but required by catalog/structured meal and health tracking features.
- Python 3.12 and the existing `ai-service/.venv` plus model artifacts for image classification.

## Configure backend

```sh
cp backend/.env.example backend/.env
```

Set local `MONGODB_URI`, `MONGODB_DATABASE`, and a private random `JWT_SECRET` (32+ characters) in the ignored `backend/.env`. To enable PostgreSQL, configure the complete `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DATABASE`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` group. Do not configure `POSTGRES_TEST_*` to point at the application database.

The application defaults to Express at `127.0.0.1:8000`, frontend origin `http://localhost:5173`, and optional classifier URL `http://127.0.0.1:8001`. Inspect only sanitized health responses:

```sh
curl -i http://127.0.0.1:8000/api/health
curl -i http://127.0.0.1:8000/api/health/db
```

## Configure and migrate PostgreSQL

Create the intended empty local development database using local PostgreSQL administration tools. Verify the target name before migration. From `backend/`:

```sh
npm install
npm run db:migrate:status
npm run db:migrate
npm run db:migrate:status
npm run dev
```

Do not run schema tests against the application database. PostgreSQL tests require a separately created empty `_test` database and all `POSTGRES_TEST_*` settings. See [`WELLORA_DATABASE_DOCUMENTATION.md`](./WELLORA_DATABASE_DOCUMENTATION.md).

## Configure frontend

`frontend/.env.example` documents `VITE_API_BASE_URL` and its local default. Create a private `frontend/.env` only if the default backend URL differs. In another terminal:

```sh
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The browser should use HttpOnly cookies and the CSRF bootstrap; do not store access tokens in browser storage.

## Optional food classification service

Model artifacts are not source-code dependencies and should not be committed. With the model files already placed in `ai-service/models/food_classifier/`:

```sh
cd ai-service
source .venv/bin/activate
python -m pip install -r requirements-inference.txt
python run.py
```

The FastAPI service defaults to `http://127.0.0.1:8001`; check `/health`. In development, Express uses this local URL when `AI_SERVICE_URL` is omitted. In production, configure the internal service URL explicitly. Classification returns labels and confidence only. It does not infer portion size or nutrition. Start the AI service for recognition requests; otherwise the API returns an unavailable-service error.

## Verification commands

```sh
cd backend
npm test
npm run typecheck
npm run build
cd ../frontend
npx tsc -b
npm run build
npm run lint
```

Mongo integration tests use their own uniquely named `_test` databases. PostgreSQL schema tests are skipped unless isolated `POSTGRES_TEST_*` settings are supplied; never point them at a database containing user or development data. For tested status and caveats, see [`WELLORA_TEST_REPORT.md`](./WELLORA_TEST_REPORT.md).

## Current integration limits

See [`WELLORA_IMPLEMENTATION_REPORT.md`](./WELLORA_IMPLEMENTATION_REPORT.md). On 2026-12-07, the configured local backend connected to the `wellora` application database; migrations 001–006 were applied and 007–009 were pending. Both API health endpoints reported healthy dependencies. The protected health-tracking page still requires an authenticated browser session for visual and workflow verification. Password reset email delivery has no provider. The AI classifier is closed-set and has no calibrated non-food detector or portion estimator. Local migration state can change; always run the read-only status command against a verified target before applying migrations.
