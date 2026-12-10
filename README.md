# WELLORA — Personalized Nutrition & Wellness Management System

WELLORA is a personalized nutrition and wellness application for recording meals, reviewing nutrition totals, and noticing eating patterns. Its insights describe recorded associations; they are not medical advice or claims of causation.

## Project context

This repository began with a DBMS mini-project brief under the name **NutriPulse**, for RV College of Engineering, AI & ML Department. WELLORA now uses the approved PostgreSQL + MongoDB design: MongoDB remains authoritative for authentication, the legacy journal, profile/preferences, analytics and recommendations; PostgreSQL owns configured nutrition goals, the user-scoped food catalog, structured regular meals, new hybrid unplanned meals, exercise logs, body metrics, user-recorded water intake, nutrient alerts, and manually recorded hunger-pattern observations. Each new hybrid unplanned meal has one PostgreSQL meal row and a linked MongoDB detail supplement, coordinated through an idempotent outbox workflow rather than an uncoordinated dual write. Historical MongoDB records have not been migrated. The original project specification remains in [`instruction.md`](instruction.md), and the current implementation is documented below and in [`docs/`](docs/).

## Main features

- Keep a user-scoped meal journal with optional nutrition, eating-cue, hunger, mood, and context details.
- Plan meal ideas by week with owner-scoped entries stored separately from logged meals and nutrition totals.
- Record exercise and body measurements, review five-day nutrient comparisons, and save evidence-backed pattern observations.
- Open the protected `/health` workspace for exercise, body-metric, water-intake, and nutrient-alert records; those controls reuse the existing owner-scoped PostgreSQL APIs.
- Record water amounts in millilitres and review only the intake entries supplied by the user; WELLORA does not infer a hydration target.
- Upload a meal photo for provisional top-three food-class predictions, then select a matching catalog item and confirm a serving before nutrition is logged.
- Summarize recorded nutrition against user-configured goals while preserving missing values as unknown.
- Present explainable pattern observations and practical food suggestions without inferring unsupported preferences.
- Keep profile, goals, dietary preferences, and reminder settings with the authenticated account.
- Complete a resumable health assessment with conservative BMI and maintenance-energy estimates; personalized suggestions stay gated until required profile and safety inputs are complete.
- Review source-separated meal, exercise, body-metric, and goal records on `/reports`; use the browser print dialog to save the current report view as PDF.
- Protect account sessions with HttpOnly JWT cookies and CSRF checks for unsafe requests.

## Technology stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, Recharts, Axios, and lucide-react.
- **Backend:** Node.js, Express 5, and TypeScript.
- **Image classifier:** FastAPI, PyTorch, torchvision, and the existing EfficientNet-B0 197-class model. Classification does not estimate portion sizes or nutrition.
- **Persistence:** PostgreSQL via `pg` and versioned SQL migrations, plus MongoDB through Mongoose. Historical data is not migrated; the hybrid unplanned-meal path uses its transactional outbox for coordinated PostgreSQL/MongoDB synchronization.
- **Authentication:** bcrypt password hashes, short-lived HS256 JWTs in HttpOnly cookies, and CSRF-protected unsafe requests.
- **Typography:** Plus Jakarta Sans Variable.

## Project structure

```text
frontend/src/                 React pages, layout, UI, API client, contexts, and query hooks
backend/app/config/           Validated environment configuration and logging
backend/app/controllers/      HTTP request handlers
backend/app/database/         Independent MongoDB and PostgreSQL connection lifecycles
backend/app/queries/postgres/ PostgreSQL SQL query definitions
backend/app/repositories/     Data access kept separate from HTTP controllers
backend/app/middleware/       Auth, CSRF, validation, security, and error handling
backend/app/models/           User, meal, nutrition, settings, patterns, and feedback models
backend/app/routers/          Health, auth, meals, analytics, settings, and recommendations
backend/app/services/         Persistence, analytics, nutrition, and rule-based recommendations
backend/tests/                Unit, HTTP, and MongoDB integration tests
ai-service/                   Standalone FastAPI food classifier and existing model artifacts
database/migrations/          Version-controlled PostgreSQL up/down migrations
database/mongo/               MongoDB model and index notes
database/postgres/            PostgreSQL schema, views, triggers, and setup notes
docs/                         Setup and API documentation
```

