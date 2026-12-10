# WELLORA Implementation Report

## Continuation update — 2026-12-08

This continuation made focused authentication, onboarding, AI configuration, and recommendation fixes while preserving the existing architecture and uncommitted changes.

- Registration password validation now has a seven-character minimum on both frontend and backend. Existing complexity and bcrypt byte-limit rules remain. Registration no longer authenticates automatically; the user must sign in on `/login` after account creation.
- Health onboarding now has eight resumable steps for current/goal weight, height, gender, optional equation coefficient, date of birth, five activity levels, workout duration/frequency, goals, food preferences, safety questions, and review. Answers remain in MongoDB. PostgreSQL baseline measurements, versioned estimated goals, and retry-safe cross-database completion are not implemented; migration 010 was not applied.
- Express development configuration defaults the optional AI service URL to loopback port 8001. Production still requires an explicit URL. Live local inference and authenticated Express proxy smoke requests passed using a generated synthetic image; this does not measure food recognition accuracy.
- Fixed recommendation eligibility to pass date of birth, gender, body goal, and workout details to the current assessment completion policy. This restored recommendations for completed assessments and cleared the recommendation integration regression.
- Fixed estimate eligibility in `healthAssessmentService`: nested Mongoose assessment fields were omitted by direct object spread, causing a false safety hold and unavailable maintenance estimate. The service now serializes settings to a plain object. The focused MongoDB integration test passed (6/6), and an isolated browser run confirmed the corrected 1,610 kcal REE / 2,500 kcal maintenance example appears in onboarding and Dashboard without changing configured goals.
- Full backend suite before the estimate serialization fix: **84 passed, 0 failed, 0 skipped** against disposable MongoDB/PostgreSQL instances. After the final fix, the focused integration suite passed **6/6**. Backend build, frontend build/typecheck, and diff whitespace checks passed; frontend lint exits successfully with 12 warnings.
- Limited isolated browser smoke passed for public landing, sign-up to manual login, session restoration after refresh, full onboarding completion, estimate display, logout, and protected-route redirect. PostgreSQL-dependent Dashboard panels could not load in the isolated backend, and no responsive viewport matrix, meal/recognition UI, or admin browser tests were performed. See the page-by-page audit and test report.

**Audit date:** 2026-12-07  
**Status:** PARTIAL — the existing platform is substantial, but production-ready end-to-end completion is not verified.

## Existing implementation

- React, TypeScript, Vite, Tailwind v4, React Router, TanStack Query, Recharts, Axios, and Lucide frontend.
- Express 5/TypeScript backend with MongoDB authentication, bcrypt password hashing, HttpOnly JWT cookies, CSRF, input validation, security headers, CORS, and rate limits.
- MongoDB-backed profile/preferences, legacy meal journal, analytics, recommendations/feedback, and hybrid unplanned-meal detail supplements.
- PostgreSQL migrations and repositories for relational identity, goals, user food catalog, regular/hybrid meals, exercise, body metrics, nutrient alerts, manually recorded hunger patterns, nutrition snapshots, and outbox coordination.
- PostgreSQL migration 008 and owner-scoped CRUD for manually recorded water intake, surfaced as a separate Dashboard health card.
- PostgreSQL migration 009 and owner-scoped meal-plan CRUD, surfaced on a weekly `/meal-plans` page. Plans do not enter the meal journal or nutrition totals.
- FastAPI/PyTorch EfficientNet-B0 classifier and authenticated Express proxy. The model outputs candidate food classes only; it does not estimate portion size or nutrition.
- Health assessment/onboarding, dashboard, Quick Log, Meal Log, Patterns, Recommendations, Settings, recognition, admin and source-aware Reports routes exist in code.

## Changes completed in this work segment

- Added [`WELLORA_COMPLETE_PROJECT_AUDIT.md`](./WELLORA_COMPLETE_PROJECT_AUDIT.md), documenting feature status, blockers, architecture inconsistencies, test evidence, and implementation order.
- Added the source-separated `/reports` page, route, sidebar link, and print stylesheet. It reads existing authenticated APIs and keeps Mongo legacy, PostgreSQL regular, and hybrid unplanned sources separate. Users can use the browser print dialog to save as PDF. It does not generate a server-side PDF or combine source totals.
- Corrected two TypeScript integration errors in the report page and prevented invalid over-one-year custom ranges from issuing data requests.
- Added the additive `008_water_intake_logs` migration, parameterized owner-scoped CRUD/filter/pagination repository, validation, authenticated CSRF-protected API, React Query integration, and a responsive Dashboard card. Water amounts are logged in millilitres without a daily target or inclusion in meal-nutrition totals.
- Added isolated PostgreSQL API/schema regression checks for water validation, pagination/range totals, CRUD, CSRF, user isolation, rollback guard, rollback, and reapplication. The persistent application database was not migrated.
- Added the separate `meal_plan_entries` migration, owner-scoped API/repository, strict title/category/time validation, pagination and date/category filters, public UUID responses, and React Query-backed weekly planner. Planned items remain separate from logged meals and nutrient totals. Database integration tests include CRUD, CSRF, foreign-owner isolation, range/category filters, migration guard, rollback, and reapplication; the persistent application database was not migrated.
- Added a protected `/health` page and sidebar entry that surface the existing exercise, body-measurement, water, and nutrient-alert controls without creating new data stores or schema changes. The page reuses the Dashboard panels and is covered by frontend typecheck/build; the current browser has no authenticated session, so panel workflows and responsive layouts remain unverified.

