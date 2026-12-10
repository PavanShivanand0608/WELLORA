# WELLORA local development

## Prerequisites

- Node.js 20 or later and npm.
- MongoDB available at the configured URI.
- PostgreSQL 12 or later if you want to apply the new relational schema migrations.

## Start the API

```sh
cd backend
npm install
cp .env.example .env
```

Set `MONGODB_URI`, `MONGODB_DATABASE`, and a private random `JWT_SECRET` of at least 32 characters in `backend/.env`. `BACKEND_HOST`, `BACKEND_PORT`, `APP_ENV`, and `FRONTEND_ORIGIN` have validated local defaults; the template also lists optional token, logging, and rate-limit settings. To create the first administrator, set `ADMIN_SETUP_SECRET` to a random value of at least 32 characters (for example, generate one with `openssl rand -base64 48`). Keep it in backend environment configuration only, never in frontend code or `.env`; `/admin/setup` becomes permanently unavailable after successful creation. Keep `.env` out of version control. Start the API:

```sh
npm run dev
```

It listens at `http://127.0.0.1:8000`. Check liveness and the real database connection:

```sh
curl -i http://localhost:8000/api/health
curl -i http://localhost:8000/api/health/db
```

The database endpoint returns HTTP 200 only after a MongoDB ping succeeds. Registration and login require the database to be connected.

## PostgreSQL relational features

PostgreSQL is configured independently from MongoDB. To enable its pool, set all five connection values in `backend/.env`: `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DATABASE`, `POSTGRES_USER`, and `POSTGRES_PASSWORD`. `POSTGRES_SSL` defaults to `false` for local development; set it to `true` to require TLS with certificate verification. Pool size and connection timeouts have documented defaults in `backend/.env.example`. If PostgreSQL is not configured, existing Mongo-backed APIs start as before. If it is configured but unreachable, the error is logged without stopping the Mongo-backed application.

Create an empty PostgreSQL database using your local PostgreSQL tooling (for example, `createdb wellora`) and then, from `backend/`, check and apply the migrations:

```sh
npm run db:migrate:status
npm run db:migrate
npm run db:migrate:status
```

Migration SQL lives in `database/migrations/`. Each version has paired `.up.sql` and `.down.sql` files. The runner stores applied names and SHA-256 checksums in `public.wellora_schema_migrations`, takes a PostgreSQL advisory lock, and executes migration batches transactionally. It rejects edited applied migrations and unknown recorded versions. Migration `006_nutrition_detail_and_height_snapshots` adds nullable expanded nutrient fields and source-status metadata to catalog/snapshot rows plus nullable height snapshots to body metrics. Existing rows remain `UNKNOWN`; no values are backfilled or estimated. The API never runs migrations automatically. `npm run db:migrate:down` explicitly rolls back one latest migration; the new down SQL refuses to discard populated new fields and should be reviewed before use.

When PostgreSQL is configured and migrated, Settings uses it for calorie and nutrient goals. Meal Log displays the legacy MongoDB journal, PostgreSQL regular meal records, and hybrid unplanned meal records in separate sections. Quick Log searches the authenticated PostgreSQL catalog and writes a structured event, nutrition snapshot, idempotency record, and outbox event atomically, then synchronizes one MongoDB `unplanned_meals` supplement. The supplement is not separately counted as a meal. The `/meal-plans` page stores intentions in PostgreSQL `meal_plan_entries`; planner entries are not meal records and do not affect nutrition totals. Dashboard meal analytics continue to use MongoDB journal records only for the main summary and trends; the source subtotals are not combined. `GET /api/postgres/nutrition-details` separately reports PostgreSQL regular-meal and linked hybrid-unplanned nutrition values and sync status; it excludes legacy MongoDB meals and legacy-unlinked PostgreSQL rows. Dashboard exercise and body-measurement history, trigger-created nutrient alerts, and user-entered hunger-pattern records are PostgreSQL-backed. Historical MongoDB meals are not migrated. Computed meal analytics, profile/preferences, recommendations, and recommendation feedback remain MongoDB-backed. Hybrid meal edit/delete APIs are not yet available. With PostgreSQL configured, registration attempts to create a password-free relational identity mapping after MongoDB account/settings creation. Login and `/api/auth/me` retry missing mappings. PostgreSQL errors are logged with sanitized metadata and do not invalidate a MongoDB account or session; later authenticated retries use the repository's transaction and unique identity constraint. Existing relational identity rows are not overwritten during reconciliation. First-admin setup can relink an existing same-email PostgreSQL row only when its old Mongo identity no longer exists, preserving its user ID and related history; an identity still present in MongoDB is treated as a conflict. Without PostgreSQL configuration, mapping waits until it is configured and a later login/session restoration or relational API request. See [`../database/postgres/README.md`](../database/postgres/README.md) and [`api.md`](api.md#hybrid-unplanned-meal-creation) for allocation and limitations.

The application starts a single-process outbox poller when PostgreSQL is configured; it stops during graceful shutdown. The worker retries transient Mongo synchronization failures with bounded exponential backoff. For an operational consistency report, run from `backend/`:

```sh
npm run db:reconcile:unplanned -- --report
```

This command is read-only. Repair, retry, and expired idempotency cleanup are explicit mutations and require both `--apply` and `--confirm-database=<configured database name>`; review the target and report before using them.

## Start the frontend

Set `frontend/.env` from `frontend/.env.example`; its API base URL defaults to `http://localhost:8000/api`. The default frontend origin is `http://localhost:5173`, matching `FRONTEND_ORIGIN` in the backend environment.

```sh
cd frontend
npm install
npm run dev
```

The browser receives the JWT only as an HttpOnly cookie. The cookie uses `SameSite=Strict`, and production additionally requires HTTPS and `Secure`. The frontend and API should share the same site in production. Unsafe requests use the CSRF bootstrap endpoint and send the matching token header.

## Password reset

Reset tokens are generated and stored as hashes with a short expiration, and the reset endpoint is available. No mail provider is configured: the API does not send a reset email, and the raw token is never returned from the public forgot-password endpoint.

## Verification commands

```sh
cd backend
npm test
npm run typecheck
npm run build
```

Mongo-backed test suites generate separate, unique database names ending in `_test` and drop only the database they created. They require a local MongoDB service. Never point tests at production data. Rate limiting uses an in-memory store and must be changed to a shared store before horizontal production scaling.

PostgreSQL integration tests are skipped unless the separate `POSTGRES_TEST_HOST`, `POSTGRES_TEST_PORT`, `POSTGRES_TEST_DATABASE`, `POSTGRES_TEST_USER`, and `POSTGRES_TEST_PASSWORD` variables are all supplied. The database name must end in `_test`, and the database must be empty. Tests refuse to run against a database with existing public tables; they only create and remove their own migration-managed schema objects.