PostgreSQL maps each verified Mongo authentication identity to a unique relational user row without copying password hashes. Settings goals and dashboard goal calculations use PostgreSQL when configured. Meal Log displays legacy MongoDB journal entries, PostgreSQL regular meals, and hybrid unplanned meals in separately labeled sections. Quick Log searches the authenticated PostgreSQL catalog and creates hybrid unplanned meals through the idempotent API/outbox workflow. Meal Planning stores user-entered meal ideas in PostgreSQL `meal_plan_entries`; plans are not meal logs and are excluded from nutrition calculations. Dashboard meal analytics still use MongoDB journal records only; PostgreSQL meal sources are not silently combined into those totals. Exercise, body metric, water-intake, and nutrient-alert panels use PostgreSQL. Water is a separate user-entered observation, not a computed health target. Body-metric height snapshots support BMI history only when height was recorded with that measurement. Dashboard history supports 7/30/90-day, six-month, and bounded custom ranges. The additional-nutrient panel reports PostgreSQL regular-meal snapshots only, labels unknown/user-entered/verified source counts, and excludes MongoDB legacy and hybrid unplanned meals. No licensed comprehensive nutrition dataset is configured yet. Patterns displays MongoDB-derived meal analytics separately from user-entered PostgreSQL observation records. Recommendations, profile, preferences, and recommendation feedback remain MongoDB-backed. The shared Axios client and TanStack Query manage requests; credentials are not stored in browser storage.

## Prerequisites

- Node.js 20 or newer and npm.
- A MongoDB server reachable from the backend.
- PostgreSQL 12 or newer for goals, catalog-backed meal logging, exercise/body/water tracking, nutrient alerts, hunger-pattern records, and relational migrations. Without all `POSTGRES_*` settings, legacy MongoDB-backed features continue to run.

## Local installation and environment setup

Install the backend and frontend dependencies separately. Environment templates contain placeholders and local defaults. Keep actual `.env` files private and out of Git.

### Backend environment

From the repository root:

```sh
cp backend/.env.example backend/.env
```

Set `MONGODB_URI`, `MONGODB_DATABASE`, and a private `JWT_SECRET` of at least 32 characters in `backend/.env`. `BACKEND_HOST`, `BACKEND_PORT`, `APP_ENV`, and `FRONTEND_ORIGIN` have local development defaults. The template also documents logging, token expiry, and authentication rate limits.

To enable PostgreSQL-backed goals, structured meal logging, meal planning, and health tracking, set the complete `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DATABASE`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` group. `POSTGRES_SSL`, pool size, and timeouts have local defaults. A configured PostgreSQL connection is checked at startup; a failure does not stop Mongo-backed APIs, while PostgreSQL-backed requests return an unavailable error. Migrations are never run automatically during server startup.

Create an empty local PostgreSQL database, then run the versioned migrations from `backend/`:

```sh
npm run db:migrate:status
npm run db:migrate
npm run db:migrate:status
```

`npm run db:migrate:down` explicitly rolls back only the latest applied migration. Review its down SQL first and use it only when removing that schema is intended. See [`database/postgres/README.md`](database/postgres/README.md).

### Frontend environment

The default API URL is `http://localhost:8000/api`. If you need a different URL, create `frontend/.env` from its template:

```sh
cp frontend/.env.example frontend/.env
```

Set `VITE_API_BASE_URL` to the API base URL. The root `.env.example` points to the package-specific templates; it is not a place for real credentials.

## Run locally

Start MongoDB first. Then start the backend in one terminal:

```sh
cd backend
npm install
npm run dev
```

Start the frontend in another terminal:

```sh
cd frontend
npm install
npm run dev
```

With the default configuration, Vite runs at `http://localhost:5173` and Express at `http://127.0.0.1:8000`. Check `GET /api/health` and `GET /api/health/db` before registering an account. See the [backend setup guide](docs/backend-setup.md), [local setup guide](docs/WELLORA_SETUP_GUIDE.md), and [API reference](docs/api.md) for details.

To enable photo classification, place the existing model artifacts under `ai-service/models/food_classifier/`, activate the existing Python 3.12 environment, and start the classifier in a separate terminal:

```sh
cd ai-service
source .venv/bin/activate
python run.py
```

The classifier runs at `http://127.0.0.1:8001` by default. In development, Express uses this local base URL when `AI_SERVICE_URL` is omitted; production requires an explicit internal service URL. Start the AI service for recognition requests. The authenticated `POST /api/recognition/predict` route proxies JPEG/PNG bytes to the classifier. Its predictions are provisional; a user must select a matching catalog item and confirm a serving quantity before the existing Quick Log can save nutrition.

## Tests and build checks

Backend tests include unit, HTTP, and MongoDB integration checks. Mongo-backed tests use isolated database names ending in `_test` and clean up only their own test databases. Ensure the test configuration points to a local test MongoDB instance, never production data.

PostgreSQL integration checks require all `POSTGRES_TEST_*` values, an empty database whose name ends in `_test`, and a reachable PostgreSQL server. They skip when those test settings are absent and refuse to run against non-empty public schemas.

```sh
cd backend
npm test
npm run build
```

Frontend TypeScript and production build checks:

```sh
cd frontend
npx tsc -b
npm run build
```

## Development notes

The backend uses Express and TypeScript with the approved PostgreSQL + MongoDB hybrid architecture. When PostgreSQL is configured, registration attempts a password-free PostgreSQL identity mapping; login and session restoration retry if provisioning was deferred. MongoDB remains authoritative for accounts and duplicate-email detection. No deployment is configured by this repository.

