# WELLORA Complete Project Audit

## Verification update — 2026-12-08

The latest code-level and isolated integration verification for authentication, onboarding, recommendations, and AI recognition is recorded in [`WELLORA_TEST_REPORT.md`](./WELLORA_TEST_REPORT.md). The route-by-route status is in [`WELLORA_PAGE_BY_PAGE_AUDIT.md`](./WELLORA_PAGE_BY_PAGE_AUDIT.md), and fixed/outstanding defects are listed in [`WELLORA_BUG_REPORT.md`](./WELLORA_BUG_REPORT.md).

- Backend automated suite before the final estimate serialization fix: **84 passed, 0 failed, 0 skipped**, run against disposable MongoDB and PostgreSQL instances. Focused post-fix assessment integration passed **6/6**. The existing MongoDB on port 27017 and populated PostgreSQL database were not used.
- Backend typecheck/build, frontend production build (which includes `tsc -b`), and `git diff --check`: **passed**. Frontend lint exits successfully with **12 warnings**.
- Registration uses a seven-character minimum while retaining complexity and bcrypt byte-limit checks. Signup creates an account without an auth cookie; manual login is covered by backend integration tests.
- A focused isolated browser smoke covered public landing, signup-to-login, login, resumable eight-step onboarding, estimate review, dashboard estimate, refresh session restoration, logout, and one protected-route redirect. PostgreSQL-dependent dashboard panels were unavailable in the isolated browser backend; responsive sizes and other pages were not covered.
- Development AI configuration defaults to loopback port 8001 only in development. Real local FastAPI health/prediction requests and an authenticated Express proxy request passed with a generated image. This confirms connectivity and response shape only; no semantic food accuracy is claimed.
- The full suite exposed and fixed recommendation eligibility using the old assessment fields. The current recommendation integration test passes after a complete assessment.
- Browser review exposed a nested-Mongoose serialization bug that withheld an eligible estimate. `healthAssessmentService` now converts settings to a plain object; the focused MongoDB integration passed 6/6 and the browser confirmed the corrected estimate.
- The application database was not queried or modified in this work segment; the database evidence below remains dated 2026-12-07.
- Onboarding saves the expanded assessment in MongoDB, but retryable cross-database completion, PostgreSQL baseline measurement, and historical estimated-goal persistence are not implemented here. Migration 010 was not applied.

Earlier database statements below are historical and should not be read as a fresh database check on 2026-12-08.

**Reviewed:** 2026-12-07  
**Branch:** `pavanworks`  
**Overall status:** PARTIAL — the local PostgreSQL connection and core schema are verified; three forward migrations and authenticated health-page browser verification remain outstanding, alongside broader platform gaps.  
**Scope:** Read-only repository and database inspection plus builds/tests noted below. Existing dirty changes were preserved. No commit, push, deployment, destructive database command, or migration was performed.

## Executive summary

WELLORA is an existing React/Vite frontend, Express/TypeScript backend, MongoDB/Mongoose authentication and legacy-data store, PostgreSQL relational store, and standalone FastAPI/PyTorch image classifier. It is not the original FastAPI-backend scaffold described in early sections of `instruction.md`; that backend checklist is superseded by the current Express implementation and later architecture decisions.

Registration duplicate detection correctly runs against MongoDB, the authentication authority. On 2026-12-07, the configured PostgreSQL target was guarded with `current_database() = wellora`; the migration-status command found 001–006 applied with current checksums and 007–009 pending. Read-only identity checks found four MongoDB users, one matching PostgreSQL identity mapping, three MongoDB users without a mapping, zero dangling mappings, and zero PostgreSQL password hashes. The backend's sanitized `/api/health` and `/api/health/db` endpoints returned HTTP 200, reporting MongoDB and PostgreSQL connected. The browser session was signed out, so protected health panels were not visually or interactively verified.

