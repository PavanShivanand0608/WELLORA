# WELLORA Bug Report and Verification Notes

**Updated:** 2026-12-09
**Scope:** Smart Meal Logger Phase 2 audit, OpenRouter `nvidia/nemotron-3.5-super-vl:free` integration, Smart Meal UI/Dashboard enhancements, isolated PostgreSQL + MongoDB regression, and live E2E HTTP checks.

## Findings (2026-12-09 Smart Meal Phase 2)

| Severity | Finding | Evidence and status | Next step |
|---|---|---|---|
| High — fixed | Verified catalog item could be overwritten if a crafted or stale `analysisId` was attached on Smart Meal save. | `persistSmartMealItems` in `backend/app/repositories/postgres/smartMealsRepository.ts` now rejects any `analysisId` on a `VERIFIED_SOURCE` catalog selection with `409 VERIFIED_CATALOG_PRECEDENCE`. Covered in `postgresIntegration.test.ts`. | Keep `VERIFIED_SOURCE` authoritative. |
| Medium — fixed | Smart Meal Composer URL `?mode=` sync used `useState` initialization only and briefly triggered a React lint warning when converted to `useEffect`; Edit Dialog lacked live recalculated meal totals and unit options. | Derived composer `mode` and `logType` override directly from URL search params (0 new lint warnings), added `savingRef` double-submit guard, added image-candidate-to-manual bridge, expandable 20-micronutrient sections in Composer & History, and live per-item/meal total recalculation in `SmartMealEditDialog.tsx`. | Browser-verify interactive flows when Chrome DevTools is available. |
| Medium — fixed | Dashboard Smart Meal section showed only 7-day summary totals and meal counts without daily intake cards, daily/meal-type macro breakdowns, or today's Smart Meal history. | `Dashboard.tsx` now displays Today's Smart Meal intake against configured goals (read-only), provenance counts, 7-day daily nutrition summaries, 7-day meal-type nutrition breakdown, and Today's Smart Meal history, kept separate from legacy MongoDB and legacy PostgreSQL totals. | Browser-verify visual layout and chart/card responsiveness once Chrome DevTools is available. |
| Medium — blocked | Live Chrome browser & responsive viewport matrix (`360/390/768/1280/1440`) for Smart Meal Phase 2 could not execute. | Browser subagent failed to attach to Chrome (`DevToolsActivePort` ENOENT). Live isolated HTTP + FastAPI + OpenRouter + PostgreSQL E2E flow passed, and Vite dev server served `/meals` HTTP 200, but DOM/viewport checks were not run in Chrome. | Enable Chrome remote debugging (`chrome://inspect/#remote-debugging`) and re-run browser verification on `/meals` and `/dashboard`. |

---

**Prior findings (2026-12-08):**
**Scope:** Final regression after the onboarding estimate fix, isolated page/API audit, live AI proxy checks, and targeted Quick Log provenance fix.

## Findings