## Status summary

| Area | Status | Verification / limitation |
|---|---|---|
| Frontend TypeScript and production build | COMPLETE | `npx tsc -b` and `npm run build` passed. |
| Backend TypeScript and production build | COMPLETE | `npm run typecheck` and `npm run build` passed. |
| Backend automated suite | COMPLETE for automated suite | Latest run: 74 passed, 0 failed, 1 intentional PostgreSQL skip because test-database variables were unset. The separate prior isolated PostgreSQL 19 run passed 76 with 0 skips. MongoDB tests used unique test databases; no app DB was touched. |
| MongoDB authentication persistence | PARTIAL | Source flow and isolated Mongo tests passed; current browser had no test session for real user workflow. |
| PostgreSQL application integration | PARTIAL | On 2026-12-07, the configured application target was verified as `wellora`; migrations 001–006 are checksum-verified applied and 007–009 are pending. Read-only identity checks found four MongoDB users, one corresponding relational mapping, three users without mappings, zero dangling mappings, and no PostgreSQL password hashes. API health checks report both databases connected. Authenticated browser workflows are not verified. |
| Hybrid meal persistence | PARTIAL | Outbox/idempotency implementation exists and both databases report connected. End-to-end authenticated synchronization was not exercised in this verification. |
| Source-separated reporting | PARTIAL | Page builds and is protected by route; authenticated queries, report contents, and print output were not browser-verified without a test session. |
| Patterns R1–R5 engine | NOT IMPLEMENTED | Minimum evidence thresholds/semantics require an approved specification; do not invent thresholds. |
| Meal image classification | PARTIAL | Classifier and proxy exist; historical 15-image spot check was weak and no calibrated OOD detector exists. |
| Portion estimation and comprehensive nutrient source | NOT IMPLEMENTED | No supported portion model or licensed comprehensive catalog configured. |
| Water logging | PARTIAL | Migration 008 and authenticated CRUD/UI pass isolated PostgreSQL integration tests. Migration 008 is pending in local `wellora`, so persistent water CRUD is not enabled there. No hydration target is calculated. |
| Meal planning | PARTIAL | Migration 009, owner-scoped CRUD/filter API, and weekly timezone-aware UI pass isolated PostgreSQL integration tests. Migration 009 is pending in local `wellora`; authenticated browser verification is outstanding. Planned intentions remain separate from logged meals and nutrition totals. |
| Health tracking page | PARTIAL | Protected `/health` route now provides a dedicated entry to the existing exercise, body metric, water and nutrient-alert panels. Typecheck/build pass; live authenticated browser and persistent database workflows remain unverified. |
| Nutrient alert recalculation | PARTIAL | Forward migration 007 passed in an isolated PostgreSQL 19 integration run. It is pending in local `wellora`, so the refreshed trigger/recalculation behavior is not active there; historical alert dates remain unknown. |
| PDF export | PARTIAL | Browser print-to-PDF only; no server-generated PDF/chart export. |

## Remaining risks

1. Review pending migrations 007–009 and apply them to local `wellora` only through the documented migration process and a verified target; do not use the application database for schema tests.
2. Specify R1–R5 evidence thresholds and persist explainable generated evidence.
3. Define safe recalculation/reconciliation for alerts on meal edits, deletes, and goal changes.
4. Validate a licensed nutrition catalog and attribution workflow before claiming verified nutrient accuracy.
5. Evaluate classifier quality on a sufficiently large independent labeled set and separately test non-food rejection. Do not overwrite the existing checkpoint.
6. Authenticated browser verification is still required for `/health`, water, exercise, body metrics, nutrient alerts, and meal planning after the required migrations are applied.
7. Repeat authenticated browser tests and responsive checks at 360, 390, 768, 1280, and 1440 px with an isolated test account.

See [`WELLORA_TEST_REPORT.md`](./WELLORA_TEST_REPORT.md), [`WELLORA_SETUP_GUIDE.md`](./WELLORA_SETUP_GUIDE.md), [`WELLORA_API_DOCUMENTATION.md`](./WELLORA_API_DOCUMENTATION.md), and [`WELLORA_DATABASE_DOCUMENTATION.md`](./WELLORA_DATABASE_DOCUMENTATION.md).

## Verification addendum — 2026-12-07

- A guarded read-only query confirmed `current_database() = wellora`; migration status reports 001–006 applied with matching checksums and 007–009 pending.
- Read-only identity checks found four MongoDB users, one corresponding PostgreSQL mapping, three users without mappings, zero dangling mappings, and zero PostgreSQL password hashes. No account identifiers or credentials were included in this report.
- `GET /api/health` and `GET /api/health/db` returned HTTP 200; the dependency endpoint reported both MongoDB and PostgreSQL connected. Earlier in this work the backend was not reachable from the sandboxed shell; the successful request was run through the approved local-network path.
- The operator reported that the outbox polling warning disappeared after restarting the backend. Current health confirms PostgreSQL connectivity; backend logs were not inspected to independently verify that warning state.
- The browser's direct `/health` navigation returned to `/` and displayed the sign-in page. No authenticated session was available. Exercise, body-measurement, water, and nutrient-alert panel workflows and the 360/390/768/1280/1440 responsive sizes therefore remain **NOT TESTED** in the browser. No defects were visually confirmed, so no speculative UI changes were made.
- Migration status inspection ran a backend TypeScript build as part of `npm run db:migrate:status`; no migration or record was changed. Current full build/test results are recorded in the test report.