The repository includes user registration/login/session restoration, health onboarding and estimates, PostgreSQL food/regular-meal/health-record APIs, MongoDB legacy meals and analytics, an outbox-backed hybrid unplanned-meal path, recommendations, admin APIs/UI, and a user-facing image-recognition page/proxy. A source-separated Reports page provides browser print/Save as PDF rather than a server-generated PDF. Migration 008 and an authenticated water-intake CRUD card pass the disposable PostgreSQL integration suite, but migration 008 is not applied to a persistent application database. Migration 009 and the authenticated weekly meal planner are implemented in code and passed isolated database/API integration tests; authenticated browser behavior remains unverified. Significant gaps remain: no generated R1–R5 pattern pipeline, single-food meal records, no calibrated non-food rejection, no verified comprehensive nutrition dataset, no current live PostgreSQL application workflow, and incomplete authenticated browser/responsive evidence.

## Architecture and ownership

| Concern | Current owner | Audit finding |
|---|---|---|
| Authentication, password hashes, profile, preferences, assessment | MongoDB `wellora.users` and `usersettings` | MongoDB remains authoritative. Password hashes are bcrypt-protected and are not copied to PostgreSQL. |
| Relational identity mapping | PostgreSQL `public.users.mongo_user_id` | Idempotent provisioning code exists, with transaction/advisory lock and `password_hash = NULL`. The current local database has one mapping; no PostgreSQL password hashes were found. |
| Nutrition goals | PostgreSQL `health_goals` when configured | MongoDB fallback remains in use when PostgreSQL is disabled. The local process currently has no configured source switch to PostgreSQL. |
| Food catalog, regular meals, nutrition snapshots | PostgreSQL | Authenticated owner/shared catalog and structured meal APIs exist. No licensed verified catalog import is configured. |
| Legacy meal journal and legacy pattern analytics | MongoDB `meals`/`nutritions` | Kept separate from relational and hybrid records. Existing analytics do not automatically include PostgreSQL history. |
| New hybrid unplanned meals | PostgreSQL `meal_logs`, nutrition snapshots, idempotency ledger and outbox; MongoDB `unplanned_meals` supplement | PostgreSQL is canonical; supplement is not a second meal. Outbox worker and reconciliation tooling exist. Hybrid edit/delete APIs are not exposed. |
| Exercise, body metrics, alerts, manual hunger observations | PostgreSQL | Owner-scoped CRUD APIs and dashboard health panels exist. |
| Rule-generated patterns/recommendations | Intended PostgreSQL tables | Manual hunger-pattern CRUD and MongoDB analytics exist; the documented R1–R5 generator/evidence pipeline is absent. |
| AI recognition | FastAPI checkpoint service | Returns closed-set class candidates only. Express proxy and React upload/preview/manual catalog-selection flow exist; nutrition and portions come from user confirmation/catalog, not the model. |

## Requirement status matrix

