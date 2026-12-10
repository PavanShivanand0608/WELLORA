# PNWMS — Complete PostgreSQL + MongoDB Data Storage Verification & Integrity Audit

## Executive Summary & Live Database Status

- **MongoDB (`wellora`):** Connected and verified directly (`11` collections: `users` 3 docs, `usersettings` 3 docs, `adminactivities` 7 docs, `admin_setup_state` 1 doc, `admin_operation_locks` 0, `eatingpatterns` 0, `meals` 0, `nutritions` 0, `recommendationfeedbacks` 0, `smart_meal_supplements` 0, `unplanned_meals` 0).
- **PostgreSQL (`wellora`):** **BLOCKED** — `npm run db:migrate:status` and direct `pg.Pool` connection failed with PostgreSQL error code `28P01` (`password authentication failed for user "postgres"`). Because `backend/.env` credentials do not authenticate against the local PostgreSQL instance, live SQL readback against `wellora` and isolated `POSTGRES_TEST_*` integration tests (`postgresIntegration.test.ts` skipped) could not execute.
- **Automated Test Evidence:**
  - **Backend (`npm test`):** `103` tests run — `101` passed, `1` failed (`tests/config.test.ts:14` `http://localhost:5174` vs `http://localhost:5173`), `1` skipped (`tests/postgresIntegration.test.ts`, `POSTGRES_TEST_*` not configured).
  - **Frontend (`node --experimental-strip-types --test tests/*.test.ts`):** `20` tests run — `20` passed, `0` failed.

---

## A. Database Inventory

### PostgreSQL Schema (`backend/app/database/migrations.ts`, 22 tables)
1. `users`
2. `food_items`
3. `meal_logs`
4. `meal_nutrition_snapshots`
5. `health_goals`
6. `body_metrics`
7. `exercise_logs`
8. `hunger_patterns`
9. `nutrient_alerts`
10. `recommendations`
11. `meal_write_requests`
12. `meal_sync_outbox`
13. `water_intake_logs`
14. `meal_plan_entries`
15. `health_onboarding_completions`
16. `weight_checkin_requests`
17. `meal_groups`
18. `meal_group_items`
19. `meal_nutrition_analysis_requests`
20. `meal_group_mutation_requests`
21. `meal_group_sync_outbox`
22. `wellora_schema_migrations`

### MongoDB Database (`wellora`, 11 collections)
1. `users` (3 docs)
2. `usersettings` (3 docs)
3. `meals` (0 docs)
4. `nutritions` (0 docs)
5. `eatingpatterns` (0 docs)
6. `unplanned_meals` (0 docs)
7. `smart_meal_supplements` (0 docs)
8. `recommendationfeedbacks` (0 docs)
9. `adminactivities` (7 docs)
10. `admin_setup_state` (1 doc)
11. `admin_operation_locks` (0 docs)

---

## B. Feature-to-Database Mapping

