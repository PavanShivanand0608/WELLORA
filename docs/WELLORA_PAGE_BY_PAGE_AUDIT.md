# WELLORA Page-by-Page Functional Audit

**Run date:** 2026-12-08
**Scope:** Prior isolated browser workflows plus final backend/API regression checks. The current continuation re-ran backend tests, loopback health/recognition checks, and a read-only PostgreSQL migration inspection. Browser control was unavailable for a new viewport/console pass.

**Status definitions:** WORKING means the stated behavior was exercised successfully. PARTIALLY WORKING means a tested path works but a relevant path or capability remains incomplete. NOT WORKING means a tested failure. NOT IMPLEMENTED means no implementation exists. BLOCKED means an environmental prerequisite prevented the test. NOT TESTED means the behavior was not exercised.

## Safety and test environment

All full-stack browser and backend tests used disposable services under a temporary directory:

- Isolated PostgreSQL cluster included `wellora_final_audit_test`, `wellora_complete_audit_test`, and the newly created `wellora_final_regression_test`.
- Isolated MongoDB server on a temporary port and temporary data directory.
- FastAPI model service and Express/Vite processes were started only for this run.
- Migrations 001–010 were exercised only in isolated databases. The final backend suite applied/rolled back its schema in `wellora_final_regression_test`, which was empty afterward.
- The populated `wellora` database and the normal MongoDB server were not used or changed. Migration 010 was not applied there.
- The isolated browser database `wellora_final_audit_test` contained 3 synthetic PostgreSQL user mappings and 1 synthetic health goal at the final read-only count check; it had 0 meal logs, outbox events, body metrics, exercise logs, water entries, meal plans, nutrient alerts, or hunger-pattern records. These were preserved; no browser-database rows were deleted by this final regression pass.
- This final continuation changed only the Quick Log provenance guard and its isolated PostgreSQL integration fixture/test, plus these audit reports. It performed SELECT-only queries against the populated `wellora` database; it did not access the production MongoDB, modify records, or apply migration 010. No model artifact changed. No commit, push or deployment occurred.

## Smart Meal Logger Phase 2 supplement — 2026-12-09

- **Backend tests:** `npm test` passed (**94 passed, 0 failed, 0 skipped**) with isolated MongoDB (`*_test`) and isolated PostgreSQL (`wellora_smart_audit_test`, dropped after verification).
- **Backend & frontend builds/lint:** `backend` `npm run typecheck` and `npm run build` passed; `frontend` `npx tsc -b`, `npm run build`, and `npm run lint` (0 errors, 13 preexisting warnings) passed.
- **Genuine OpenRouter verification:** Live isolated test against `nvidia/nemotron-3.5-super-vl:free` succeeded (`POST /api/meals/analyze-nutrition` returned HTTP 200, `ESTIMATED`, `openrouter_llm_estimate`, 24 nutrient fields with nullable micronutrients preserved).
- **Isolated live E2E HTTP verification:** Against an isolated backend (`127.0.0.1:8012`) and isolated PostgreSQL/MongoDB (`wellora_browser_verify_test`, cleaned up afterward), verified live Express-to-FastAPI image recognition (`fish_and_chips`, `aloo_gobi`, `aloo_masala`), catalog search, verified-catalog analysis without OpenRouter, live OpenRouter estimation (`180 kcal`), multi-item Smart Meal save, revisioned edit (`revision: 2`), Smart Meal analytics with provenance (`{ verifiedCount: 1, estimatedCount: 1, unknownCount: 1 }`), soft delete, and Vite `/meals` HTML serving (HTTP 200).
- **Populated `wellora` inspection (read-only):** Confirmed migrations `001`–`009` applied; migrations `010`, `011`, and `012` remain unapplied on `wellora`.
- **Browser & responsive verification blocker:** Chrome DevTools connection failed (`Could not find DevToolsActivePort for chrome at .../DevToolsActivePort (ENOENT)`). Therefore, live browser UI interactions and 360/390/768/1280/1440 px responsive checks for the updated Smart Meal Composer, Edit Dialog, History, and Dashboard remain **NOT TESTED** in a live browser and overall status remains **PARTIAL**.

## Final verification supplement — 2026-12-08