| Area | Status | Evidence and remaining work |
|---|---|---|
| Registration, login, logout, session restoration, CSRF | **PARTIAL** | Express auth and Mongo persistence, bcrypt, JWT HttpOnly cookies, CSRF, protected APIs and tests exist. Isolated browser confirmed signup prompts manual login, login/session restoration works, logout returns to login, and a protected dashboard redirects when signed out. Negative/expired-session UI cases remain untested. |
| MongoDB-to-PostgreSQL identity mapping | **PARTIAL** | Idempotent reconciliation runs after registration, login, and `/api/auth/me`; PostgreSQL failures defer safely. One relational mapping exists in local `wellora`; no account identifiers were included in this audit. |
| PostgreSQL connection, migrations and diagnostics | **PARTIAL** | Independent pool and migration runner exist. Local `wellora` was verified read-only; 001–006 applied with matching checksums, 007–009 pending. Sanitized API health reports PostgreSQL connected. No migrations or records were changed. |
| Resumable health onboarding and estimates | **IMPLEMENTED IN CODE; LIVE UI PARTIAL** | Isolated browser completed all steps and showed BMI 23.5, REE 1,610 kcal, and maintenance 2,500 kcal for the synthetic example. A Mongoose nested-document spread bug was fixed and rechecked. PostgreSQL baseline/goal-history save is not implemented; migration 010 remains unapplied. Estimates are not medical prescriptions. |
| Food catalog and nutrition | **PARTIAL** | Search/CRUD, servings, snapshots, nullable additional nutrients/provenance and ownership exist. Comprehensive licensed/verified source, attribution record, and broad micronutrient coverage are missing. |
| Regular meal CRUD | **PARTIAL** | PostgreSQL CRUD and snapshot persistence exist; the app database connection is live. Authenticated browser CRUD was not exercised in this pass. Entries represent one food item; grouped/multi-item meals are not modeled. |
| Hybrid Quick Log synchronization | **PARTIAL** | Idempotency, PostgreSQL transaction/outbox, bounded retry, Mongo supplement upsert and pending/completed status exist. No hybrid edit/delete route. Runtime synchronization was not re-tested against the populated test DB. |
| Legacy meals and source-aware Meal Log | **IMPLEMENTED IN CODE; LIVE DB PARTIAL** | Mongo legacy, PostgreSQL regular and hybrid sections are separate; the supplement is not double-counted. Browser and actual PostgreSQL records were not verified in this pass. |
| Food photo recognition | **PARTIAL** | FastAPI service, authenticated Express proxy, upload checks, preview, top-three labels, manual catalog correction and Quick Log handoff exist. No mixed-plate detection, portion estimator, or model-derived nutrition. |
| Recognition quality and non-food handling | **BLOCKED** | Prior 15-photo spot check: 33.33% top-1, 46.67% top-3; one cat image was classified as food. It is a small convenience sample, not a benchmark. No representative labeled dataset or calibration data exists; no safe OOD threshold is justified. |
| Exercise and body metrics | **PARTIAL** | PostgreSQL CRUD APIs and controls/history exist; protected `/health` exposes exercise, body metrics, water, and nutrient alerts. The existing applied schema supports exercise/body records. Browser workflows and responsive layouts were not tested because the session was signed out. BMI is shown only where a corresponding height snapshot exists. |
| Nutrient alerts | **PARTIAL** | Migration 007 recalculation logic passed migration/trigger/rollback tests in an isolated PostgreSQL 19 cluster. It is pending in local `wellora`, so that trigger update is not active there. Existing alert dates remain unknown and the SQL alert view uses UTC dates. |
| Patterns and R1–R5 | **NOT IMPLEMENTED as engine** | MongoDB observational analytics and manual PostgreSQL hunger observations exist. No persisted generated R1–R5 evidence/recommendation pipeline. `instruction.md` has rule definitions, but the phase contract leaves minimum sample thresholds and some semantics unresolved; do not invent them silently. |
| Recommendations | **PARTIAL** | Explainable rule/data-based suggestions, preference/allergy filters, feedback and save state exist. Full R1–R5 evidence chain, coverage of verified micronutrients and comprehensive catalog-backed alternatives are absent. |
| Dashboard and analytics | **PARTIAL** | Source labels, legacy Mongo trends, and separate PostgreSQL regular/hybrid totals exist in code. No unified totals are calculated. Timezone-aware Mongo analytics coexist with UTC PostgreSQL views. |
| Water tracking | **PARTIAL, implemented in code** | Additive migration 008, owner-scoped API CRUD, amount/date validation, range aggregation, pagination, CSRF, and Dashboard card pass isolated integration tests. Migration 008 is pending in local `wellora`; authenticated browser verification was not performed. User-recorded millilitres only; no hydration target. |
| Meal planning | **PARTIAL, implemented in code** | Migration 009 and owner-scoped API/UI pass isolated tests. Migration 009 is pending in local `wellora`; authenticated browser verification remains outstanding. Plans are excluded from meal logs and nutrition totals. |
| PDF reports/exports | **PARTIAL** | `/reports` presents a date-ranged, source-labeled view of legacy Mongo meals, PostgreSQL regular/hybrid meals, daily calories, exercise, body metrics, and user-configured goals. It uses the browser print dialog for Save as PDF; there is no server-generated PDF, charts, micronutrient report, or verified authenticated data workflow in this pass. |
| Admin dashboard/security/audit | **PARTIAL** | Admin pages/APIs, RBAC, safe activity events and backend tests exist. Historical QA reported database-backed API checks, but current browser admin verification and current audit persistence were not repeated. Audit writes are MongoDB and are not atomic with PostgreSQL mutations. |
| Responsive UI and accessibility | **PARTIAL** | Responsive components and accessible controls exist. Historical browser report found right-edge clipping at 768 px; this remains unverified/fix pending. Current lint completes with 13 warnings, none in the new Reports page. |
| Documentation and report deliverables | **PARTIAL** | README, backend, API, database, expansion, model and phase-contract docs exist. The requested WELLORA audit, implementation, API, database, setup, and test reports now exist. They must be refreshed as remaining implementation and live verification proceed. `docs/PNWMS_TRAINING_PROVENANCE_REPORT.md` is absent. |

