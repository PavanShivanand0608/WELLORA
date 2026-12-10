# WELLORA API Documentation

This is the project-level API map. The detailed request/response contracts, validation rules, source behavior, and examples are maintained in [`api.md`](./api.md). Keep that file as the endpoint contract source of truth when updating APIs.

## Local service

- API prefix: `http://127.0.0.1:8000/api`
- Liveness: `GET /api/health`
- Database readiness: `GET /api/health/db`
- The Express process waits for MongoDB before accepting traffic. PostgreSQL is independently optional for Mongo-backed features; PostgreSQL-backed routes report unavailable when it is not configured or reachable.

## Authentication and request protection

The browser session uses an HttpOnly JWT cookie. The frontend keeps the CSRF token in memory and sends it in `X-CSRF-Token` for unsafe requests. Credentials are sent with Axios; tokens are not stored in local or session storage. CORS permits the configured `FRONTEND_ORIGIN` with credentials. Authentication identity is derived by server middleware; clients must not send a user ID as an ownership claim.

## Route groups

| Prefix | Purpose | Representative endpoints |
|---|---|---|
| `/auth` | CSRF bootstrap, registration, user/admin login, logout, current user, password reset | `GET /csrf`, `POST /register`, `POST /login`, `POST /admin-login`, `POST /logout`, `GET /me`, `POST /password/forgot`, `POST /password/reset` |
| `/health` | Liveness and sanitized dependency status | `GET /`, `GET /db` |
| `/meals` | MongoDB legacy journal, summaries, hybrid unplanned event creation/listing | `GET /`, `POST /`, `GET /summary`, `POST /unplanned`, `GET /unplanned` |
| `/analytics` | MongoDB dashboard, trends, and observational patterns | `GET /dashboard`, `GET /trends`, `GET /patterns` |
| `/settings` and `/profile` | MongoDB profile/preferences and resumable health assessment | `GET/PUT /settings`, `GET/PUT /profile`, `GET/PUT /settings/health-assessment` |
| `/recommendations` | Explainable suggestions and user feedback/save state | `GET /`, `GET /saved`, `POST /:id/feedback`, `POST/DELETE /:id/save` |
| `/recognition` | Authenticated JPEG/PNG classifier proxy | `POST /predict` |
| `/postgres` | Relational goals, catalog, regular meals, meal plans, exercise, body metrics, recorded water intake, alerts, manual hunger records, nutrition detail summaries | See endpoint inventory below |
| `/admin` | Role-protected user/catalog management, system status, audit log | `GET /dashboard`, `GET /users`, `PATCH /users/:id/role`, `GET /activity-logs`, catalog CRUD |

All personal routes require authentication. Mutation routes require CSRF and request validation. Administrative routes additionally require an active admin role.

## PostgreSQL route inventory

- Goals: `GET /health-goals`, `GET /health-goals/current`, `PUT/DELETE /health-goals/current`.
- Catalog: `GET/POST /food-items`, `GET/PUT/DELETE /food-items/:id`.
- Regular meals: `GET/POST /meals`, `GET/PUT/DELETE /meals/:id`.
- Nutrition summaries: `GET /nutrition-details` (regular and linked hybrid totals remain separate).
- Exercise: `GET/POST /exercise-logs`, `GET/PUT/DELETE /exercise-logs/:id`.
- Body metrics: `GET/POST /body-metrics`, `GET/PUT/DELETE /body-metrics/:id`.
- Water intake: `GET/POST /water-intake`, `GET/PUT/DELETE /water-intake/:id`; amount is entered in millilitres and results include a sum for the selected timestamp range. It is not a hydration target.
- Meal plans: `GET/POST /meal-plans`, `GET/PUT/DELETE /meal-plans/:id`; these owner-scoped intentions are separate from logged meals and excluded from nutrition totals.
- Nutrient alerts: `GET /nutrient-alerts`, `PATCH /nutrient-alerts/:id`.
- Manually recorded hunger observations: `GET/POST /hunger-patterns`, `GET/PUT/DELETE /hunger-patterns/:id`.

## Source separation

`/meals` lists MongoDB legacy meal records. `/postgres/meals` lists structured regular PostgreSQL meals. `/meals/unplanned` lists canonical PostgreSQL hybrid events and their synchronization state; its MongoDB supplement is not emitted as a second meal. Existing MongoDB analytics do not include PostgreSQL rows. Do not add these source totals together without a separately specified deduplication and timezone contract.

## Errors and unavailable services

Errors use the centralized JSON error response. Validation errors identify invalid fields without echoing secrets. Invalid or foreign resource IDs are handled without disclosing another user's records. A configured but unavailable PostgreSQL connection does not invalidate MongoDB authentication, but relational requests cannot complete. AI service timeouts/unavailability are returned as service errors; classifier output remains provisional and contains no nutrition estimates.

For exact payloads, query parameters, response shapes, and limitations, see [`api.md`](./api.md).