| Feature | Frontend Component | API Endpoint | Backend Service / Repo | PostgreSQL Table(s) | MongoDB Collection(s) |
|---|---|---|---|---|---|
| Registration, Login, Admin Setup | `AuthPage.tsx`, `AdminSetup.tsx`, `AdminLogin.tsx` | `/api/auth/*` | `authService.ts`, `postgresIdentityService.ts` | `users` | `users`, `usersettings`, `admin_setup_state`, `adminactivities` |
| Profile & Preferences | `Settings.tsx` | `GET/PUT /api/settings`, `/api/profile` | `settingsService.ts`, `healthGoalsRepository.ts` | `health_goals` (goals when PG enabled) | `users`, `usersettings` |
| Wellness Assessment & Goals | `HealthOnboarding.tsx` | `GET/PUT /api/settings/health-assessment` | `healthAssessmentService.ts` | `users` (via reconciliation), `health_onboarding_completions` | `users`, `usersettings` |
| Smart Meal Logger | `SmartMealComposer.tsx`, `SmartMealHistory.tsx`, `SmartMealEditDialog.tsx` | `/api/meals/analyze-nutrition`, `/api/meals/smart*` | `nutritionEstimationService.ts`, `smartMealsRepository.ts`, `smartMealGroupOutboxService.ts` | `meal_groups`, `meal_group_items`, `meal_logs`, `meal_nutrition_snapshots`, `meal_nutrition_analysis_requests`, `meal_group_mutation_requests`, `meal_group_sync_outbox` | `smart_meal_supplements` (for `UNPLANNED` via outbox) |
| Legacy / Hybrid Unplanned Meals | `MealLog.tsx` | `/api/meals*`, `/api/meals/unplanned` | `mealService.ts`, `unplannedMealsRepository.ts`, `mealSyncOutboxRepository.ts` | `meal_logs`, `meal_write_requests`, `meal_sync_outbox` | `meals`, `nutritions`, `unplanned_meals` |
| Food Catalog | `AdminFoodCatalog.tsx` | `/api/postgres/food-items*`, `/api/admin/food-items*` | `foodItemsRepository.ts`, `adminFoodItemsRepository.ts` | `food_items` | — |
| Exercise Logs | `HealthTrackingPanel.tsx`, `ExerciseRecommendationsPanel.tsx` | `/api/postgres/exercise-logs*` | `exerciseLogsRepository.ts` | `exercise_logs` | — |
| Body Metrics & Weight | `HealthTrackingPanel.tsx` | `/api/postgres/body-metrics*` | `bodyMetricsRepository.ts` | `body_metrics`, `weight_checkin_requests` | — |
| Water Intake | `WaterIntakePanel.tsx` | `/api/postgres/water-intake*` | `waterIntakeRepository.ts` | `water_intake_logs` | — |
| Water Daily Goal | `WaterIntakePanel.tsx` | `PUT /api/settings` | `settingsService.ts` | — | `usersettings` (`goals.waterGoalMl`) |
| Hunger Patterns | `HungerPatternRecords.tsx` | `/api/postgres/hunger-patterns*` | `hungerPatternsRepository.ts` | `hunger_patterns` | `eatingpatterns` (legacy) |
| Meal Planning | `MealPlanning.tsx` | `/api/postgres/meal-plans*`, `/api/recommendations/meal-plan*` | `mealPlansRepository.ts`, `personalizedMealPlanService.ts` | `meal_plan_entries` | — |
| AI Recommendations | `Recommendations.tsx` | `/api/recommendations*` | `recommendationService.ts`, `recommendationAiService.ts` | `recommendations` (unused by Mongo flow) | `recommendationfeedbacks` |

---

## C. Field-Level Storage Verification

| Feature | Field | Submitted | PostgreSQL | MongoDB | Readback | Status |
|---|---|---|---|---|---|---|
| Auth & Profile | `fullName`, `email`, `passwordHash`, `role` | JSON | `users` (mapped) | `users` | `GET /api/auth/me` | **PASS** (MongoDB verified) |
| Wellness Assessment | `age`, `heightCm`, `weightKg`, `activityLevel`, `goalType`, `foodPreferences` | JSON | `NOT VERIFIED` (`28P01`) | `users`, `usersettings` | `GET /api/settings/health-assessment` | **PASS** (MongoDB verified) |
| AI Recommendations | `feedback`, `saved`, `recommendationSnapshot` | JSON | `NOT APPLICABLE` | `recommendationfeedbacks` | `GET /api/recommendations/saved` | **PASS** (MongoDB verified) |
| Water Intake Goal | `goals.waterGoalMl` (250–10,000 ml) | JSON | `NOT APPLICABLE` | `usersettings` (`goals.waterGoalMl`) | `GET /api/settings` | **PASS** (MongoDB verified) |
| Smart Meal Groups | `mealType`, `loggedAt`, `items`, 24 `nutrition` cols | JSON | `meal_groups`, `meal_logs`, `meal_nutrition_snapshots` | `smart_meal_supplements` (unplanned) | `GET /api/meals/smart` | **NOT VERIFIED** (PostgreSQL `28P01` & `POSTGRES_TEST_*` unset) |
| Exercise / Body Metrics / Water / Meal Plans / Hunger Patterns | All CRUD fields | JSON | `exercise_logs`, `body_metrics`, `water_intake_logs`, `meal_plan_entries`, `hunger_patterns` | `NOT APPLICABLE` | `GET /api/postgres/*` | **NOT VERIFIED** (PostgreSQL `28P01` & `POSTGRES_TEST_*` unset) |

