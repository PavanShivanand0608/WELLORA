# PNWMS — Frontend Language Cleanup Report

## Scope and Objective

This document records the audit and removal of user-visible database, backend, infrastructure, and AI implementation terminology across `frontend/src/` while preserving all internal architecture, API contracts, routes, navigation, forms, validation rules, and authorization behavior.

---

## Pages and Components Inspected

All user-facing and admin-facing pages and components in `frontend/src/` were scanned for technical terminology (`PostgreSQL`, `Postgres`, `MongoDB`, `Mongo`, `SQL`, `database`, `DB`, `collections`, `tables`, `queries`, `migrations`, `backend`, `frontend`, `API`, `REST`, `endpoint`, `server`, `HTTP`, `JWT`, `token`, `CSRF`, `cookie`, `EfficientNet`, `OpenRouter`, `inference`, `checkpoint`, `TensorFlow`, `PyTorch`, `pipeline`, `classifier`, `JSON`, `CSV`, etc.):

- User pages: `Dashboard`, `SmartMealComposer`, `SmartMealHistory`, `MealRecognition`, `QuickLog`, `Reports`, `Recommendations`, `HungerPatternRecords`, `MicronutrientSummaryPanel`, `RelationalMealLog`, `HybridUnplannedMealLog`
- Auth & setup pages: `AdminLogin`, `AdminSetup`, `Sidebar`
- Admin pages: `AdminOverview`, `AdminSystem`, `AdminRecognition`
- Shared API client: `frontend/src/api/client.ts`

---

## Technical Terminology Removed or Replaced

| File | Previous User-Visible Text | Updated User-Friendly Text |
|---|---|---|
| `frontend/src/api/client.ts` | `'The API request failed.'`, `'The API could not be reached.'` | Status-based friendly fallbacks (`401`: `'Please sign in again.'`, `403`: `'You do not have permission to access this.'`, `404`: `'The requested information could not be found.'`, `>= 500`: `'Something went wrong. Please try again later.'`, network error: `'This service is temporarily unavailable. Please try again.'`) |
| `frontend/src/components/health/HungerPatternRecords.tsx` | `'Structured observation records · PostgreSQL'`, `'MongoDB meal analytics'`, `'Loading PostgreSQL observations…'`, `'No PostgreSQL pattern records...'` | `'Saved eating pattern observations'`, `'Loading your saved observations…'`, `'No saved pattern observations in this date range.'` |
| `frontend/src/components/health/MicronutrientSummaryPanel.tsx` | `'PostgreSQL · regular meal nutrition'`, `'MongoDB legacy'`, `'Null means not estimated'`, `'No PostgreSQL regular meals'` | `'Daily nutrient details'`, `'Includes nutrition from your recorded meals. Blank values mean a nutrient was not recorded.'`, `'No meal nutrient details recorded for this date.'` |
| `frontend/src/components/layout/Sidebar.tsx` | `'Administrator portal · Role permissions verified by server.'` | `'Administrator workspace · Authorized access only.'` |
| `frontend/src/components/meals/HybridUnplannedMealLog.tsx` | `'Details synced'`, `'Repair needed'`, `'Sync pending'` | `'Saved'`, `'Needs attention'`, `'Saving details'` |
| `frontend/src/components/meals/RelationalMealLog.tsx` | `'PostgreSQL meal log'`, `'The PostgreSQL meal could not be saved.'`, `'The PostgreSQL meal could not be deleted.'` | `'Saved meal entries'`, `'We could not save this meal. Please try again.'`, `'We could not delete this meal. Please try again.'` |
| `frontend/src/components/meals/SmartMealComposer.tsx` | `'Requesting OpenRouter nutrition estimate…'`, `'Quick Log meal is saved in PostgreSQL; its MongoDB behavioral supplement is syncing.'` | `'Estimating nutrition…'`, `'Quick Log meal saved; additional notes are finishing saving.'` / `'Quick Log meal and notes saved.'` |
| `frontend/src/components/meals/SmartMealHistory.tsx` | `'Supplement synchronization was queued for retry.'`, `'Synchronization could not be retried.'`, `'Meal details still syncing'`, `'Retry sync'` | `'Retry started. Your meal details are being updated.'`, `'We could not retry right now. Please try again.'`, `'Meal details updating'`, `'Retry'` |
| `frontend/src/pages/AdminLogin.tsx` | `'server-side process'`, `'secure cookie and CSRF protections ... controlled by the server'` | `'Administrator access is restricted to authorized accounts.'`, `'For security, administrator sessions are time-limited and protected automatically.'` |
| `frontend/src/pages/AdminSetup.tsx` | `'Verify the backend and database connection'`, `'server setup secret'`, `'server-issued one-time secret'`, `'sent directly to the backend and is never stored in the browser'`, `'disabled by the server'`, `'Provided by the server operator'` | Simplified to user-friendly `'setup key'` wording (`'verified securely and never stored on this device'`, etc.) |
| `frontend/src/pages/MealRecognition.tsx` | `'configured PNWMS food classifier for a one-time prediction. The PNWMS API does not store...'`, `'197-class classifier'`, `'model confidence'`, `'PostgreSQL catalog, not from the image classifier'` | `'food identification'`, `'Recognition confidence'`, `'Values come from saved food data, not from the photo scan.'` |
| `frontend/src/pages/QuickLog.tsx` | References to `'PostgreSQL'`, `'MongoDB supplement'`, `'SQL stores'`, `'hybrid section'`, `'API'`, `'sync'`, `'idempotency key'`, `'The server reported that this submission key...'` | Replaced with plain user-facing meal logging, notes, and retry messages |
| `frontend/src/pages/Reports.tsx` | `'Database connection is currently unavailable.'` | `'Food and health history is temporarily unavailable. Please try again.'` |
| `frontend/src/pages/admin/AdminOverview.tsx` | `'Food classifier'`, `'classes'`, `'Backend'`, `'MongoDB'`, `'PostgreSQL'`, `'AI classifier'` | `'Photo recognition'`, `'foods'`, `'Application'`, `'Account storage'`, `'Nutrition & health records'` |
| `frontend/src/pages/admin/AdminSystem.tsx` | `'Express backend'`, `'MongoDB'`, `'PostgreSQL'`, `'Food classifier'`, `'Process uptime'`, `'MongoDB-backed'`, `'Relational catalog'`, `'for this backend'`, `'Health probe did not return model information'`, `'backend services and connected databases'` | `'Application service'`, `'Account storage'`, `'Nutrition & health records'`, `'Photo recognition'`, `'Active for ... seconds'`, `'Current status of application services.'` |
| `frontend/src/pages/admin/AdminRecognition.tsx` | `'AI SERVICE MONITORING'`, `'food classifier'`, `'model'`, `'Output classes'`, `'Request metrics'`, `'in this environment'` | `'PHOTO RECOGNITION'`, `'Recognition engine'`, `'Supported foods'`, `'Usage summary'` |