## Earlier verification evidence — 2026-12-07

| Check | Result |
|---|---|
| Backend TypeScript build | **PASS** |
| Backend automated suite | **PASS:** latest run 74 passed, 0 failed, 1 intentional PostgreSQL skip (all `POSTGRES_TEST_*` variables were unset). A separate previous run with a temporary PostgreSQL 19 cluster passed 76 tests with 0 skips. MongoDB tests used isolated random `_test` databases only. |
| Frontend TypeScript build | **PASS** (`npx tsc -b`) |
| Frontend production build | **PASS** |
| Frontend lint | **PASS with 13 pre-existing warnings** in Fast Refresh exports, state-in-effect patterns, memoization, and recommendation hook dependencies. The new meal-planning page adds none. |
| Local `/api/health` and `/api/health/db` | **PASS, read-only:** both returned HTTP 200; database health reported MongoDB and PostgreSQL connected. |
| PostgreSQL exact-target guard/migration status | **PASS, read-only:** `current_database()` was exactly `wellora`; 001–006 applied with matching checksums; 007–009 pending. |
| PostgreSQL/MongoDB identity aggregate | **PASS, read-only:** 4 MongoDB users, 1 corresponding relational mapping, 3 MongoDB users without mappings, 0 dangling mappings, and 0 PostgreSQL password-hash values. No account identifiers were disclosed. |
| Authenticated `/health` browser workflows and responsive sizes | **NOT TESTED:** direct navigation returned to the sign-in page because this browser had no authenticated session. Historical QA evidence remains in `PNWMS_COMPLETE_QA_REPORT.md`. |
| AI live semantic quality | **NOT REPEATED:** historical spot check remains the only documented real-food metric. |
| `git diff --check` | **PASS** |

Tests used uniquely named isolated MongoDB test databases and cleaned test-created databases only. PostgreSQL integration used a temporary cluster and a fresh `_test` database, rolled back all schema objects, verified the public schema empty, and removed only that cluster. No existing user record or persistent PostgreSQL database was edited. The worktree is intentionally dirty and was not reset, staged, committed, or pushed.

## Existing issues and risks

1. **Pending local migrations.** Migrations 007–009 are present in code but pending in local `wellora`; nutrient-alert recalculation changes, water-intake storage, and meal-plan storage are not enabled there yet. No migration was run.
2. **Authenticated browser evidence missing.** Direct `/health` navigation returned to sign-in. Exercise, body-measurement, water, and alert forms, plus desktop/tablet/mobile layouts, were not exercised.
3. **Alert boundaries and historical provenance.** New alerts recalculate through migration 007 on UTC dates; legacy rows lack exact window dates and remain unreconstructed. User-local reporting boundaries still differ from the UTC alert view.
4. **Pattern engine ambiguity.** Rule definitions exist, but minimum support/evidence thresholds are not approved. The Phase 5.4 contract also contains stale implementation statements that conflict with migrations 005/006 and current code.
5. **Food/nutrient quality.** Catalog values may be user-entered; no verified licensed data feed/import is configured. Unknown nutrient values must remain unknown.
6. **AI limitations.** Closed-set model predicts a food label for non-food inputs. Existing 15-image score is insufficient for broad accuracy claims or threshold calibration. Training data/provenance report is missing.
7. **Meal model limits.** One food catalog item per record; no grouped/multi-item meal schema. Hybrid update/delete is unsupported.
8. **UI feature gaps.** Meal planning is implemented in code but migration 009 is pending locally. Water logging is implemented in code but migration 008 is pending locally. A server-generated PDF workflow is absent. Historical 768 px clipping needs an authenticated responsive retest.
9. **Privacy/operations.** Sensitive assessment data stays owner-scoped; avoid adding detailed health fields to routine admin views/logs. Production readiness needs a current security review and configured shared rate-limit store if horizontally scaled.

