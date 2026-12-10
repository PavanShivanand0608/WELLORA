# PNWMS Platform Expansion — Implementation Status

**Status:** Partial implementation; not production-ready.  
**Reviewed:** 2026-12-02  
**Scope:** Incremental extensions to the existing React/Vite, Express/TypeScript, MongoDB, PostgreSQL, and FastAPI application.

## Implemented in the current working tree

- **Health assessment:** authenticated, resumable onboarding captures age, equation sex coefficient, height, weight, activity, selected food restrictions/preferences, safety responses, and weight goal details. Existing users can return through Settings. Partial saves preserve fields not submitted.
- **Estimates and safety:** a tested service computes BMI and an adult interpretation only where supported, plus a Mifflin–St Jeor resting-energy estimate and activity-based maintenance estimate for supported adults. Results are presented as estimates. It does not automatically create weight-loss/gain targets; unsupported ages or safety responses suppress personalized calorie guidance. A user can explicitly save an estimate through the existing PostgreSQL goal path.
- **Food photo flow:** an authenticated Express proxy validates JPEG/PNG bytes, applies limits and upstream timeout, and validates the FastAPI response. The frontend supports capture/upload, preview, replacement/removal, consent, top-three provisional classifications, catalog search/correction, serving quantity selection, and handoff to Quick Log.
- **Nutrition provenance:** migration 006 adds nullable nutrient fields, source status and metadata, and optional height snapshots for body metrics. Unknown values remain null; user-entered catalog values are not marked verified. There is no backfill of invented micronutrients.
- **Weight history:** PostgreSQL body-metric entry stores height with the measurement when supplied. History and BMI are shown only for rows with that height snapshot. Dashboard charts support 7, 30, 90, 180-day, and bounded custom ranges.
- **Source-aware Dashboard details:** the legacy summary/trend remains explicitly MongoDB-backed. A separate API/UI now displays PostgreSQL regular-meal totals and linked hybrid Quick Log totals as separate subtotals, including hybrid sync counts. MongoDB supplements are not counted again. Missing nutrients remain distinct from zero.
- **Existing application:** the current authentication, meal, patterns, settings, recommendation, health tracking, and admin modules remain in the project; no existing model checkpoint was changed.

## Data ownership

| Data | Authoritative store | Notes |
|---|---|---|
| Authentication, profile, health assessment answers, dietary preferences | MongoDB | Existing user identity remains the authentication principal. |
| Goals, food catalog, regular meal logs and nutrition snapshots | PostgreSQL | Nutrition snapshots preserve catalog values at meal time. |
| Hybrid unplanned Quick Log | PostgreSQL canonical event + outbox; MongoDB supplement | The supplement supports existing context/legacy behavior and is not a second meal. |
| Legacy meal journal and existing pattern/recommendation services | MongoDB | These are not silently merged with PostgreSQL records. |
| Exercise, body metrics, nutrient alerts, user-entered hunger patterns | PostgreSQL | Owner-scoped records. |
| AI class result | FastAPI model response | Provisional class prediction only; it does not estimate portion or nutrition. |

## Verification performed for this status

| Check | Result |
|---|---|
| Backend TypeScript build | **PASS** |
| Backend test suite | **PASS:** 69 passed, 0 failed; one PostgreSQL integration suite skipped |
| Frontend TypeScript build | **PASS** (`npx tsc -b`) |
| Frontend production build | **PASS**; no chunk exceeded Vite's 500 kB advisory |
| Frontend lint | **PASS with warnings** in existing effects, context exports, recommendation hook dependencies, and memoization |
| PostgreSQL live integration | **NOT RUN:** local `127.0.0.1:5432` did not respond and isolated `POSTGRES_TEST_*` configuration was unavailable |
| Browser end-to-end/responsive verification | **NOT RUN:** browser control is unavailable in this environment |
| Live semantic AI evaluation on actual food photos | **NOT RUN:** no labeled food-image set was available in the workspace |
| `git diff --check` | **PASS** |

The backend tests used uniquely named, isolated MongoDB test databases and cleaned test-created data. They did not use the development or production database. The PostgreSQL repository and migration have compiled, but the new SQL aggregation has not been run against a live PostgreSQL server in this execution.

## Limitations and outstanding work

1. **Nutrition database:** no licensed, quality-controlled comprehensive food dataset is configured or imported. Catalog values are user-entered unless a future independently verified source is added. Do not claim broad vitamin/mineral coverage.
2. **Portion estimation:** no visual portion estimator exists. A single RGB photo does not provide reliable physical scale. Users select a catalog food and enter/confirm serving quantity.
3. **Recognition reliability:** the classifier is closed-set and does not reject non-food images. A previous 15-image spot check recorded 33.33% top-1 and 46.67% top-3; this small sample is not a representative evaluation. No thresholds or accuracy improvements are claimed here.
4. **Single item per event:** the recognition/Quick Log path handles one confirmed food catalog item per event. Mixed plates and grouped meals need a later multi-item contract.
5. **Source totals:** the Dashboard does not present a single combined total across legacy MongoDB, PostgreSQL regular, and hybrid sources. This avoids double counting until legacy-event identity and date-boundary reconciliation are defined and tested. PostgreSQL regular/hybrid subtotals are displayed separately; the primary legacy chart remains MongoDB-only.
6. **Hybrid corrections:** hybrid meal edit/delete operations are not available through the existing contract. The UI must not imply these actions are supported.
7. **Health guidance:** the implemented calculation offers a supported adult maintenance estimate, not a prescription. It does not calculate a weight-loss or weight-gain calorie target. Adult BMI categories are withheld for users under 20; no pediatric percentile reference data is configured.
8. **Micronutrient interpretation:** there is no reference-intake comparison or deficiency assessment. A recorded value is not an assessment of adequacy.
9. **Operational verification:** migration 006, PostgreSQL ownership, live database queries, actual browser flows, responsive layouts, and current model predictions still require an isolated PostgreSQL test database, available browser control, and labeled image data.
10. **Admin QA:** this execution did not perform live admin dashboard comparisons or database-persisted activity-log verification; earlier QA documentation should be treated as historical evidence, not a current live check.

## Safe verification commands

From `backend/`, configure dedicated MongoDB test settings and a separate empty PostgreSQL test database before running integration tests:

```sh
npm run build
npm test
```

From `frontend/`:

```sh
npx tsc -b
npm run build
npm run lint
```

PostgreSQL tests require the `POSTGRES_TEST_*` variables and an isolated database named with the project test suffix. Do not point destructive integration tests at development or production data. Review the migration guide in [`backend-setup.md`](backend-setup.md) before applying migration 006.

## Current readiness

The work is suitable for continued development and a carefully scoped technical demo when required services and test data are available. It is **not** ready for production deployment or for claims of accurate image-based nutrition, automatic portion estimation, comprehensive verified nutrition data, or unified cross-database calorie totals. No deployment, commit, or push was performed for this status update.