- Backend suite: **85 passed, 0 failed, 0 skipped** after the Quick Log provenance test was corrected. Backend typecheck and build passed.
- Frontend production build/TypeScript passed. `npm run lint` exited 0 with 13 warnings and no lint errors.
- Live loopback health: Express `/api/health/db` reported MongoDB and PostgreSQL connected; FastAPI `/health` reported ready, EfficientNet-B0, 197 classes, MPS.
- FastAPI real HTTP protocol checks: synthetic PNG/JPEG requests returned 200 with three ordered labels and no nutrition fields. Missing, empty, unsupported, corrupt, and oversized uploads returned 422, 400, 415, 400, and 413 respectively; health remained ready. These synthetic fixtures are not food-accuracy evidence.
- Express-to-FastAPI live authenticated proxy check returned 200/top-three, invalid image returned 400, logout returned 200, and subsequent `/api/auth/me` returned 401.
- Isolated Quick Log regression now proves unverified `USER_ENTERED` catalog nutrition returns `422 FOOD_NUTRITION_UNVERIFIED` without creating a meal; a separate test-only source fixture verifies the valid hybrid/outbox path.
- Populated PostgreSQL `wellora` inspection was read-only and guarded by both configured database name and `current_database()`. Migrations 001–009 are present with matching checksums; migration 010 is absent. Full hashes are recorded in `WELLORA_TEST_REPORT.md`.
- A synthetic admin session was verified over real HTTP: admin login/current-user/dashboard/users/activity-log/logout succeeded; the subsequent session check returned 401. A normal synthetic user received 403 on admin API and admin login. No authorized admin browser workflow was completed.
- The final continuation could not repeat viewport/browser-console checks because browser control was unavailable. The previously recorded 75-route/viewport checks remain prior-run evidence, not a fresh result from this continuation.

## Page-by-page status

