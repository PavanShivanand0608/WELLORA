# PNWMS Platform Expansion Plan

**Prepared:** 2026-12-02  
**Purpose:** Extend the existing PNWMS application incrementally. This is an implementation roadmap, not a claim that the planned capabilities are complete.

## Existing implementation inventory

| Area | Current implementation | Status against the requested platform |
|---|---|---|
| Authentication | Express + TypeScript, MongoDB `users`, bcryptjs password hashes, JWT HttpOnly cookies, CSRF protection, registration/login/session restoration/logout | Implemented. New registrations now continue to the guided health assessment; existing login behavior remains unchanged. |
| Profile and preferences | MongoDB `User` holds profile and equation coefficient. MongoDB `UserSettings` holds resumable health-assessment answers, safety responses, goal preference, and existing dietary preferences. | Phase A implemented. Partial saves resume; profile/assessment writes validate stored goal/weight consistency. |
| Nutrition goals | PostgreSQL `health_goals` is authoritative when PostgreSQL is configured; the table permits nullable calorie and macro goals. Settings can update goals. | Existing user-configured target remains authoritative. Phase A adds a Mifflin–St Jeor maintenance estimate that the user may explicitly save as a configured calorie target; no automatic loss/gain target is prescribed. |
| Food catalog and regular meals | PostgreSQL catalog, authenticated user-owned/shared catalog access, structured meal CRUD, nutrition snapshots, and migration 006 nullable nutrient/provenance fields exist. | Partially implemented: nullable micro-nutrients and unknown/user-entered/verified provenance states are represented, but no independently sourced licensed dataset is configured. |
| Unplanned meals | PostgreSQL meal row plus MongoDB supplement, idempotency/outbox/reconciliation, legacy Mongo meal path, and source-separated Meal Log are present. | Implemented for persistence; photo selection/recognition is not part of this flow. |
| Health records | PostgreSQL exercise logs, body metrics with nullable per-measurement height, nutrient alerts, and hunger-pattern endpoints/repositories exist. Dashboard includes exercise/body-metric/alert controls and weight/BMI histories. | Partially implemented. Weight history supports 7/30/90/180-day and bounded custom ranges; no dedicated long-term goal progress report exists. |
| Dashboard and analytics | Dashboard shows MongoDB-only legacy journal analytics and configured goals, PostgreSQL-only micronutrients, separately sourced health records, and distinct PostgreSQL regular/hybrid meal subtotals. Patterns uses its existing recorded-data analytics. | Partially implemented. 7/30/90/180-day and bounded custom trend windows exist. Cross-store meal totals are intentionally not combined; PostgreSQL subtotals do not appear in the legacy Mongo analytics trend. |
| Recommendations | Explainable rule/data-based food ideas, saved/feedback state, dietary/allergy filtering, and general versus personalized sections exist. | Phase A gates personalized recommendations on a completed eligible health assessment; general suggestions remain separately available. Energy target use and micronutrient coverage remain outstanding. |
| Image classification | Standalone FastAPI EfficientNet-B0 service loads the 197-class checkpoint once and returns top-three classes/confidence. An authenticated Express proxy and React upload/preview/manual catalog selection flow exist. | Partially implemented. Single-label provisional classification only; no food-vs-nonfood detector, mixed-plate recognition, physical portion estimator, or nutrition prediction. User must choose a catalog entry and serving amount. |
| AI quality evidence | Existing AI report records a 15-photo convenience spot check (33.33% top-1, 46.67% top-3), one cat OOD example, and missing training/test manifests. | Insufficient to claim reliable recognition or calibrate rejection. `pnwms_197_best.pth`, `pnwms_197_latest.pth`, and the class mapping must remain unchanged. |
| Administration | Admin APIs and pages exist for users, catalog, recognition/service health, system, and audit log. | Partially verified. Prior QA has backend coverage; actual admin visual/browser and audit-database checks remain outstanding. |

The provenance report `docs/PNWMS_TRAINING_PROVENANCE_REPORT.md` was not present during inspection. The classifier source and `docs/PNWMS_AI_MODEL_IMPROVEMENT_REPORT.md` confirm there is no training dataset, split manifest, training transform implementation, or representative held-out evaluation in this workspace.