## Recommended implementation order

1. Review migrations 007–009 and decide when to apply them to the verified local `wellora` database; keep schema tests isolated from the application DB.
2. Establish a disposable, empty PostgreSQL test database and run migrations/repositories/integration tests without touching the populated `wellora_phase511_test` or app data.
3. Apply migrations in the intended persistent development database only after verifying its exact identity; assess a separate user-local alert-boundary design without changing the existing UTC view implicitly.
4. Lock the outstanding R1–R5 threshold/semantics decisions; then implement generated/manual provenance, idempotent weekly evaluation, evidence snapshots, and recommendations.
5. Define and implement grouped multi-food meal persistence and hybrid edit/delete contracts; add a forward migration only after preserving current API compatibility.
6. After any approved migrations, verify nutrient alerts, water intake and meal planning against the persistent local database and an authenticated isolated browser account.
7. Extend the current source-labeled, browser-print report with a verified authenticated workflow, actual chart/goal summaries, and an accessible generated-PDF or browser-PDF export path; keep storage sources and time boundaries explicit.
8. Fix and browser-test the 768 px layout issue; test responsive sizes and complete normal/admin workflows with isolated identities.
9. Collect a lawful, representative food/OOD dataset and provenance; evaluate the classifier and calibration separately. Do not alter original checkpoints or claim improvement without measurements.
10. Refresh the setup/API/database/test/implementation reports as blockers are resolved and additional verified features are completed. Deployment and Git operations remain excluded.

## Verification update — 2026-12-07

- Frontend `npx tsc -b`: passed.
- Frontend `npm run build`: passed. The Reports page is emitted as a lazy-loaded `Reports` chunk (about 18.24 kB uncompressed in this build).
- Frontend `npm run lint`: completed with 13 existing warnings in other files; the Reports page produced no lint warnings after fixes.
- Backend `npm test`: 76 passed, 0 failed, 0 skipped. MongoDB integration used unique isolated `_test` databases. PostgreSQL migration integration used a fresh temporary PostgreSQL 19 cluster/database `wellora_mealplans_009_test`; migrations 001–009, water and meal-plan validation/ownership/CRUD/filtering, separation from meal logs, rollback guards, alert recalculation, rollback/reapplication passed. The suite rolled back its own schema and the temporary cluster was removed.
- Backend `npm run typecheck` and `npm run build`: passed.
- Browser: the existing local frontend loaded. Direct unauthenticated navigation to `/reports` returned to the landing/sign-in page as expected. Authenticated report data, printable output, and mobile/tablet layouts were not verified because no authorized isolated browser test session was available.
- Migration 008 was applied and rolled back only in the disposable test cluster. No persistent database was inspected or changed; no commit, push, or deployment occurred.

## Source notes

- `instruction.md`: original nine-entity schema, weekly R1–R5 definitions, and legacy phase checklist. Its early FastAPI backend plan and unchecked historical phase boxes do not match the current Express architecture.
- `docs/phase-5.4-data-contract.md`: hybrid/outbox, cue, timezone and ID design. It is labeled proposed and has stale claims that outbox/public IDs are absent, although migrations 005/006 and current code implement these pieces.
- `docs/PNWMS_PLATFORM_EXPANSION_PLAN.md` and `docs/PNWMS_PLATFORM_EXPANSION_STATUS.md`: detailed implementation/ownership and prior test limitations, dated 2026-12-02.
- `docs/PNWMS_COMPLETE_QA_REPORT.md`: historical API, admin, image and browser checks; its own addenda qualify the evidence. It documents a previous 768 px layout clipping issue.
- `docs/PNWMS_AI_MODEL_IMPROVEMENT_REPORT.md`: checkpoint/mapping compatibility and limited 15-image evaluation; representative evaluation and OOD calibration are blocked by missing data.
- `docs/PNWMS_TRAINING_PROVENANCE_REPORT.md`: absent during inspection.