| Page / feature | Status | Verified behavior and remaining gap |
|---|---|---|
| Public home `/` | **WORKING** | Landing page and public navigation rendered. Responsive route checks passed at 360, 390, 768, 1280 and 1440 CSS pixels with no horizontal overflow. |
| User login `/login` | **PARTIALLY WORKING** | Valid isolated user login, cookie session restoration after reload, and logout were exercised. Invalid credentials and expired-cookie messages were covered by backend tests but not separately captured as browser scenarios. |
| Registration `/register` | **PARTIALLY WORKING** | Synthetic user registration succeeded and displayed the manual sign-in confirmation. Backend tests cover validation and duplicate-email behavior. Duplicate/invalid registration messages were not separately exercised in the browser. |
| Admin login `/admin/login` | **PARTIALLY WORKING** | Browser page loaded and rejected a normal user. A synthetic admin session then passed real-HTTP admin login, session restoration, protected API access and logout checks. Authorized admin UI behavior was not verified in a browser. |
| Health onboarding `/onboarding` | **WORKING for assessment flow; PARTIALLY WORKING overall** | A synthetic user completed all eight steps, saved progress, reviewed the estimates and completed onboarding. UI showed BMI 24.2, estimated REE 1,610 kcal and estimated maintenance 1,930 kcal for the entered synthetic example. No migration-010 baseline measurement or versioned goal persistence is implemented or tested. |
| Dashboard `/dashboard` | **PARTIALLY WORKING** | Loaded in an authenticated browser and showed source labels and empty-state content. It explicitly states MongoDB journal totals remain separate from PostgreSQL regular and hybrid meals. No combined totals are claimed. Full analytics are covered by backend tests, but a non-empty chart/data-range comparison was not browser-tested. |
| Meal Log `/meals` | **PARTIALLY WORKING** | Browser showed distinct legacy MongoDB, PostgreSQL regular, and hybrid sections. A synthetic regular meal was created, edited, persisted after reload, and deleted. Hybrid edit/delete UI behavior and pending-state display were not fully browser-verified. |
| Quick Log `/quick-log` | **PARTIALLY WORKING** | Frontend validation and backend now require `VERIFIED_SOURCE` nutrition. Isolated integration tests prove unverified values are rejected without a meal write and verify the separate synthetic verified-source hybrid/outbox path. A browser submission/retry was not performed in the final continuation; semantic nutrition provenance still depends on the catalog. |
| Meal planning `/meal-plans` | **PARTIALLY WORKING** | Synthetic plan create, edit, reload/persistence, and delete were exercised in the isolated browser. Timezone-boundary cases were not browser-tested. |
| Health tracking `/health` | **PARTIALLY WORKING** | Authenticated browser created, edited and deleted synthetic exercise, body-measurement and water records. Nutrient-alert empty state rendered. No eligible alert was available for browser acknowledgment testing. |
| Food recognition `/recognize` | **PARTIALLY WORKING** | Authenticated UI accepted a synthetic geometric non-food PNG with consent, sent it through Express to the running local FastAPI model, and displayed three class candidates: Modak (20.05%), Aloo Masala (12.21%), and Chaas (10.44%). This proves the local inference path works, not food accuracy. No actual food photograph was present or tested; no non-food rejection is implemented. |
| Food catalog and search | **PARTIALLY WORKING** | PostgreSQL food APIs and ownership/search tests passed. A synthetic user-owned catalog item was available to the isolated meal flow. The catalog is not a comprehensive verified nutrition source, and no broad verified food dataset was audited. |
| Patterns `/patterns` | **PARTIALLY WORKING** | Page rendered its empty/limited-data state and keeps MongoDB journal aggregates distinct from PostgreSQL observations. Backend analytics tests pass. The specified generated R1–R5 engine is not implemented; approved definitions/thresholds remain unresolved. |
| Recommendations `/recommendations` | **PARTIALLY WORKING** | Page rendered general ideas separately from personalized suggestions when data was insufficient. Backend tests cover eligibility, preference restrictions, feedback, save/unsave and ownership. Browser interactions with personalized feedback/save/filter controls were not tested. |
| Settings and profile `/settings` | **PARTIALLY WORKING** | Browser edits to profile name, goals, objective, dietary preference/allergy, timezone and hydration reminder saved and remained after reload. A meal-reminder time validation blocked an invalid time. Cancel behavior and all notification combinations were not tested. |
| Reports `/reports` | **PARTIALLY WORKING** | Page rendered source-separated report sections. Report export is browser print/Save as PDF; a print/export workflow and non-empty report comparison were not exercised. No server-side PDF generator was verified. |
| Admin overview `/admin` | **PARTIALLY WORKING** | Normal-user direct access redirected to user dashboard; unauthenticated access redirected to admin login. Isolated backend integration compared registered-user and catalog dashboard totals to actual database counts. Visual admin dashboard comparison remains untested in browser. |
| Admin user management `/admin/users` | **PARTIALLY WORKING** | Normal-user access was denied and backend tests cover server-side authorization. No admin browser session performed user search, promotion, deactivation or pagination. |
| Admin food catalog `/admin/food-catalog` | **PARTIALLY WORKING** | Normal-user access was denied. Isolated PostgreSQL integration exercised admin create/search/update/delete, database persistence, input validation, and persisted activity records. Admin catalog UI was not browser-tested. |
| Admin recognition `/admin/recognition` | **PARTIALLY WORKING** | Normal-user access was denied; the model health endpoint and classifier were independently exercised. Admin unavailable-state rendering was not tested. |
| Admin system `/admin/system` | **PARTIALLY WORKING** | Normal-user access was denied and backend admin health checks are tested. No authorized admin browser session verified displayed database/service metrics. |
| Admin activity `/admin/activity` | **PARTIALLY WORKING** | Backend tests verify persisted user/system/catalog audit events and activity API visibility/pagination. Browser refresh and visual activity history remain untested. |
| Standalone About, Contact, food-detail or weight-history routes | **NOT IMPLEMENTED as separate routes** | Current equivalents are landing-page anchors or embedded catalog/health sections. No standalone route was found in the router. |

## API verification