Registration and sign-in are separate actions: creating an account does not start an authenticated session. After the account-created confirmation, sign in with the registered email and password. In `development`, Express uses `http://127.0.0.1:8001` for the AI classifier if `AI_SERVICE_URL` is omitted; start the standalone AI service to use image recognition. Production must configure an internal `AI_SERVICE_URL` explicitly.

Production considerations and local setup details are in [`backend/README.md`](backend/README.md), [`docs/backend-setup.md`](docs/backend-setup.md), and [`docs/WELLORA_SETUP_GUIDE.md`](docs/WELLORA_SETUP_GUIDE.md). Current API and database guides are [`docs/WELLORA_API_DOCUMENTATION.md`](docs/WELLORA_API_DOCUMENTATION.md) and [`docs/WELLORA_DATABASE_DOCUMENTATION.md`](docs/WELLORA_DATABASE_DOCUMENTATION.md). Implementation status and verification limits are recorded in [`docs/WELLORA_COMPLETE_PROJECT_AUDIT.md`](docs/WELLORA_COMPLETE_PROJECT_AUDIT.md), [`docs/WELLORA_IMPLEMENTATION_REPORT.md`](docs/WELLORA_IMPLEMENTATION_REPORT.md), and [`docs/WELLORA_TEST_REPORT.md`](docs/WELLORA_TEST_REPORT.md), alongside the [platform expansion status](docs/PNWMS_PLATFORM_EXPANSION_STATUS.md) and [plan](docs/PNWMS_PLATFORM_EXPANSION_PLAN.md).

## Administrator access

WELLORA supports `user` and `admin` roles. Registration always creates a normal user. A new installation can create its first administrator at `/admin/setup` using the backend-only `ADMIN_SETUP_SECRET`; the endpoint is atomically and permanently disabled after successful setup. The existing interactive CLI flow in [`backend/README.md`](backend/README.md) remains available for promoting existing accounts. The admin dashboard is available at `/admin` after an administrator signs in. Admin APIs are protected by server-side role checks and CSRF validation, and the dashboard reports only metrics the configured services actually provide.

## Smart Meal Logger

The `/meals` route hosts the unified logger and dated meal history, with `/quick-log` redirecting to `/meals?mode=unplanned` and `/recognize` redirecting to `/meals?mode=image`. Users can identify food candidates from an image, search the shared/private PostgreSQL catalog, or add manual food names; portions must be user-confirmed. Verified catalog nutrition remains authoritative and cannot be overwritten by an LLM estimate. OpenRouter nutrition analysis is server-side and uses `nvidia/nemotron-3.5-super-vl:free` by default when a server key is configured; estimates are labeled as estimates, micronutrients expand on demand, and unknown values remain null. No key is sent to Vite. See [the Smart Meal Logger API and persistence contract](docs/smart-meal-logger-contract.md).

Saved Smart Meal groups support optimistic revision-checked edit/delete with live meal total recalculation in the edit dialog. The Dashboard integrates Today's Smart Meal intake (calories, protein, carbohydrates, fat, provenance badges against configured goals), 7-day daily nutrition summaries, 7-day meal-type breakdown, and Today's Smart Meal history separately from legacy MongoDB and legacy per-item PostgreSQL totals to prevent double-counting. Unplanned groups synchronize behavioral supplements to MongoDB through a separate revisioned group outbox; the existing one-item verified-catalog Quick Log endpoint remains compatible. Migrations 011 and 012 are additive; they have been verified only in isolated test databases and have not been applied to populated `wellora`. Do not apply either migration to that database without explicit approval.

## Local verification snapshot — 2026-12-07

The configured local application database was read-only verified as PostgreSQL database `wellora`. Migrations `001_relational_core` through `006_nutrition_detail_and_height_snapshots` are applied with matching migration checksums; `007_recalculate_nutrient_alerts`, `008_water_intake_logs`, and `009_meal_plan_entries` remain pending in this database. The MongoDB account collection contained four users; one had a PostgreSQL identity mapping and three did not yet have mappings. No PostgreSQL mapping pointed to a missing MongoDB user, and there were no PostgreSQL password hashes. Both local API health endpoints returned HTTP 200 and reported MongoDB and PostgreSQL connected. These are machine-specific findings, not setup defaults. No migrations or records were changed during this verification. The `/health` browser route remains protected; its authenticated panels and responsive behavior were not visually verified because the available browser session was signed out.

The above database snapshot is dated 2026-12-07 and was not rechecked on 2026-12-08. The 2026-12-08 continuation reran the backend suite on disposable databases, built both applications, and verified the AI service and Express proxy using a generated smoke image; see [`docs/WELLORA_TEST_REPORT.md`](docs/WELLORA_TEST_REPORT.md). A later isolated browser smoke verified the public landing, registration-to-manual-login flow, onboarding completion and estimate display, session restoration, logout, and a protected-route redirect. It exposed and fixed a nested-Mongoose serialization issue that had hidden eligible calorie estimates. PostgreSQL-dependent browser panels and a controlled responsive viewport matrix were not verified. No persistent database was contacted.