---

## Remaining Technical Terms and Why They Remain

A post-edit automated scan of `frontend/src/` matched only non-user-facing internal identifiers and protocol strings:
1. **Internal API paths:** `'/auth/csrf'`, `'/postgres/meal-plans'`, `'/postgres/nutrition-details'`, `'/postgres/exercise-logs'`, `'/postgres/body-metrics'` — required to preserve existing backend API contracts.
2. **HTTP headers:** `'Accept': 'application/json'`, `'Content-Type': 'application/json'` — required for JSON request/response negotiation.
3. **Internal TypeScript imports and object keys:** e.g., `../../api/postgres`, `../api/recommendations`, and service-status lookup keys (`backend`, `mongodb`, `postgresql`, `aiService`) in `AdminSystem.tsx` which map to user-friendly display labels.
4. **Non-technical word match:** `'Your collection'` in `Recommendations.tsx` (ordinary English usage).

Note: Dynamic error messages returned by the backend are still forwarded when present, while `friendlyFallbackMessage(status)` in `frontend/src/api/client.ts` ensures client-side HTTP and network fallbacks remain user-friendly.

---

## Forms and Functionality Preserved

- All routes, navigation links, and page layouts remain unchanged.
- All forms, input fields, and validation rules (login, admin login, admin setup, registration, health onboarding/assessment, meal composer, quick log) remain unchanged.
- Internal `ApiRequestError` properties (`status`, `code`, `details`), PostgreSQL/MongoDB API integrations, authentication, CSRF protection, and role-based access control remain intact.

---

## Verification Results

- **Technical-term scan across `frontend/src/`:** Exited with code `0`; zero user-visible technical strings remain in the scanned matches.
- **Unit tests (`cd frontend && node --experimental-strip-types --test tests/recognitionDrafts.test.ts`):** `5` run, `5` passed, `0` failed, `0` skipped, `0` cancelled.
- **TypeScript & production build (`cd frontend && npm run build`, running `tsc -b && vite build`):** Exit code `0`, `2924 modules transformed`.
- **Lint (`cd frontend && npm run lint`, running `oxlint`):** `0` errors (`14` preexisting warnings across `94` files).
- **Formatting check (`git diff --check`):** Exit code `0`.
- **Live browser inspection:** Not executed because Chrome DevTools browser automation was unavailable in this environment (`DevToolsActivePort` unavailable).
