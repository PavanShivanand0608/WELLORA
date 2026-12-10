# WELLORA API

The API uses Node.js, Express 5, and TypeScript. MongoDB/Mongoose remains authoritative for authentication, profile and food preferences, the legacy meal journal, analytics meal history, recommendations, and unplanned-meal detail/NLP metadata. PostgreSQL stores configured nutrition goals, the user-scoped food catalog, new catalog-backed regular meal logs, exercise logs, body metrics, nutrient alerts, and explicitly user-recorded hunger-pattern observations. The backend-only `POST /api/meals/unplanned` path now commits a structured unplanned meal, nutrition snapshot, idempotency ledger, and outbox event in one PostgreSQL transaction, then synchronizes an idempotent MongoDB `unplanned_meals` supplement. Existing MongoDB journal routes and frontend Quick Log behavior remain unchanged; historical documents are not migrated or merged. See [`docs/api.md`](../docs/api.md), [`docs/backend-setup.md`](../docs/backend-setup.md), and [`database/postgres/README.md`](../database/postgres/README.md).

## Requirements and local setup

- Node.js 20 or later and npm.
- A reachable MongoDB server.
- PostgreSQL 12 or later when using the relational migrations.

```sh
cd backend
npm install
cp .env.example .env
```

Set a private random `JWT_SECRET` with at least 32 characters in `backend/.env`. Keep `.env` out of version control. To bootstrap a new installation through `/admin/setup`, also set a private `ADMIN_SETUP_SECRET` with at least 32 characters (for example, generate one with `openssl rand -base64 48`). Keep this setup secret in backend environment configuration only; never put it in `frontend/.env` or source code. The endpoint permanently closes after the first administrator is created. The defaults are MongoDB at `mongodb://127.0.0.1:27017`, database `wellora`, API host `127.0.0.1`, port `8000`, and frontend origin `http://localhost:5173`.

MongoDB is required for API startup. The backend completes its initial MongoDB connection before opening the HTTP listener; if MongoDB is unreachable, startup exits with a sanitized error instead of accepting requests. If MongoDB disconnects after startup, `/api/health/db` reports degraded status and non-health API routes return `503` until Mongoose reconnects. Connection logs include only the database name and sanitized error metadata, never the URI or credentials.

The `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DATABASE`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` values are optional as a group. Configure all five to enable the independent pool; otherwise PostgreSQL remains disabled. When configured, the backend probes PostgreSQL independently and closes its pool during graceful shutdown. If PostgreSQL is unavailable, the process logs a sanitized error and keeps Mongo-backed features running. No migrations run automatically at startup.

After creating an empty local PostgreSQL database and setting its environment values, run migrations explicitly:

```sh
npm run db:migrate:status
npm run db:migrate
npm run db:migrate:status
```

`npm run db:migrate:down` applies the down migration for only the latest recorded version. It can remove the schema objects created by that migration; review the SQL and use rollback only when intended. Applied migration files are checksum-verified and must not be edited; add a new version instead.

```sh
npm run dev
```

Verify `GET /api/health` and `GET /api/health/db`. The database health endpoint returns success only after a real MongoDB ping.

In another terminal, set `frontend/.env` from `frontend/.env.example` and run `cd frontend && npm install && npm run dev`. The frontend API base defaults to `http://localhost:8000/api`.

## Commands

```sh
npm run dev       # TypeScript watch server
npm run build     # Compile backend TypeScript
npm start         # Run compiled server
npm run typecheck # Type-check without emitting files
npm test          # Unit, HTTP, and MongoDB integration tests
npm run db:migrate:status # Show PostgreSQL migration state
npm run db:migrate       # Apply pending PostgreSQL migrations
npm run db:migrate:down  # Roll back the latest PostgreSQL migration
npm run db:reconcile:unplanned -- --report # Read-only hybrid meal consistency report
```

Mongo-backed suites use separate, unique database names ending in `_test`. Each suite drops only the test database it created. The suite requires a local MongoDB service and must never use production data. PostgreSQL integration tests run only when all `POSTGRES_TEST_*` variables are explicitly set; the named database must match the approved isolated test database, end in `_test`, and have an empty `public` schema. Tests remove only synthetic records and migration-managed schema in that dedicated database.

## Architecture

```text
app/
  app.ts                 Express composition and middleware order
  server.ts              Validated environment, startup, graceful shutdown
  config/                Environment and structured logging
  controllers/           Health, auth, Mongo/PostgreSQL meal, analytics, settings, and recognition handlers
  database/              Independent MongoDB/PostgreSQL connections and migration runner
  queries/postgres/      SQL statement definitions
  repositories/postgres/ Parameterized PostgreSQL access outside controllers
  middleware/            CSRF, authentication, validation, and errors
  models/                User-scoped Mongoose models
  routers/               Health, auth, meals, analytics, settings, recommendations, and recognition APIs
  services/              Auth, identity mapping, nutrition, analytics, settings, recommendations
  utils/                 Cookie helpers, errors, password policy
  validators/            Zod request schemas
tests/                   Unit, HTTP composition, and isolated MongoDB integration checks
../database/migrations/  Versioned PostgreSQL up/down SQL files
```

User-owned endpoints derive identity from the verified access-cookie token. When PostgreSQL is configured, registration attempts to map its MongoDB user to one PostgreSQL `users` row through the unique `mongo_user_id`; login and `/api/auth/me` retry if that mapping was deferred. Reconciliation is transactional and idempotent, never copies a password hash, and leaves existing PostgreSQL identity data unchanged. PostgreSQL errors do not roll back the authoritative Mongo account or prevent sign-in; a later authenticated attempt retries. PostgreSQL goal and meal queries use the mapped internal user key, never a client-supplied user ID. Optional goals remain `NULL` when unset, and PostgreSQL meal nutrition is snapshotted from the selected catalog item. The legacy `/api/meals` routes remain Mongo-backed. Quick Log uses `POST /api/meals/unplanned` for hybrid persistence; `GET /api/meals/unplanned` returns the owner's canonical PostgreSQL meal rows and sync state. The Mongo supplement is not returned as a second meal. Hybrid edit/delete operations are not exposed yet.