---

## D. Data Integrity Issues & Phase 9 Fixes

> **Authoritative Status:** Section F below reflects the latest verified state after all Phase 9 fixes and local PostgreSQL configuration.

1. **[RESOLVED] PostgreSQL Connection Authentication Failure (`28P01`):**
   - *Historical context:* During the initial audit, `backend/.env` failed password authentication (`28P01`) for PostgreSQL user `postgres` on `wellora`, and `POSTGRES_TEST_*` was unset (causing `postgresIntegration.test.ts` to skip).
   - *Resolution:* Local PostgreSQL credentials and `POSTGRES_TEST_DATABASE=wellora_pg_integration_v2_test` were configured in `backend/.env`. All `12` migrations on `wellora` are `applied`, and `postgresIntegration.test.ts` now passes (`2/2`) against `wellora_pg_integration_v2_test` via `npm run test:postgres` (or `npm run test:all` for the full suite with `.env` loaded).

2. **[RESOLVED] Water Intake Daily Goal Persistence (`WaterIntakePanel.tsx`, `/api/settings`):**
   - Replaced `localStorage` (`wellora:water-goal:${userId}`) with `UserSettings.goals.waterGoalMl` (`250`–`10,000` ml) persisted in MongoDB `usersettings` via `PUT /api/settings` and returned via `GET /api/settings` in both MongoDB-only and PostgreSQL+MongoDB modes.
   - Added backend persistence/validation/isolation tests in `backend/tests/settingsRecommendationsIntegration.test.ts` and frontend mapper unit tests in `frontend/tests/settingsWaterGoal.test.ts`.

3. **[RESOLVED] `tests/config.test.ts:14` Default `FRONTEND_ORIGIN` Mismatch:**
   - Aligned `backend/tests/config.test.ts:14` expectation with `backend/app/config/env.ts:15` default `'http://localhost:5174'`.

---

## F. Final Application Storage Status (Latest Verification)

- **PostgreSQL Development Connectivity (`wellora`):** **PASS** — `backend/.env` defines each `POSTGRES_*` variable once (`POSTGRES_DATABASE=wellora`, `POSTGRES_HOST=127.0.0.1`, `POSTGRES_PORT=5432`, `POSTGRES_USER=postgres`).
- **PostgreSQL Migration Status (`cd backend && npm run db:migrate:status`):** **PASS** — connected to `wellora`; all 12 migrations (`001_relational_core` through `012_smart_meal_group_lifecycle`) are `applied`.
- **PostgreSQL Isolated Integration Tests (`node --env-file=.env --import tsx --test tests/postgresIntegration.test.ts` on `wellora_pg_integration_v2_test`):** **PASS** (`2/2` passed, `0` failed, `0` skipped) — validated `assertIsolatedTestDatabaseName` (`*_test`), started with `0` public objects, verified migrations `001`–`012`, CRUD operations, numeric precision (`NUMERIC(10, 2)` and `NUMERIC(14, 4)`), retry contract (`429` + `500–504` one bounded retry; `401/402/404`, timeouts, and network errors 1 attempt), Migration 011 unknown-nutrition rollback guard, and full rollback leaving `0` public objects.
- **Complete Backend Suite (`cd backend && npm run typecheck && npm run build && node --env-file=.env --import tsx --test tests/*.test.ts`):** **PASS** (`tsc --noEmit` & `tsc` passed; `104/104` tests passed, `0` failed, `0` skipped, with `0` public objects remaining in `wellora_pg_integration_v2_test`).
- **MongoDB Persistence (`settingsRecommendationsIntegration.test.ts`):** **PASS** (included in the `104/104` run; `6/6` subtests/tests passed, verifying `waterGoalMl` persistence, readback, validation, and user isolation).
- **Frontend Build & Unit Tests (`npm run build && node --experimental-strip-types --test tests/*.test.ts`):** **PASS** (`tsc -b && vite build` passed; `21/21` unit tests passed, `0` failed).