| API group | Status | Evidence |
|---|---|---|
| `GET /api/health`, `GET /api/health/db` | **WORKING in isolated environment** | Both returned HTTP 200 with the temporary Express, MongoDB and PostgreSQL services available. |
| `/api/auth` registration, login, admin-login, logout, me, CSRF and password endpoints | **PARTIALLY WORKING** | Full backend integration suite passed; browser verified normal registration, login, session refresh, logout and regular-user rejection at the admin entry. Email delivery for password reset is not configured. |
| `/api/settings`, `/api/profile`, health assessment | **PARTIALLY WORKING** | Browser onboarding/profile retrieval worked; backend suite covers persistence, field validation and user isolation. Browser settings edits were not performed. |
| `/api/meals`, `/api/postgres/meals`, hybrid outbox | **PARTIALLY WORKING** | Backend CRUD/ownership/idempotency tests passed. Browser created and edited a PostgreSQL regular meal; no browser delete or hybrid pending/retry scenario. |
| `/api/postgres/health-goals`, food-items, exercise, body-metrics, water-intake, meal-plans, nutrient-alerts and hunger-patterns | **PARTIALLY WORKING** | Isolated PostgreSQL suite passed. Browser exercised health-record create/edit/delete and plan create/edit/delete. No eligible alert row was available for visual acknowledgment testing. |
| `/api/analytics/dashboard`, trends, patterns | **PARTIALLY WORKING** | Backend analytics and data-source tests passed; authenticated browser showed empty/limited-data source-separated views. Detailed non-empty chart comparison was not completed. |
| `/api/recommendations` and feedback/save endpoints | **PARTIALLY WORKING** | Backend generation, allergy/preferences, feedback, saved state and cross-user isolation tests passed. Browser interactive feedback/save tests were not completed. |
| `/api/recognition/predict` | **WORKING as a classifier proxy when AI service is running** | Authenticated real HTTP request through Express reached the live FastAPI model and returned three candidates. Invalid image was rejected. No food-vs-non-food rejection is implemented. |
| `/api/admin/*` | **PARTIALLY WORKING** | Shared `requireAuth` + `requireAdmin` router guard was inspected. Isolated tests cover user and catalog APIs, dashboard/database count agreement, CSRF, activity persistence and pagination; real HTTP confirmed synthetic admin access and normal-user rejection. Admin browser UI remains untested. |

## AI configuration and limitations

The model is a local FastAPI service, not a third-party AI provider. No provider API key is required for this integration. The backend environment did not explicitly set `AI_SERVICE_URL`; development configuration defaults it to `http://127.0.0.1:8001`. Production configuration has no such fallback and requires an explicit reachable `AI_SERVICE_URL`. For the isolated browser verification, the backend was explicitly pointed at the temporary local model service. If that service is stopped, recognition requests cannot succeed.

Synthetic non-food protocol images returned food classes. There was no real food photo in the project workspace, so semantic food accuracy, top-1/top-3 accuracy, calibration, and real-image robustness remain **NOT TESTED**. Historical 15-photo results (33.33% top-1 and 46.67% top-3) are only a small prior spot check and are not a representative benchmark. No confidence threshold or nutrition estimation is claimed.

## Responsive, browser and server observations

- Prior browser run recorded a responsive route matrix: 11 authenticated user routes at 360×800, 390×844, 768×1024, 1280×900 and 1440×900 (55 route/viewport checks), plus four public/auth routes at those five sizes (20 checks). It recorded no horizontal overflow or unexpected redirects. The matrix was not repeated in this final continuation.
- Mobile navigation drawer: opened and closed on the health page at 360px; Escape-key dismissal was **NOT TESTED**.
- Prior browser run recorded no browser console errors or warnings in its recognition and signed-out sessions. Console/network inspection was not repeated in this final continuation.
- A fresh browser session could not be opened during this continuation: the browser provider reported local browser access unavailable, and attaching to the existing Chrome window failed. Therefore no new viewport, console, network, or browser workflow results are claimed here.
- Backend logs: startup succeeded for isolated MongoDB/PostgreSQL. Expected unauthenticated 401 probes were present. One recognition 503 occurred while the classifier was unavailable during setup; after starting the model service, the authenticated image request succeeded. No unexplained 500 response was observed in the reviewed output.
- The isolated test suite rolled migrations back and left its newly created regression DB's public schema empty. Existing isolated browser test services were not altered by the final suite.

## Remaining verification gaps

- Authorized admin browser UI, admin dashboard counts versus database counts, and browser audit-log refresh/pagination remain **NOT TESTED**; admin API access was tested with synthetic accounts over HTTP.
- `wellora` PostgreSQL migration state was verified read-only. The production MongoDB was not queried; no persistent user counts were compared.
- Browser print-to-PDF, recommendation feedback/save controls, and acknowledgment of a populated nutrient alert remain **NOT TESTED**. Health records, regular meal, plan, and settings mutation workflows were browser-tested as described above.
- No real-food recognition accuracy or OOD rejection evaluation was performed.

