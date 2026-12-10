# WELLORA Test Report

**Verification date:** 2026-12-09
**Result:** PARTIAL — full backend suite (94/94 including isolated PostgreSQL migrations 001–012), genuine OpenRouter `nvidia/nemotron-3.5-super-vl:free` request, isolated live Express+FastAPI+OpenRouter E2E HTTP verification, and frontend TypeScript/build/lint all passed; live browser UI and responsive viewport checks remain unverified because Chrome DevTools could not connect.

## Smart Meal Phase 2 Automated & Live Checks (2026-12-09)

| Check | Status | Result |
|---|---|---|
| Backend test suite (`npm test`) | **PASS** | 94 tests, 94 passed, 0 failed, 0 skipped against isolated MongoDB (`*_test`) and isolated PostgreSQL (`wellora_smart_audit_test`, dropped after run). Covers migrations 001–012 up/rollback/reapply, OpenRouter error/timeout/malformed/fenced-JSON/empty-body handling, verified-catalog precedence (`409 VERIFIED_CATALOG_PRECEDENCE`), Smart Meal CRUD/concurrency/ownership, Dashboard analytics provenance, and group outbox sync/retry. |
| Backend TypeScript typecheck & build | **PASS** | `npm run typecheck` and `npm run build` exited 0. |
| Frontend TypeScript, production build & lint | **PASS** | `npx tsc -b` and `npm run build` exited 0 (2,922 modules); `npm run lint` exited 0 with 0 errors and 13 preexisting warnings. |
| Genuine OpenRouter request (`nvidia/nemotron-3.5-super-vl:free`) | **PASS** | Executed against isolated test DBs: `POST /api/meals/analyze-nutrition` returned HTTP 200, `status: "ESTIMATED"`, `source: "openrouter_llm_estimate"`, 24 nutrient fields with nullable micronutrients preserved, model `nvidia/nemotron-3.5-super-vl:free` (2,737 ms). |
| Isolated live E2E HTTP flow | **PASS** | Verified Express (`127.0.0.1:8012`) -> FastAPI (`127.0.0.1:8001`) image prediction, PostgreSQL catalog search, verified catalog analysis, live OpenRouter estimation, multi-item Smart Meal create, revisioned edit (`revision: 2`, 3 items), analytics provenance, soft delete, and Vite `/meals` HTTP 200. |
| Populated `wellora` PostgreSQL check | **PASS (READ-ONLY)** | Confirmed `wellora` has migrations `001`–`009` only; `010`, `011`, and `012` were NOT applied. |
| Browser & responsive matrix (`360/390/768/1280/1440`) | **NOT TESTED (BLOCKED)** | Browser subagent reported `DevToolsActivePort` ENOENT (`Could not connect to Chrome`). |

---

## Prior Baseline Automated Checks (2026-12-08)

| Check | Status | Result |
|---|---|---|
| Backend test suite after Quick Log provenance fix | **PASS** | 85 tests, 85 passed, 0 failed, 0 skipped. Ran with a temporary MongoDB instance and a newly created, verified-empty PostgreSQL test database named `wellora_final_regression_test`. |
| Backend TypeScript typecheck | **PASS** | `npm run typecheck`. |
| Backend build | **PASS** | `npm run build`. |
| Frontend TypeScript | **PASS** | Explicit `npx tsc -b`; frontend build also includes TypeScript compilation. |
| Frontend production build | **PASS** | `npm run build`; 2,918 modules transformed. Largest reported JavaScript chunk was 419.82 kB uncompressed (118.87 kB gzip); Vite emitted no 500 kB advisory warning. |
| Frontend lint | **PASS WITH WARNINGS** | `npm run lint` exited 0 with 13 warnings; there were no lint errors. Warnings concern fast-refresh exports, effect-driven state, and hook dependencies. |
| PostgreSQL migration tests | **PASS** | Migrations 001–010 applied and verified only in the isolated integration test database; tracking/checksum, idempotence, rollback/reapplication, and schema/API checks passed. The newly created `wellora_final_regression_test` was empty after test cleanup/rollback. No migration ran against `wellora`. |
| MongoDB regression tests | **PASS** | Full backend suite used only the temporary MongoDB test server. No normal development MongoDB was touched. |

## API and database checks

