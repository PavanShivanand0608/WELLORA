# PNWMS — Personalized AI Meal Planning & Suggestions Report

## Existing Functionality Inspected

- **Frontend (`frontend/src/pages/MealPlanning.tsx`, `frontend/src/api/mealPlans.ts`, `frontend/src/hooks/useMealPlans.ts`):** Existing 7-day weekly calendar with `Previous week` / `This week` / `Next week` navigation, manual meal-plan creation/editing/deletion, and separation between planned entries and logged intake.
- **Backend (`backend/app/repositories/postgres/mealPlansRepository.ts`, `backend/app/controllers/postgresController.ts`, `backend/app/routers/recommendationRouter.ts`, `backend/app/services/healthAssessmentService.ts`):** PostgreSQL `meal_plan_entries` table for persisted plans, MongoDB `getHealthAssessment` for user profile, safety questions, and food preferences (`foodStyle`, `allergies`, `dietaryPreferences`, `foodsToAvoid`), and `recommendationRouter` for authenticated user-only personalization endpoints.

---

## Personalization Logic & Nutrition Calculations

- **Assessment Gating:** `getPersonalizedMealPlan` (`backend/app/services/personalizedMealPlanService.ts`) reads the authenticated user's `getHealthAssessment` and configured `getNutritionGoalValues`. If the assessment is incomplete or lacks a daily calorie target, it returns `assessmentComplete: false` with `missingFields` instead of inventing preferences or targets.
- **Dietary & Allergen Filtering:** Enforces `VEGAN`, `VEGETARIAN`, and `NON_VEGETARIAN` diet tags, plus token matching against `allergies`, `dietaryPreferences` (e.g., dairy-free, gluten-free, nut-free), and `foodsToAvoid` (milk/dairy, tree nuts, peanuts, wheat/gluten, eggs, soy, fish).
- **Medical Guidance:** If `relevantConditionStatus` or `pregnancyStatus` is not `'NO'`, includes `medicalGuidanceNote` advising consultation with a qualified healthcare professional or registered dietitian.
- **Daily Calorie & Macro Distribution:** Allocates daily calorie targets across five slots:
  - Breakfast (`25%`), Morning snack (`10%`), Lunch (`30%`), Evening snack (`10%`), Dinner (`25%`).
  - Scales each meal's serving multiplier (rounded to `0.25`, clamped `0.5–2.0`) to align with the slot target and exposes `alternatives` filtered by the exact same dietary/allergen rules.
  - Clearly labels nutrition as estimated portion nutrition and preserves unavailable micronutrients as `null` (`Not available`).

---

## Weekly Plan Generation & Smart Meal Integration

- **`Generate my weekly meal plan` (`POST /api/recommendations/meal-plan/weekly`):** Rotates eligible options across 7 days (`dayIndex 0..6`) for variety without saving automatically. Users can regenerate individual days, replace individual meals, or click `"Save week to plan"` to persist non-duplicate entries to `meal_plan_entries`.
- **`Log this meal` Integration:** Clicking `"Log this meal"` from either `"Suggested meals for you"` or the weekly calendar navigates to `/meals` with `location.state.plannedMeal`, pre-filling `SmartMealComposer` with the meal name, type, date, time, serving quantity/unit, and ingredients for user review and explicit confirmation before saving.
- **Planned vs Logged Status:** `MealPlanning.tsx` compares weekly planned entries against confirmed Smart Meals (`fetchSmartMeals`) for the same date/meal type/title to display `Logged` vs `Planned · not logged` badges without modifying database schemas or duplicating records.

---

## Files Changed

- [personalizedMealPlanService.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/services/personalizedMealPlanService.ts)
- [recommendationController.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/controllers/recommendationController.ts)
- [recommendationRouter.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/routers/recommendationRouter.ts)
- [personalizedMealPlanIntegration.test.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/tests/personalizedMealPlanIntegration.test.ts)
- [personalizedMealPlan.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/api/personalizedMealPlan.ts)
- [usePersonalizedMealPlan.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/hooks/usePersonalizedMealPlan.ts)
- [SmartMealComposer.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/components/meals/SmartMealComposer.tsx)
- [MealPlanning.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/pages/MealPlanning.tsx)

---

## Verification Results

- **Backend typecheck & build (`cd backend && npm run typecheck && npm run build`):** Exited `0`.
- **Backend `personalizedMealPlanIntegration.test.ts` (isolated `*_test` MongoDB database):** `1` run, `1` passed, `0` failed (verified incomplete assessment gating, vegan + soy/peanut/almond allergy filtering, calorie distribution, 7-day weekly plan generation, and user isolation).
- **Frontend build (`cd frontend && npm run build`):** Exited `0` (`2928 modules transformed`).
- **Frontend lint (`cd frontend && npm run lint`):** `0` errors (`16` warnings across `100` files).
- **Frontend unit tests (`mealTimeRules.test.ts`, `dashboardNutrition.test.ts`, `recognitionDrafts.test.ts`, `nutritionDetails.test.ts`):** `13` run, `13` passed, `0` failed.
- **Live browser inspection:** Not run because Chrome DevTools browser automation was unavailable in this environment.