| Severity | Finding | Evidence and status | Next step |
|---|---|---|---|
| High — fixed | Quick Log could accept nutrition values from a catalog item labeled `USER_ENTERED`/unverified. | The frontend displayed an unverified-source label but its save flow and PostgreSQL repository did not enforce verified provenance. Added frontend validation and a backend 422 `FOOD_NUTRITION_UNVERIFIED` guard. Isolated PostgreSQL integration test proves rejection creates no meal and a distinct verified-source test fixture still completes the hybrid/outbox path. | Populate the catalog only with genuinely sourced/verified records before expecting Quick Log submissions to succeed. Do not label synthetic test fixtures as real nutrition sources. |
| High | Food classifier returns food classes for non-food images and has no reject/OOD detection. | Real browser upload of a synthetic geometric non-food PNG returned three food labels. Historical small spot check also included a cat classified as food. No real food image was available in this run, so this is not an accuracy measurement. | Keep output provisional; collect a labeled, representative food set and separate OOD set, then calibrate a rejection method. Do not use confidence alone as proof of food. |
| High | Health onboarding completion is not backed by the approved PostgreSQL baseline and append-only goal-history workflow. | Browser assessment completion and estimate preview work. Migration 010 was applied only in isolated test DBs, not the populated `wellora` database. No baseline measurement/estimated goal was written by completion in this audit. | Implement idempotent cross-store completion only after explicit approval to apply the forward migration to the intended application database. |
| High | Weight-change calorie target workflow remains unavailable. | The UI reports estimates and safety rules; the current assessment example produced maintenance calories. Automatic safe loss/gain targets and persisted calculation snapshots are incomplete. | Complete only under the approved calculation contract; preserve manual goals and history. |
| Medium | Authorized admin UI workflows were not verified end to end. | Synthetic admin login/session and authorized APIs passed real HTTP. Isolated PostgreSQL integration compared dashboard user/catalog totals to database counts and verified catalog create/search/update/delete plus persisted actor/action/resource/timestamp logs. A normal synthetic user is rejected. No authorized admin browser session was used. | Repeat visual checks with browser automation restored; do not promote a real user without approval. |
| Medium | Generated R1–R5 hunger pattern engine is not implemented. | The Patterns page renders and distinguishes data sources; backend manual observation APIs/tests exist. Rule definitions/evidence thresholds remain unresolved in the project contract. | Resolve rule definitions and thresholds before implementation; do not infer them from UI examples. |
| Medium | Recognition deployment configuration is environment-sensitive. | The actual backend environment did not explicitly set `AI_SERVICE_URL`. Development code defaults to `http://127.0.0.1:8001`; production requires explicit `AI_SERVICE_URL`. The isolated browser backend used an explicit URL and reached the real local FastAPI service. | Set a reachable AI service URL in each non-development deployment environment and monitor its health. No third-party API key is required for the local FastAPI model. |
| Medium | Frontend browser coverage is still incomplete for mutation-heavy forms. | Browser verified settings/profile/goal/preference persistence after reload; regular meal create/edit/delete; meal-plan create/edit/delete and reload; exercise/body/water create/edit/delete. Populated alert acknowledgment, recommendation feedback/save, authorized admin UI and print-to-PDF remain untested. | Add automated browser workflows for the remaining mutations, using isolated DBs and accounts. |
| Medium | Empty/limited-data analytics are verified; populated chart correctness remains partly unverified. | Browser pages showed empty-state/source labels; backend analytics suite passed. No complete multi-day browser dataset comparison was performed. | Seed controlled synthetic rows in an isolated DB and compare chart values with repository responses. |
| Medium | Populated PostgreSQL status was inspected read-only; MongoDB development data was not inspected. | Exact configured/live database-name guards passed for PostgreSQL `wellora`. Migrations 001–009 were present with matching file checksums; 010 was absent. No migration or data mutation ran. | Keep 010 unapplied until its separately approved implementation phase. |
| Low | Frontend lint has warnings. | `npm run lint` exits 0 with 13 warnings related to Fast Refresh exports, effect-driven state and hook dependencies. | Address as focused maintainability work; no lint error blocked this audit. |

## Remaining issues: behavior, reproduction, and next action

### High — Food-classifier out-of-distribution handling (**NOT IMPLEMENTED**)

- **Actual:** The 197-class model always returns food labels for tested synthetic non-food input; prior small spot-check data also reported a cat labeled as a sandwich.
- **Expected:** Non-food/uncertain images should be safely rejected or clearly remain provisional pending user confirmation.
- **Verified cause:** The checkpoint is a 197-way food classifier; no trained food-vs-non-food detector or calibrated rejection policy exists. Confidence alone has not been calibrated.
- **Files:** `ai-service/app/inference.py`, `ai-service/app/main.py`, `backend/app/controllers/recognitionController.ts`, `frontend/src/pages/MealRecognition.tsx`.
- **Reproduce:** POST a known non-food image to `/predict` or authenticated `/api/recognition/predict`; inspect the returned top three labels.
- **Action/evidence:** Keep predictions provisional; collect an independent labeled food set and separate OOD set before defining any rejection method. Current synthetic HTTP checks validate transport only; real food accuracy is **NOT TESTED**.

### High — Onboarding baseline/goal-history integration (**PARTIALLY WORKING**)