| Workflow | Status | Result |
|---|---|---|
| `GET /api/health` and `GET /api/health/db` | **PASS** | HTTP 200 from isolated Express; MongoDB and PostgreSQL were connected. |
| Registration/login/session restoration/logout | **PASS for tested path** | Browser-created synthetic account registered, manually signed in, restored session through routing/page changes, and signed out. Backend suite covers invalid credentials, CSRF, cookies and registration rules. |
| PostgreSQL health goals, food catalog and regular meal APIs | **PASS at integration-test level; PARTIAL in browser** | Full suite passed; browser created, edited, reloaded and deleted one isolated regular meal. Source-separated sections displayed. Full filtering/date-boundary coverage remains incomplete. |
| Exercise, body metrics and water intake | **PASS for tested CRUD; PARTIAL overall** | Authenticated browser created, edited and deleted a synthetic record in each panel. History-range and all boundary scenarios were not browser-tested. |
| Meal planning | **PASS for tested CRUD; PARTIAL overall** | Browser created, edited, reloaded and deleted a synthetic plan. Timezone/date-boundary scenarios remain untested. |
| Nutrient alerts | **PARTIAL** | Alert API/trigger integration is in the passing suite. No eligible browser alert fixture was created, so populated alert display/acknowledgment was not tested visually. |
| Dashboard and Patterns analytics | **PARTIAL** | Browser source labels/empty states rendered; backend analytics tests passed. Full populated chart-value comparison across date ranges remains untested. |
| Recommendations | **PARTIAL** | Backend tests cover generation, restrictions, feedback, saves and owner isolation. Browser page rendered general ideas; personalized feedback/save interactions were not exercised. |
| Admin endpoints and authorization | **PARTIAL** | Real HTTP plus integration tests with isolated synthetic accounts verified admin login/session, dashboard/user/catalog/system/activity APIs, user/catalog CRUD, dashboard totals against MongoDB/PostgreSQL counts, validation, CSRF, persisted food create/update/delete audit rows, and activity API pagination. Normal users were rejected with 403; logout/session-expiry checks returned 401. Authorized admin browser UI, visual log refresh, and browser action workflow remain untested. |

## Populated PostgreSQL database inspection (read-only)

The configured target and live `current_database()` were both required to equal exactly `wellora` before the queries ran. Only `SELECT` statements were issued. The tracking table contains nine applied migrations; every stored checksum matches the corresponding current `.up.sql` file. Migration 010 is **not present**. No migration, rollback, or record update was performed on `wellora`.

| Applied migration | Recorded SHA-256 | File match |
|---|---|---|
| `001_relational_core` | `cf170a50bb9cf295ffead97aa005f290fd51cc03eb553540a8186072a2538633` | MATCH |
| `002_analytics_views_and_alert_trigger` | `ae75ab97fbeb66dc261538cd4a1997d71fcc414664e90e635d92f069635fff9d` | MATCH |
| `003_postgres_application_integration` | `9edfbfc06b468d7e3a44d1240440d16900d43567477dde761be522e55ba07e2d` | MATCH |
| `004_user_owned_food_catalog` | `3caacf8cf8ccd9d07ed5803413f45fa4b327202552e2e004e211cab4cbd8dba7` | MATCH |
| `005_hybrid_unplanned_outbox` | `aaeebdcab1c4a2d847e6a8c4712674d503ba3fbb32b3142ce61097b663c6dc9c` | MATCH |
| `006_nutrition_detail_and_height_snapshots` | `d7f81368e6ef1637dd3cba2cc80cdefd62a9565763fe2a1bab7af21d4de803e6` | MATCH |
| `007_recalculate_nutrient_alerts` | `e6afca4153d289beb9a1ef9c1223cdf2ab243d8cc5e6c002c3f31e1015fb9fa9` | MATCH |
| `008_water_intake_logs` | `2fcf9590a29cdeb9dc6645c42cf4852342c791fb342029103e22803adbb47b55` | MATCH |
| `009_meal_plan_entries` | `f4d82c4b514084eb5144f01d5c72693be51dbc94566d341d01aba8551b491980` | MATCH |

## Quick Log provenance regression

The Quick Log catalog preview labels user-entered nutrition as unverified. The save path now enforces the same trust boundary: frontend validation blocks an unverified selection and the authenticated backend returns `422 FOOD_NUTRITION_UNVERIFIED`. The isolated PostgreSQL integration test verifies that the rejected request creates no hybrid row. A separate synthetic fixture, explicitly marked only inside the isolated test database, verifies the valid hybrid/outbox path. Actual user catalog values still require a real documented source before being marked verified.

## AI recognition

