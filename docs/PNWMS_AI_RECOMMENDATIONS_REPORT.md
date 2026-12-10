# PNWMS — AI-Powered Personalized Recommendations Report

## Existing Implementation Inspected

- **`backend/app/services/recommendationService.ts`:** Combines MongoDB `meals` and PostgreSQL `meal_groups` (`combinedIntake`), `getHealthAssessment`, `getNutritionTrends`, and `RecommendationFeedback` (save & helpful/relevant feedback), filtering out allergens and dietary restrictions. Previously returned only deterministic rule-based suggestions.
- **`frontend/src/pages/Recommendations.tsx`, `frontend/src/hooks/useRecommendations.ts`, `frontend/src/api/recommendations.ts`:** Existing `Food balance insights`, `Eating-pattern observations`, `Suggestions for you`, `General food ideas`, `Saved` list, and category filter chips.

---

## Implementation Summary

### 1. OpenRouter AI Recommendation Service (`backend/app/services/recommendationAiService.ts`)
- Reuses `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, and `OPENROUTER_BASE_URL` on the backend only (never exposed to frontend responses or bundles).
- Sends a de-identified summary (`goalType`, `activityLevel`, `foodStyle`, `allergies`, `dietaryPreferences`, `foodsToAvoid`, `recentFoods`, `mealCount`, average macros/calories, and daily targets — zero name, email, or user ID).
- Validates AI JSON responses strictly with Zod (`aiResponseSchema`), post-filters every suggestion against `foodStyle`, `allergies`, and `foodsToAvoid`, and caches results per `(userId, contextFingerprint)` for 10 minutes (bypassed on `?refresh=true` or when new meals/assessment changes alter the fingerprint).
- Falls back cleanly to rule-based personalized suggestions on rate limits (`429`), timeouts (`8s`), malformed JSON, or unconfigured keys without exposing internal technical errors.

### 2. Automatic Refresh & Interactive Controls
- **`GET /api/recommendations?refresh=true` (`recommendationController.ts`, `recommendationService.ts`):** Supports manual refresh and persists `Save` and `Dismiss` (`relevant: false`) actions in MongoDB `RecommendationFeedback`.
- **`frontend/src/pages/Recommendations.tsx`:**
  - Added **"Refresh suggestions"** button (`useRefreshRecommendations`).
  - Added **"AI suggestion"** badge and estimated nutrition pill (`~X kcal · P/C/F`) on AI-generated cards.
  - Added **"Dismiss"** (persisted) and **"Log this meal"** (navigates to `/meals` with `location.state.plannedMeal`) actions.
- **Meal-Save Invalidation:** `SmartMealComposer.tsx`, `SmartMealEditDialog.tsx`, and `SmartMealHistory.tsx` now invalidate `['recommendations']` whenever a meal is saved, edited, or deleted.

---

## Files Changed

- [recommendationAiService.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/services/recommendationAiService.ts)
- [recommendationService.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/services/recommendationService.ts)
- [recommendationController.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/controllers/recommendationController.ts)
- [aiRecommendationsIntegration.test.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/tests/aiRecommendationsIntegration.test.ts)
- [recommendations.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/api/recommendations.ts)
- [useRecommendations.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/hooks/useRecommendations.ts)
- [Recommendations.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/pages/Recommendations.tsx)
- [SmartMealComposer.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/components/meals/SmartMealComposer.tsx)
- [SmartMealEditDialog.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/components/meals/SmartMealEditDialog.tsx)
- [SmartMealHistory.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/components/meals/SmartMealHistory.tsx)

---

## Verification Results

- **Backend typecheck & build (`cd backend && npm run typecheck && npm run build`):** Exited `0`.
- **Backend `aiRecommendationsIntegration.test.ts` & `settingsRecommendationsIntegration.test.ts` (isolated `*_test` MongoDB databases):** `7` run, `7` passed, `0` failed (verified de-identified OpenRouter prompt, allergen post-filtering, save/dismiss persistence, 429 & malformed JSON fallback, and zero API key exposure).
- **Frontend build (`cd frontend && npm run build`):** Exited `0` (`2932 modules transformed`).
- **Frontend lint (`cd frontend && npm run lint`):** `0` errors (`19` warnings across `106` files).
- **Frontend unit tests (`patternAnalytics.test.ts`, `exerciseRecommendations.test.ts`, `mealTimeRules.test.ts`, `dashboardNutrition.test.ts`, `recognitionDrafts.test.ts`, `nutritionDetails.test.ts`):** `18` run, `18` passed, `0` failed.
- **Live browser inspection:** Not run because Chrome DevTools browser automation was unavailable in this environment.