- **Actual:** The assessment UI saves and displays estimates, but completion does not yet persist the approved baseline body measurement and append-only calculated-goal snapshot as one idempotent MongoDB/PostgreSQL workflow.
- **Expected:** Same idempotency key safely retries after partial database failure without duplicate baseline or estimated-goal records; manual goal history remains preserved.
- **Verified cause:** Migration 010 is absent from `wellora`, and the completion workflow is not yet wired to the approved schema contract.
- **Files:** `backend/app/services/healthAssessmentService.ts`, `backend/app/services/healthGoalsService.ts`, `backend/app/repositories/postgres/bodyMetricsRepository.ts`, `backend/app/repositories/postgres/healthGoalsRepository.ts`, `database/migrations/010_health_onboarding_and_weight_checkins.*.sql`, `frontend/src/pages/HealthOnboarding.tsx`.
- **Reproduce:** Complete an assessment in an isolated account, then inspect the PostgreSQL baseline/goal tables; do not use the populated database for mutation tests.
- **Action/evidence:** Implement after the approved migration is separately reviewed for application. Migration 010 remains unapplied on `wellora`; this audit only verified that fact with read-only queries.

### Medium — Rule-generated R1–R5 patterns (**NOT IMPLEMENTED**)

- **Actual:** Patterns shows stored/manual data and empty/limited-data views; it does not generate R1–R5.
- **Expected:** Explainable weekly pattern records with user-zone boundaries, evidence, thresholds, and provenance.
- **Verified cause:** The rule contract leaves cue gates, baseline aggregation, minimum evidence, R5 measurement, and support-score semantics unresolved.
- **Files:** `docs/phase-5.4-data-contract.md`, `docs/phase-5.4-rules-decision.md`, `frontend/src/pages/Patterns.tsx`, future pattern service/repository.
- **Reproduce:** Open `/patterns` with sufficient synthetic entries; no generated R1–R5 records appear.
- **Action/evidence:** Obtain rule-definition approval before coding. Current decision draft lists candidate semantics but they are not implemented or approved.

### Medium — Authorized admin browser workflows (**NOT TESTED**)

- **Actual:** Synthetic-admin real-HTTP login/session and authorized API operations pass. Admin pages were not exercised in a browser.
- **Expected:** Dashboard values reconcile to database queries, management operations persist, and activity logs remain visible after browser refresh/pagination.
- **Verified cause:** Browser control was unavailable for this final continuation; this is a verification gap, not a demonstrated product failure.
- **Files:** `frontend/src/pages/AdminLogin.tsx`, `frontend/src/pages/admin/*`, `backend/app/routers/adminRouter.ts`, `backend/app/services/adminService.ts`, `backend/tests/adminIntegration.test.ts`, `backend/tests/postgresIntegration.test.ts`.
- **Reproduce:** Sign in as an isolated provisioned admin at `/admin/login`, then run dashboard/user/catalog/log workflows and compare DB values.
- **Action/evidence:** Repeat visual checks with browser automation restored and an isolated admin only. Backend integration verified database-backed counts and catalog audit persistence; no real account was promoted.

### Medium — Production AI service URL (**PARTIALLY WORKING**)

- **Actual:** The loaded local development environment has no explicit `AI_SERVICE_URL`; development resolves to `127.0.0.1:8001`. Production has no default and returns a controlled not-configured error if recognition is called without a URL.
- **Expected:** Each deployed backend environment should explicitly point to a reachable, authenticated/appropriately network-isolated inference service.
- **Verified cause:** `backend/app/config/env.ts` applies a development-only fallback; production configuration intentionally does not.
- **Files:** `backend/app/config/env.ts`, `backend/app/controllers/recognitionController.ts`, `backend/.env.example`, `docs/backend-setup.md`.
- **Reproduce:** Parse with `APP_ENV=production` and no `AI_SERVICE_URL`, then call authenticated recognition; expect the safe 503 `AI_SERVICE_NOT_CONFIGURED` response.
- **Action/evidence:** Configure a reachable URL before non-development use. Current local runtime health and proxy checks passed at port 8001; no secret or full URL was printed.

### Low — Password-reset email delivery (**BLOCKED**)