| Check | Status | Result |
|---|---|---|
| FastAPI model readiness | **PASS** | Local health endpoint returned ready, EfficientNet-B0, 197 classes, MPS. |
| Authenticated Express proxy and browser upload | **PASS as integration smoke** | A prior isolated browser upload plus a current authenticated real HTTP Express-to-FastAPI request with a synthetic geometric PNG returned three candidates and no nutrition data. Synthetic requests do not test semantic accuracy. |
| Food-class semantic accuracy | **NOT TESTED** | No real food photographs were available. Synthetic image results do not count toward accuracy. |
| Non-food rejection | **NOT IMPLEMENTED / NOT WORKING for rejection** | The non-food test image was classified into food classes; there is no calibrated rejection model or threshold. |
| Provider/service configuration | **PARTIAL** | The backend uses the local FastAPI model, not a third-party provider. The actual backend .env did not explicitly set `AI_SERVICE_URL`; development defaults to `http://127.0.0.1:8001`, while production requires an explicit reachable URL. The isolated audit backend used an explicit test URL. |

## Browser and responsive verification

- Authenticated routes verified in the isolated browser: `/dashboard`, `/meals`, `/meal-plans`, `/health`, `/recognize`, `/quick-log`, `/patterns`, `/recommendations`, `/reports`, `/settings`, and `/onboarding`.
- Public/auth pages verified: `/`, `/login`, `/register`, and `/admin/login`.
- Prior browser run recorded 11 authenticated routes × 5 viewports = 55 checks; 4 public/auth routes × 5 viewports = 20 checks. Sizes were 360×800, 390×844, 768×1024, 1280×900 and 1440×900, with no horizontal overflow or unexpected redirect. This final continuation could not repeat those checks because browser control was unavailable.
- Mobile navigation drawer opened and closed at 360px. Escape dismissal was not tested.
- Prior browser session recorded 0 error/warning entries for recognition and signed-out checks. Browser console/network inspection was not repeated during the final continuation.
- Backend logs: startup and database connection succeeded. Expected 401s from signed-out route probes were seen. One 503 occurred while the AI service was unavailable during setup; after service readiness, the authenticated prediction succeeded. No unexplained 500 was observed in reviewed logs.

## Isolated PostgreSQL browser fixture

The exact database `wellora_final_audit_test` was queried by name and `current_database()` before reading aggregate counts. It contained 3 synthetic PostgreSQL user mappings and 1 health goal; it contained 0 meal logs, outbox events, body metrics, exercise logs, water entries, meal plans, nutrient alerts, and hunger-pattern records. These isolated synthetic records were preserved. The backend regression database `wellora_final_regression_test` had 0 public-schema objects after migration rollback. The populated `wellora` database was not used for tests.

The temporary PostgreSQL test cluster on port 55439 was no longer accepting connections during the final recheck (`pg_isready` returned no response). The zero-object regression-database result above is from the post-suite cleanup verification; no attempt was made to restart or alter that cluster.

## Not tested / remaining blockers

- No administrator UI workflow was completed in the browser. Synthetic admin role/API authorization, dashboard count comparison, catalog CRUD, and persistent catalog activity events were tested over real HTTP/integration tests. Visual admin workflows and activity-log refresh remain **NOT TESTED**.
- A fresh browser verification pass was unavailable in this continuation: CUA reported that local browser access was unavailable and could not attach to Chrome. Prior responsive and browser-session results remain prior-run evidence only.
- No real food photo was available. The real-image benchmark, accuracy metrics, confidence calibration and non-food rejection evaluation remain **NOT TESTED**.
- Browser edit/delete/persistence was verified for regular meals, health records, meal plans and settings as summarized above. Recommendation feedback/save, populated nutrient-alert acknowledgment, hybrid pending/retry display and report printing remain incomplete or **NOT TESTED**.
- `wellora` was queried read-only under exact database guards; checksums for 001–009 match and migration 010 is absent. The normal MongoDB database was not queried or changed.
- Pattern rules R1–R5 are not implemented because their definitions/evidence thresholds remain unresolved.
- Password reset email delivery is not configured.

## Safety

Only isolated test accounts and synthetic rows were used. The populated PostgreSQL `wellora` database received guarded `SELECT` queries only; no user records changed and no migration was applied there. Quick Log source/test files and these reports were modified; no model artifact or migration file changed. No commit, push or deployment occurred.

## Commands used

Backend checks:
- `npm test` with `MONGODB_TEST_URI` and `POSTGRES_TEST_*` pointed only at temporary test services.
- `npm run typecheck`
- `npm run build`

Frontend checks:
- `npx tsc -b`
- `npm run build`
- `npm run lint`

Prior browser services ran on isolated ports. In this final continuation, existing local verification services were already running and were checked over loopback. The AI service was tested with `ai-service/.venv`; no model was retrained or changed.