When PostgreSQL is configured, one outbox poller starts with the API and stops during graceful shutdown. It claims events with `FOR UPDATE SKIP LOCKED`, releases the SQL transaction before MongoDB I/O, performs idempotent owner/link-checked supplement writes, and retries transient failures with bounded exponential backoff. Terminal failures are retained for operator repair. Reconciliation is read-only by default; every mutating mode requires both `--apply` and `--confirm-database=<configured database name>`. Review the target before performing repair or cleanup.

## Browser security and production limits

- The access JWT expires after `JWT_ACCESS_TOKEN_EXPIRE_MINUTES` (15 minutes by default), lives only in an HttpOnly `SameSite=Strict` cookie, and is never returned in JSON or stored by frontend JavaScript.
- Unsafe requests require an HMAC-signed, HttpOnly CSRF cookie and matching `X-CSRF-Token` header. The JavaScript token copy stays in memory. Authentication responses are marked `no-store`.
- Production cookies require HTTPS and `Secure`; deploy the browser and API on the same site for `SameSite=Strict`.
- Logout clears the browser cookie. There is no server-side JWT revocation list, so a copied stateless token remains valid until expiry.
- Authentication rate limits use an in-memory per-process store. Use a shared store for horizontally scaled production services.
- Password reset tokens are random, hashed in MongoDB, single-use, and expiring. No email provider is configured, so the API does not send reset email.
- Production startup disables automatic index creation. Apply a reviewed index migration before deploying a new production database.

See [local setup](../docs/backend-setup.md), the [API reference](../docs/api.md), and the [MongoDB schema notes](../database/mongo/README.md).

## Smart Meal Logger and nutrition analysis

The unified `/meals` page supports image-classifier candidates, PostgreSQL catalog search, and manual food entry. The classifier returns provisional labels only. Portions are confirmed by the user. Nutrition analysis uses verified catalog values when available; otherwise an optional OpenRouter request may provide explicitly estimated values. The API key is server-side only and must never be prefixed with `VITE_`.

Optional settings in the ignored local `.env`:

```dotenv
OPENROUTER_API_KEY=your_server_side_key
OPENROUTER_MODEL=nvidia/nemotron-3.5-super-vl:free
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
OPENROUTER_TIMEOUT_MS=20000
NUTRITION_ANALYSIS_RATE_LIMIT_WINDOW_MS=900000
NUTRITION_ANALYSIS_RATE_LIMIT_MAX=3
```

The model defaults to `nvidia/nemotron-3.5-super-vl:free`; `OPENROUTER_MODEL` can select another configured model explicitly. The provider request disables provider fallback, so it will not silently route to a paid model. If the free model is unavailable, the API returns a clear error and catalog/manual logging remains available. Verified catalog nutrition cannot be overwritten by an LLM estimate (`409 VERIFIED_CATALOG_PRECEDENCE`). The service handles HTTP 401/402/404/429/5xx (bounded single retry), timeouts, network failures, empty responses, embedded provider errors, and optional fenced JSON before strict schema validation. The key is server-only. See [Smart Meal Logger contract](../docs/smart-meal-logger-contract.md).

Migrations 011 and 012 are required for saved Smart Meal groups, estimate provenance, revision-checked group edit/delete and linked MongoDB supplement synchronization. They have been exercised only in isolated tests for this phase and have not been applied to populated `wellora`. Apply them only after explicit approval and to the intended environment. Migration 012 rollback is guarded after lifecycle/outbox activity. Legacy `POST /api/meals/unplanned` remains backward compatible; the Smart Meal group path uses its own group outbox and Mongo supplement.
# Administrator access

PNWMS accounts have `user` or `admin` roles. New registrations are always `user`; profile and settings APIs reject role fields. Every authenticated request reloads the current role and account status from MongoDB, so a disabled account or a changed role takes effect without waiting for the JWT to expire. Admin API requests also require CSRF validation for writes.

Create the first administrator at `/admin/setup` using the server-side `ADMIN_SETUP_SECRET`, then sign in at `/admin/login`. Setup requires no pre-created account and is permanently disabled after one administrator is created. The existing CLI remains available to promote an active registered account:

```sh
npm run admin:promote -- registered.user@example.com
```

The command connects using `backend/.env`, finds the exact normalized account email, and asks the operator to type `PROMOTE registered.user@example.com TO ADMIN`. It does not create an account, set a password, or demote an existing administrator. Do not run this command in an environment pointed at a database you did not intend to administer.

After promotion, sign out and back in (or refresh the session) and visit `/admin`. Admin APIs are under `/api/admin`. User management includes activation, role changes, and a permanent deletion operation; deletion requires the account email and confirmation and requires PostgreSQL to be configured so the mapped relational records can be removed safely. Pending hybrid-meal outbox work blocks deletion until it settles. If cross-database cleanup is interrupted, the account is disabled and marked for retry rather than left usable.

The overview reads account counts from MongoDB and catalog counts from PostgreSQL. It reports recognition model readiness from `AI_SERVICE_URL` (default local AI-service URL in `.env.example`); prediction request counts and API error metrics are not persisted and are explicitly shown as unavailable. Admin activity records are stored in MongoDB and contain safe action metadata only.

Run RBAC tests with `npm test`. MongoDB integration tests use an isolated generated database ending in `_test` and clean up only that test database.