- **Actual:** Reset request/token APIs are present, but no email provider is configured, so a real user cannot receive a reset message.
- **Expected:** Deliver a reset link through a configured provider without exposing token values.
- **Verified cause:** No email transport/provider credentials or service integration exists in the inspected configuration.
- **Files:** `backend/app/services/authService.ts`, `backend/app/controllers/authController.ts`, `backend/app/config/env.ts`, `backend/.env.example`.
- **Reproduce:** Request password reset for a test account and inspect configured delivery integration; none is wired.
- **Action/evidence:** Select and configure an email provider before claiming end-user reset delivery. No external provider was introduced.

### Medium — Populated alert acknowledgment and recommendation controls (**NOT TESTED** in browser)

- **Actual:** Health page rendered the empty nutrient-alert state. Backend tests cover alert persistence/authorization; recommendations tests cover feedback and saved-item behavior. Browser did not have an eligible alert or exercise those controls.
- **Expected:** A populated alert can be acknowledged and recommendation feedback/save/unsave persists after reload.
- **Root cause:** Not established; no failure was observed because these browser scenarios were not executed.
- **Files:** `frontend/src/pages/HealthTracking.tsx`, `frontend/src/pages/Recommendations.tsx`, corresponding PostgreSQL/recommendation APIs and integration tests.
- **Reproduce:** Create eligible data only in an isolated database, then verify the user-visible state across reload.
- **Action/evidence:** Browser verification remains required; do not infer pass from the API suite alone.

### Low — Print/export and final responsive/console pass (**NOT TESTED** in final continuation)

- **Actual:** Reports page exists and uses browser print/Save as PDF; browser print was not invoked. Prior audit documented viewport checks at 360, 390, 768, 1280 and 1440 px, but this continuation could not repeat them or inspect the live browser console/network.
- **Expected:** Printable output includes correct user-specific ranges/source labels and layouts remain overflow-free on the requested viewports.
- **Root cause:** Browser control unavailable at this point; no implementation defect was demonstrated.
- **Files:** `frontend/src/pages/Reports.tsx`, page CSS/Tailwind classes, `frontend/src/components/layout/*`.
- **Reproduce:** Open reports and invoke browser print preview; repeat route checks at 360×800, 390×844, 768×1024, 1280×900 and 1440×900.
- **Action/evidence:** Repeat browser verification when control is available. Earlier matrix is retained as prior-run evidence only.
- **Final continuation blocker:** CUA reported local browser access unavailable, and attaching to the open Chrome window failed. No new browser results are claimed.

## Confirmed passing checks

- Backend full suite after the source-provenance fix: 85 passed, 0 failed, 0 skipped against disposable MongoDB/PostgreSQL.
- Backend TypeScript typecheck and production build passed.
- Frontend production build passed and includes TypeScript compilation; no chunk-size warning. A separate explicit typecheck passed.
- Frontend lint exited 0 with 13 warnings.
- Live FastAPI HTTP tests verified PNG/JPEG response structure and expected missing/empty/unsupported/corrupt/oversized statuses; health remained ready. Synthetic images were protocol fixtures only, not food-recognition evidence.
- Live authenticated Express-to-FastAPI request returned three predictions with no nutrition data; invalid image returned 400; logout returned 200 and current-user returned 401 afterward.
- Read-only PostgreSQL `wellora` inspection found migrations 001–009 with matching checksums and no migration 010. The exact recorded hashes are in the test report.
- Authenticated classifier upload through the Express proxy reached the real FastAPI EfficientNet-B0 service and returned three mapped candidate labels without nutrition values.
- Browser console had no error/warning entries in the final recognition and signed-out sessions.
- Browser responsive matrix had no horizontal overflow at 360, 390, 768, 1280 and 1440 pixels for all routed user pages and public/auth pages.
- Isolated PostgreSQL browser test exercised synthetic exercise, measurement, water, plan, catalog-food and regular-meal records. The database was verified to be `wellora_browser_audit_test`; fixture counts were recorded in the audit report.
- A normal user was rejected at the admin login endpoint/page and could not open admin routes.
- No real user data, populated database, model files, or existing migration files were modified. The populated `wellora` PostgreSQL database was queried read-only only; migration 010 was not applied. No commit, push, or deployment occurred.

## Log interpretation

The isolated backend log contains expected 401 responses from signed-out route checks and one 503 while the AI service was unavailable during startup. The recognition request succeeded after the local model service was ready. These controlled results were not treated as unexplained application crashes. No credentials, cookies, passwords or tokens are included in this report.

