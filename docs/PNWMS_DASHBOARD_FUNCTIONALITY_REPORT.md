# PNWMS — Dashboard Functionality Report

## Root Causes

1. **Blank Remaining Calories:**
   - `backend/app/services/healthEstimate.ts` returned `dailyCalorieTargetKcal: null` (`status: 'WEIGHT_CHANGE_TARGET_UNAVAILABLE'`) for `LOSE` and `GAIN` goals, and `Dashboard.tsx` only checked manually configured `UserSettings.goals` (`dashboardQuery.data?.summary.goals`), never falling back to `healthAssessmentQuery.data?.estimate.dailyCalorieTargetKcal`.
   - When `mealCount === 0` for the selected date, `consumed` remained `null` instead of `0`, leaving remaining calories blank (`—`) even when a target was available.
   - When `consumed` exceeded the target, `goal - consumed` produced an unexplained negative number.

2. **`"No goal set"` in Nutrition Breakdown:**
   - The four nutrition breakdown cards (`Calories`, `Protein`, `Carbohydrates`, `Fat`) only read manually configured `goals` and did not derive macro targets from the user's wellness assessment when manual goals were unset, nor did they display remaining amounts or progress percentages.

3. **Nonfunctional Topbar Notification Button & Chart/Date Edge Cases:**
   - The Bell button in `Topbar.tsx` had no `onClick` handler or notification panel.
   - The `Calorie trend` chart only read MongoDB `trendsQuery` and omitted PostgreSQL Smart Meals, while the `Last 7 days` list hid days with zero meals.
   - Clearing the `<input type="date">` date selector could pass an empty string to timezone date bounds.

---

## Calculation Formulas Implemented

### 1. Daily Calorie Target (`backend/app/services/healthEstimate.ts`)
Using Mifflin–St Jeor resting energy expenditure (`REE`, rounded to 10 kcal) and activity-factor `TDEE`:
- **Maintenance (`MAINTAIN`):** `dailyCalorieTargetKcal = tdeeKcal`
- **Weight loss (`LOSE`):** `dailyCalorieTargetKcal = Math.max(Math.min(safeFloor, tdeeKcal), roundKcal(tdeeKcal - 500))`, where `safeFloor` is `1,200 kcal` for `FEMALE` and `1,500 kcal` for `MALE`.
- **Weight gain (`GAIN`):** `dailyCalorieTargetKcal = roundKcal(tdeeKcal + 300)`
- **Incomplete / Safety-Review / Out-of-Range / Declined Sex:** `dailyCalorieTargetKcal = null` (never fabricated; dashboard prompts the user to complete/update their assessment).

### 2. Macro Targets (`healthEstimate.ts` & `frontend/src/lib/dashboardNutrition.ts`)
When manually configured goals (`UserSettings` / PostgreSQL `health_goals`) are not set, macro targets are derived from `dailyCalorieTargetKcal` using a balanced 20/50/30 split:
- **Protein (g):** `Math.round((dailyCalorieTargetKcal * 0.2) / 4)`
- **Carbohydrates (g):** `Math.round((dailyCalorieTargetKcal * 0.5) / 4)`
- **Fat (g):** `Math.round((dailyCalorieTargetKcal * 0.3) / 9)`

### 3. Remaining & Exceeded Calories (`computeRemainingStatus`)
- When `consumed <= target`: `remaining = target - consumed`, `exceededBy = 0`, `isOver = false`.
- When `consumed > target`: `remaining = 0`, `exceededBy = consumed - target`, `isOver = true` (displays `"Over daily goal"` / `"Over by X"` instead of an unexplained negative).

---

## Files Changed

- [healthEstimate.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/services/healthEstimate.ts): Added safe `LOSE` deficit and `GAIN` surplus calorie targets and `macroTargets`.
- [healthEstimate.test.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/tests/healthEstimate.test.ts): Updated and expanded tests for `LOSE`, `GAIN`, safe floor, and `macroTargets`.
- [healthAssessment.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/types/healthAssessment.ts): Added optional `macroTargets` field to `HealthEstimate`.
- [dashboardNutrition.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/lib/dashboardNutrition.ts): Added `resolveEffectiveTargets`, `computeRemainingStatus`, and `mergeDailyNutritionSeries`.
- [dashboardNutrition.test.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/tests/dashboardNutrition.test.ts): Added unit tests covering assessment vs configured targets, exceeded targets, and 7-day/trend merging.
- [Dashboard.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/pages/Dashboard.tsx): Connected Health Snapshot, Daily Calorie Summary, Remaining/Exceeded Calories, Nutrition Breakdown (target, consumed, remaining, percentage, progress bar), complete 7-day breakdown, merged Smart Meal + legacy Calorie Trend chart, and guarded date selector.
- [Topbar.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/components/layout/Topbar.tsx): Added interactive Notifications popover driven by real assessment completion and today's meal status.

---

## Verification Results

- **Backend typecheck & build (`cd backend && npm run typecheck && npm run build`):** Exited `0`.
- **Backend `healthEstimate.test.ts`:** `7` run, `7` passed, `0` failed.
- **Backend `analyticsIntegration.test.ts` & `settingsRecommendationsIntegration.test.ts` (isolated `*_test` MongoDB databases):** `11` run, `11` passed, `0` failed.
- **Frontend build (`cd frontend && npm run build`):** Exited `0` (`2925 modules transformed`).
- **Frontend lint (`cd frontend && npm run lint`):** `0` errors (`15` preexisting warnings across `96` files).
- **Frontend unit tests (`dashboardNutrition.test.ts`, `recognitionDrafts.test.ts`, `nutritionDetails.test.ts`):** `12` run, `12` passed, `0` failed.
- **Live browser inspection:** Not run because Chrome DevTools browser automation was unavailable in this environment.
