# PNWMS — Smart Meal Logger Functionality Upgrade Report

## Root Causes Discovered

1. **Missing Meal-Type Time Validation:** Neither `SmartMealComposer.tsx` / `SmartMealEditDialog.tsx` nor `backend/app/validators/smartMeal.ts` validated that logged meal times fell within the allowed Breakfast (`06:00–11:59`), Lunch (`12:00–16:59`), Dinner (`17:00–23:59`), or Snack (any time) windows.
2. **Batch Estimation Failures & Stuck States:**
   - `SmartMealComposer.tsx` tracked a single `busyAnalysis` string instead of per-item in-flight/waiting state and lacked an in-flight guard to prevent duplicate requests per item.
   - `runBatchEstimation` sent back-to-back OpenRouter requests with zero spacing and aborted the remaining items on `429` without updating their state, leaving subsequent items unestimated.
   - `nutritionEstimationService.ts` retried `500–504` responses once, but did not retry transient `429` rate-limit bursts.
3. **Null vs Zero Display & Dashboard Refresh:**
   - `formatSmartNutrient` in `smartNutrition.ts` returned `'Not estimated'` instead of `'Not available'` for `null` nutrients.
   - `SmartMealComposer.tsx`, `SmartMealEditDialog.tsx`, and `SmartMealHistory.tsx` did not invalidate the `['analytics']` React Query key after saving, editing, or deleting a meal, so the Dashboard could show stale totals until refetch.

---

## Meal-Time Validation Implemented

Shared rules in `backend/app/utils/mealTimeRules.ts` and `frontend/src/lib/mealTimeRules.ts`:
- **Breakfast:** `06:00–11:59` (`6:00 AM to 11:59 AM`)
- **Lunch:** `12:00–16:59` (`12:00 PM to 4:59 PM`)
- **Dinner:** `17:00–23:59` (`5:00 PM to 11:59 PM`)
- **Snack:** Any time (`00:00–23:59`)

Frontend validates immediately when `mealType` or `mealTime` changes without silently altering the user's chosen time, displays the allowed window, and blocks review/save until valid. Backend validates `loggedAt` in the supplied IANA `timezone` (or timestamp offset/UTC) in both `smartMealWriteSchema` and `smartMealUpdateSchema`.

---

## Nutrition Fields Supported

All 24 PostgreSQL-persisted Smart Nutrition fields (`meal_nutrition_snapshots`) are supported and grouped cleanly in the expandable `"Full nutrition details"` section:
- **Core Macros:** Calories (`kcal`), Protein (`g`), Carbohydrates (`g`), Total fat (`g`)
- **Fat & Sugar Details:** Saturated fat (`g`), Monounsaturated fat (`g`), Polyunsaturated fat (`g`), Trans fat (`g`), Dietary fiber (`g`), Total sugars (`g`), Added sugars (`g`), Cholesterol (`mg`)
- **Vitamins:** Vitamin A (`µg`), Vitamin C (`mg`), Vitamin D (`µg`), Vitamin E (`mg`), Vitamin B12 (`µg`), Folate / Vitamin B9 (`µg`)
- **Minerals:** Sodium (`mg`), Potassium (`mg`), Calcium (`mg`), Iron (`mg`), Magnesium (`mg`), Zinc (`mg`)

*(Note: Vitamins B1, B2, B3, B5, B6, B7, K, Phosphorus, Copper, Manganese, Selenium, and Iodine are not columns in the existing `meal_nutrition_snapshots` table; per project restrictions, no pending or new database migrations were applied without approval.)*

Missing/`null` values display `'Not available'`, while explicit `0` values display `'0'`.

---

## Estimation Reliability & Review Improvements

- **Per-Item Lifecycle:** Tracks `Waiting for estimation`, `Estimating…`, `Estimated`, `Estimation failed`, and `Information unavailable` independently per item, with `inFlightKeysRef` preventing duplicate requests for the same item and `finally` cleanup guaranteeing loading states always clear.
- **Controlled Batching & Retry:** `runBatchEstimation` spaces sequential requests by `350ms` and `requestNutritionProvider` retries once on transient `429` (respecting `Retry-After` up to `1500ms`) and `500–504` responses. One failed item does not block remaining items unless a fatal auth/configuration/migration error occurs.
- **Dashboard & History Sync:** Saving, editing, or deleting a Smart Meal invalidates `['analytics']`, `['smart-meal-groups']`, `['smart-meal-analytics']`, and related queries.

---

## Files Changed

- [mealTimeRules.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/utils/mealTimeRules.ts)
- [smartMeal.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/validators/smartMeal.ts)
- [nutritionEstimationService.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/services/nutritionEstimationService.ts)
- [smartMealValidation.test.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/tests/smartMealValidation.test.ts)
- [postgresIntegration.test.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/tests/postgresIntegration.test.ts)
- [mealTimeRules.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/lib/mealTimeRules.ts)
- [smartMeals.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/api/smartMeals.ts)
- [smartNutrition.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/lib/smartNutrition.ts)
- [SmartMealComposer.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/components/meals/SmartMealComposer.tsx)
- [SmartMealEditDialog.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/components/meals/SmartMealEditDialog.tsx)
- [SmartMealHistory.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/components/meals/SmartMealHistory.tsx)
- [mealTimeRules.test.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/tests/mealTimeRules.test.ts)
- [nutritionDetails.test.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/tests/nutritionDetails.test.ts)

---

## Verification Results

- **Backend typecheck & build (`cd backend && npm run typecheck && npm run build`):** Exited `0`.
- **Backend `smartMealValidation.test.ts`:** `10` run, `10` passed, `0` failed.
- **Backend `postgresIntegration.test.ts`:** `1` skipped (`POSTGRES_TEST_*` environment variables are not configured).
- **Frontend build (`cd frontend && npm run build`):** Exited `0` (`2926 modules transformed`).
- **Frontend lint (`cd frontend && npm run lint`):** `0` errors (`15` preexisting warnings across `98` files).
- **Frontend unit tests (`mealTimeRules.test.ts`, `dashboardNutrition.test.ts`, `recognitionDrafts.test.ts`, `nutritionDetails.test.ts`):** `13` run, `13` passed, `0` failed.
- **Live browser inspection:** Not run because Chrome DevTools browser automation was unavailable in this environment.