## Data ownership rules

- MongoDB remains authoritative for authentication, the user profile, assessment answers/safety status, and dietary preferences.
- PostgreSQL remains authoritative for relational food catalog entries, health goals, regular meal logs/nutrition snapshots, exercise logs, body metrics, nutrient alerts, and relational pattern records.
- Existing legacy MongoDB meal and hybrid unplanned-meal paths remain intact. Do not union their analytics with PostgreSQL records without explicit source accounting and duplicate prevention.
- AI classification results are provisional predictions. A user must confirm/correct the food and select a catalog record before nutrition can be calculated. Portion is user-confirmed unless a separately validated estimator is built.
- Missing nutrient values remain `NULL`/unknown; they are never silently converted into zero.

## Phase A implementation record — health assessment

Implemented in the current working tree:

- New registrations navigate to authenticated `/onboarding`; existing sign-in still navigates to `/dashboard`. A Settings link allows later edits.
- An owner-scoped MongoDB health assessment API stores age, equation coefficient, measurements, activity, safety answers, goal preference/target/timeline, and reviewed food preferences. Partial updates preserve omitted fields.
- A pure calculation service provides BMI and age-appropriate adult interpretation, Mifflin–St Jeor REE estimates for the source equation's stated adult age range, and documented activity-factor maintenance estimates. Under-20 BMI categories and unsafe/unsupported calorie outputs are withheld. Weight-loss/gain calorie targets are not automated.
- Personal recommendations are server-gated until the assessment is complete, the user is at least 20, and safety questions are answered NO. General ideas remain separate.
- The maintenance estimate can be explicitly saved through the existing PostgreSQL goal path; it is not written to a parallel MongoDB goal source.
- Focused tests cover the calculation boundaries, owner/CSRF validation, persistence, recommendation gating, and merged target/current-weight validation.

Verification record: backend TypeScript build passed; focused tests passed (11/11) against a uniquely named isolated MongoDB test database, which the test cleaned up; frontend TypeScript and production builds passed before the final backend-only validation refinement. Browser-based registration/onboarding was not run in this execution, and PostgreSQL-backed goal saving was not live-tested because the local PostgreSQL server was unavailable on port 5432. No model files or database migrations were changed.

### Phase B implementation record — photo recognition

Implemented in the current working tree:

- Added authenticated `POST /api/recognition/predict`. It requires the verified cookie identity and CSRF, enforces rate limiting, accepts only raw JPEG/PNG bodies under a configurable byte limit, checks file signatures, applies an upstream timeout, and validates the classifier response shape/ranking before returning it. The PNWMS API does not store images or prediction history.
- Added a React photo page with camera/file selection, local preview, replace/remove, explicit consent, progress/errors, top-three provisional candidates, manual catalog search, catalog nutrition per selected serving, quantity scaling, and handoff to existing Quick Log.
- Quick Log accepts a selected catalog item and serving count from that page, but still requires the user to confirm meal date/time/category/cue and submit through the existing hybrid meal API. The authenticated backend remains the only authority for catalog ownership and nutrition snapshots.
- Updated setup/API documentation and added upload validation, authentication, CSRF, upstream failure, and output-shape tests.

Verification record: backend TypeScript build passed; focused test suite passed (13/13); full backend suite passed (69 passed, 0 failed, 1 PostgreSQL integration test skipped without `POSTGRES_TEST_*` configuration); frontend TypeScript and production builds passed; lint completed with existing warnings in unrelated modules. The recognition tests mock only the upstream classifier response. No actual food photo/browser interaction was available for this phase, so live model semantics and browser rendering remain unverified. This phase still handles one selected food/class per Quick Log entry; mixed-plate item detection and grouped meal-item persistence require a later API/data-model phase. The original model files and any database records were untouched.

### Phases C–E implementation record — nutrition details and weight history

Implemented in the current working tree:

- Additive migration `006_nutrition_detail_and_height_snapshots` adds nullable micronutrients and source-provenance fields to catalog and meal snapshots, plus nullable height snapshots to body metrics. Historical nutrient values remain `UNKNOWN`/`NULL`; no values are fabricated. Its rollback refuses to discard populated new fields.
- PostgreSQL catalog and meal repositories preserve nullable nutrient fields and source metadata; meal snapshots scale values by confirmed quantity. User-created catalog values are `USER_ENTERED`; the public API cannot self-assert `VERIFIED_SOURCE`.
- Authenticated `GET /api/postgres/nutrition-details` aggregates timezone-aware PostgreSQL regular-meal snapshots and linked hybrid unplanned rows as separate source groups, preserves unknown versus zero values, and returns nutrient coverage and hybrid sync counts. The Dashboard displays these PostgreSQL subtotals separately from MongoDB legacy totals; the Mongo supplement is not double-counted.
- The existing Dashboard health panel records height with each body measurement and derives BMI only when the individual row includes a height snapshot. Weight/BMI history supports 7/30/90/180-day and bounded custom ranges. Nutrition history also supports custom dates while remaining labeled as MongoDB legacy meal data.

Verification: backend TypeScript build passed; the full backend suite passed with local database access (69 passed, 0 failed, 1 PostgreSQL suite skipped because `POSTGRES_TEST_*` was not configured). Frontend TypeScript and production builds passed; lint completed with warnings in existing components. PostgreSQL migration 006 and aggregation were not executed against a live database in this run. Browser workflows were not run because local browser automation is unavailable in this chat.

Remaining: meals are still single-food records rather than grouped multi-item meals; no unified cross-database daily total exists; no licensed comprehensive nutrition dataset has been selected or imported. PostgreSQL aggregation/migration and browser checks still require unavailable local services. Those remain explicit limitations, not completed features.

## Proposed implementation phases and status

### Phase A — Health assessment, onboarding, and estimate service

1. Add an authenticated, resumable assessment contract using existing MongoDB profile/settings ownership.
2. Redirect newly registered accounts to onboarding; preserve login behavior for existing accounts.
3. Collect only required assessment fields plus user-selected food preferences/allergies/restrictions; avoid diagnosis details and provide a prefer-not-to-disclose path.
4. Implement pure, tested BMI and energy-estimate functions, conservative eligibility rules, documented assumptions, and an explanatory UI. Persist accepted calorie goals to the existing PostgreSQL `health_goals` source when PostgreSQL is configured; do not create duplicate goal storage.
5. Suppress personalized recommendations until the assessment is complete and safety eligibility allows them; leave general ideas available.

### Phase B — Authenticated food-photo recognition and correction

1. Add an authenticated Express proxy to FastAPI with upload limits, content/decode checks, timeout handling, CSRF, and request throttling.
2. Add a mobile-friendly upload/camera preview, replace/remove controls, progress/error states, top-three confidence display, manual correction/add/remove, and explicit user confirmation.
3. Resolve confirmed labels against PostgreSQL catalog search; do not save classifier output as nutrition data.
4. Keep the original Python API/checkpoints compatible. Since there is no calibrated OOD detector, do not claim food-presence confidence; require user confirmation for every returned label.

### Phase C — Portion and nutrient-data contract

1. Inspect serving units and existing nutrition snapshots; define unit conversions and user portion editing.
2. Add an additive PostgreSQL migration for nullable expanded nutrient fields and explicit source/provenance metadata only after selecting a licensed, quality-controlled nutrition data source.
3. Preserve unknown values; calculate nutrients only from a confirmed catalog reference and confirmed quantity.
4. Do not generate exact image-derived gram weights. A visual portion estimator is a separate experiment requiring labeled data, evaluation, uncertainty display, and manual correction.

### Phase D — Persistent meal nutrition and daily totals

1. Ensure confirmed regular/hybrid meals persist catalog reference, quantity, unit, nutrition snapshot, and prediction provenance where applicable.
2. Build source-aware daily totals that distinguish PostgreSQL regular/hybrid meals, legacy Mongo meals, unknown nutrients, and pending synchronization.
3. Add daily target/remaining summaries and per-food/per-meal nutrition details.
4. Test duplicate idempotency, edits/deletes, timezone boundaries, and cross-source de-duplication.

### Phase E — Weight tracking and progress analytics

1. Build on existing PostgreSQL body-metric CRUD for a dedicated weight history interface, corrections, and deletion.
2. Add authenticated summary endpoints/charts for 7/30/90-day, six-month, and bounded custom ranges; calculate BMI only when a corresponding valid height exists.
3. Avoid implying short-term weight fluctuations prove long-term progress; provide explicit empty states and source/timezone labels.

### Phase F — Recommendation and dashboard alignment

1. Use accepted PostgreSQL goals, confirmed nutrition records, and MongoDB diet preferences as separately declared sources.
2. Enforce assessment completion/safety gating and allergy/restriction exclusion on every personalized suggestion.
3. Add micronutrient comparisons only where reference values and catalog coverage are both supported; describe values as recorded estimates, never deficiency diagnoses.
4. Keep patterns association-based and explainable; do not describe the closed-set classifier as a general AI nutrition system.

### Phase G — Admin, security, and end-to-end verification

1. Add only privacy-safe recognition telemetry (counts/failure categories; no image bodies or unnecessary health data).
2. Verify access controls, user isolation, CSRF, file abuse controls, admin auditing, and safe API errors.
3. Run backend and frontend tests/build/lint, isolated Mongo/PostgreSQL integration, live AI HTTP checks, actual browser flows, and responsive checks.
4. Update API/setup/schema/model-limitation documentation and publish an evidence-based QA report; do not deploy or commit/push.

## Dependencies and blockers

- **Dataset/provenance:** representative food and non-food validation sets, labels, and training preprocessing are absent; no model retraining, confidence threshold, or OOD rejection claim is justified.
- **Nutrition source/licensing:** the repository does not identify a complete verified nutrient database with micronutrients, serving units, and usage/license terms. Do not manufacture this dataset from food names.
- **Portion estimation:** no image-based portion estimator exists. A single RGB image cannot reliably establish physical scale; user confirmation is required.
- **Database availability:** prior browser QA observed PostgreSQL unavailable in the local run. Real relational integration must be verified against a dedicated test database before sign-off.
- **Browser verification:** the prior browser-control session became unavailable after normal-user checks. Admin and complete responsive browser checks need an available browser session and isolated admin account.
- **Health-data privacy:** assessment answers are sensitive profile data. Keep access owner-scoped, no-store, minimally logged, and hidden from routine admin detail views.

## Health calculation references and scope assumptions

- Mifflin–St Jeor is an equation for resting energy expenditure (REE), derived in healthy subjects aged 19–78; it is an estimate, not a measured BMR. See the [original PubMed record](https://pubmed.ncbi.nlm.nih.gov/2305711/).
- CDC explains adult BMI categories are for age 20+ and that ages 2–19 require sex- and age-specific BMI-for-age percentiles; see [CDC child/teen BMI categories](https://www.cdc.gov/bmi/child-teen-calculator/bmi-categories.html) and [CDC adult BMI categories](https://www.cdc.gov/bmi/adult-calculator/bmi-categories.html). Do not assign adult categories to under-20 users without implementing the appropriate growth-chart reference data.
- NIDDK's Body Weight Planner is for adults and excludes younger, pregnant, and breastfeeding users. It also states its food-group/nutrient recommendations are not met below 1,000 kcal/day. See [NIDDK Body Weight Planner](https://www.niddk.nih.gov/bwp). That tool limitation is not a universal personal prescription; any product-level guard must explain its basis and withhold potentially unsafe outputs.

## Preservation and completion gates

- The repository had a large pre-existing dirty working tree before this plan. Do not reset, clean, stage, or overwrite it.
- Original classifier checkpoints and mapping are immutable inputs; any experiments must use a new unique directory under `ai-service/experiments/`.
- Do not edit applied migrations; future schema changes use a new additive migration with rollback and isolated-database verification.
- Complete one phase at a time. For each phase, state modified files, tests/results, unresolved blockers, and wait for confirmation before beginning the next phase.
