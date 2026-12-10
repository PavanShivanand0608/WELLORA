# WELLORA API

Local base URL: `http://localhost:8000/api`.

## Authentication

Browser authentication uses a short-lived JWT in the `wellora_access` HttpOnly cookie. The API does not return the JWT in JSON, and the frontend does not store it in browser storage. The cookie is `SameSite=Strict`, scoped to `/api`, and marked `Secure` when `APP_ENV=production`. Authentication responses use `Cache-Control: no-store`. The frontend and API should be deployed on the same site over HTTPS in production.

Unsafe requests require both the `wellora_csrf` HttpOnly cookie and the matching `X-CSRF-Token` header. The cookie contains an HMAC-signed double-submit token; JavaScript receives the token value from `GET /auth/csrf` and retains it in memory. The API also checks the `Origin` header when one is present. CORS allows credentials only from the configured `FRONTEND_ORIGIN`.

### `GET /auth/csrf`

Issues or reuses the CSRF cookie and returns `{ "csrfToken": "..." }`. The value is not an authentication secret.

### `POST /auth/register`

Request body:

```json
{
  "fullName": "Asha Rao",
  "email": "asha@example.test",
  "password": "A long strong passphrase 2026!",
  "confirmPassword": "A long strong passphrase 2026!"
}
```

Returns HTTP 201 with an account-created message and does not issue an access cookie. The user must sign in separately. Emails are trimmed and lowercased. Registration and password reset require at least 7 Unicode characters, at least three character classes, and no more than 72 UTF-8 bytes for bcrypt. Existing password hashes are unchanged, and login accepts existing passwords without applying the registration minimum. A unique database index prevents duplicate accounts. A default `UserSettings` document is created with the account.

### `POST /auth/first-admin`

Uses the same registration JSON body and CSRF protection as `POST /auth/register`, plus the `X-Admin-Setup-Secret` header. The secret must match the backend-only `ADMIN_SETUP_SECRET` configuration. This rate-limited endpoint creates an administrator only if no administrator exists; a MongoDB singleton claim serializes concurrent requests and permanently records successful setup. It returns HTTP 201 without authenticating the browser; sign in at `/admin/login` after setup. If PostgreSQL is configured, setup requires a consistent relational mapping. A same-email PostgreSQL row is relinked only if its former Mongo identity no longer exists, retaining the PostgreSQL user ID and related history. Active identity conflicts fail without changing the existing row. Public registration never accepts a role field.

### `GET /auth/first-admin`

Returns the read-only setup status: whether server configuration is present, setup has completed, a setup request is in progress, and setup is available. It never returns the secret. An unconfigured server returns HTTP 200 with `setupConfigured: false`; a database connectivity failure is reported separately by the normal API/database health endpoints.

### `POST /auth/login`

Accepts `{ "email": "...", "password": "..." }`. On success returns HTTP 200 with public user information and sets the access cookie. Unknown emails and incorrect passwords use the same HTTP 401 message.

### `POST /auth/admin-login`

Accepts the same credentials and CSRF protection as `/auth/login`, and uses the same shared login rate limit. The server verifies the password and then reads the current role from MongoDB before issuing a cookie. A valid regular-user account receives HTTP 403 `ADMIN_ACCESS_REQUIRED` and no access cookie; invalid credentials receive the same generic HTTP 401 response as regular login. Normal registration never assigns administrator privileges; the one-time setup route is separately protected by the server-only secret described above.

### `GET /auth/me`

Requires a valid access cookie. Returns the authenticated user's ID, name, email, creation date, and available profile fields. Identity is read from the verified token; client-supplied user IDs are ignored.

### `POST /auth/logout`

Requires CSRF validation and clears the browser access cookie. Access tokens are stateless and are not revoked server-side; a copied token, if one were obtained, remains valid only until its short expiry. No refresh sessions are implemented.

### `POST /auth/password/forgot`

Accepts `{ "email": "..." }` and always returns the same HTTP 202 response to avoid account enumeration. A random reset token is generated and only its SHA-256 hash plus expiry are stored. **Email delivery is not configured**, so the response explicitly says no email was sent and the user cannot receive the token through this API yet.

### `POST /auth/password/reset`

Accepts `{ "token": "...", "password": "...", "confirmPassword": "..." }`. Tokens expire after `PASSWORD_RESET_TOKEN_EXPIRE_MINUTES` (15 by default), are single-use, and are not returned by the forgot endpoint. A successful reset changes the bcrypt hash and clears the reset token fields. Existing access JWTs are stateless and remain valid until expiry.

Login, registration, and password reset requests have configurable per-process IP rate limits. The default memory store is suitable for a single local API process; production multi-instance deployments should use a shared rate-limit store.

## Food image classification

### `POST /recognition/predict`

Requires the authenticated HttpOnly access cookie and CSRF validation. Send the raw JPEG or PNG bytes as the request body with the matching `Content-Type` (`image/jpeg` or `image/png`); the backend checks the declared type against file signatures, enforces `AI_UPLOAD_MAX_BYTES`, and relays the image to `AI_SERVICE_URL/predict`. In development only, an unset `AI_SERVICE_URL` defaults to `http://127.0.0.1:8001`; production must configure an internal URL explicitly. The route is rate-limited by `AI_RECOGNITION_RATE_LIMIT_MAX` within `AI_RECOGNITION_RATE_LIMIT_WINDOW_MS` and times out after `AI_SERVICE_TIMEOUT_MS`. Images are not saved by the PNWMS API. The standalone classifier decodes and processes the image in memory.

Example response:

```json
{
  "success": true,
  "prediction": { "class_index": 12, "food_name": "idli", "confidence_percent": 52.2 },
  "topPredictions": [
    { "class_index": 12, "food_name": "idli", "confidence_percent": 52.2 },
    { "class_index": 21, "food_name": "dosa", "confidence_percent": 41.1 },
    { "class_index": 30, "food_name": "uttapam", "confidence_percent": 31.0 }
  ],
  "notice": "These are provisional food-class predictions, not nutrition or portion estimates. Confirm a catalog food before logging nutrition."
}
```

HTTP 400 means the image is empty, malformed, or mismatches its declared type; 413 means the upload is too large; 415 means the format is unsupported; 429 means the caller is rate-limited; 502/503/504 indicate invalid classifier output, unavailable service, or timeout. No confidence threshold is used to infer that an image contains food. Every result is provisional and must be reviewed. Select a matching PostgreSQL catalog item before nutrition is displayed or logged; catalog values and user-confirmed quantity remain the nutrition source. This version sends one image/classification at a time and does not detect multiple plate items, estimate physical portion size, or return micronutrients.

## Meals and nutrition

All meal routes require the authenticated access cookie. The API derives `userId` from that verified identity; it ignores any client-supplied owner ID. Create, update, and delete requests require CSRF validation. Nutrition values are optional: a missing field is omitted and remains unknown, while a recorded `0` is preserved.

Meal categories are `BREAKFAST`, `LUNCH`, `DINNER`, and `SNACK`; `logType` is `REGULAR` or `UNPLANNED`. Optional eating cues are `HUNGRY`, `CRAVING`, `OVERATE`, or `JUST_BECAUSE`; `eatingCueDetail` supports `PHYSICAL_HUNGER`, `CRAVINGS`, `STRESS`, `BOREDOM`, `EMOTIONAL_EATING`, `SOCIAL_OCCASION`, `CONVENIENCE`, or `OTHER`. A regular meal cannot include an eating cue.

### `POST /meals`

Creates a meal and its optional nutrition record. Required fields are `foodName`, `mealType`, `logType`, `loggedAt` (ISO date/time), positive `quantity`, and `servingUnit`. Nutrition values (`calories`, `proteinG`, `carbsG`, `fatG`, `fiberG`, `sugarG`, `sodiumMg`) are optional non-negative numbers. `hungerLevel` is optional and ranges from 1 to 5. Mood, notes, and context fields are optional.

```json
{
  "foodName": "Vegetable upma",
  "mealType": "LUNCH",
  "logType": "REGULAR",
  "loggedAt": "2026-11-25T07:45:00.000Z",
  "quantity": 1,
  "servingUnit": "bowl",
  "calories": 280,
  "proteinG": 8,
  "carbsG": 42,
  "fatG": 7
}
```

Returns HTTP 201 with `{ "meal": { ...mealFields, "nutrition": { ...recordedValues } } }`.

### `GET /meals`

Returns `{ meals, pagination }`. Supported filters are `date=YYYY-MM-DD` **or** both `startDate` and `endDate` ISO instants, `mealType`, `logType`, `eatingCue`, `eatingCueDetail`, and case-insensitive literal `search`. `page` defaults to 1, `limit` defaults to 50 and is capped at 100, and `sort=asc|desc` defaults to `desc` by logged time. Date keys are UTC calendar dates; the frontend computes timezone-aware ISO boundaries when it needs a user's local day.

### `GET /meals/:id`

Returns `{ "meal": ... }` for the authenticated owner. Invalid IDs return HTTP 400; missing or other users' meals return HTTP 404.

### `PUT /meals/:id`

Replaces the editable meal fields and returns the updated meal. It requires the same meal fields as `POST`. Omitted optional nutrition values are cleared; send `0` to record zero.

### `DELETE /meals/:id`

Deletes the owner's meal and its corresponding nutrition record, then returns `{ "message": "Meal deleted." }`. Other users' records are not disclosed.

### `GET /meals/summary`

Accepts the same `date` or `startDate`/`endDate` filters and returns `{ "summary": ... }` with MongoDB meal counts, recorded nutrition totals and averages, recorded-value counts, and configured goals. When PostgreSQL is enabled, goal values come from PostgreSQL; meal values still reflect only the MongoDB journal. A nutrient total is `null` when no meal recorded that nutrient; omitted values are not treated as zero.

## PostgreSQL structured meals and food catalog

These routes require the authenticated HttpOnly cookie. Mutations require the existing CSRF token and origin checks. The backend reconciles the verified Mongo user to a PostgreSQL `users` row during registration and retries on login/session restoration if PostgreSQL was unavailable. Relational feature requests also ensure a mapping exists. The operation is idempotent, uses the authenticated Mongo identity, and never accepts an owner ID from the request or copies a password hash. Existing PostgreSQL identity values are not overwritten. Responses include `source: "POSTGRESQL"`. These records remain separate from `/meals` MongoDB journal results; no legacy records are migrated or merged.

### `GET /postgres/food-items`

Returns a paginated catalog. Supports `search`, `category`, `page`, `limit` (maximum 100), and `sort=asc|desc`. Explicitly shared catalog rows are visible to all signed-in users; user-entered foods are visible only to their creator. All per-serving nutrition values are required and are never estimated.

### `POST /postgres/food-items`

Creates a food item owned by the authenticated user. Required body fields are `name`, `category`, `servingLabel`, `servingG`, `calories`, `proteinG`, `carbsG`, `fatG`, `fiberG`, `sugarG`, and `sodiumMg`. Nutrition values must be non-negative and serving weight positive. The optional `micronutrients` object accepts nullable values for supported details; omitted or `null` values remain unknown while an explicit `0` remains zero. User-created items are labeled `USER_ENTERED`; the public API cannot mark them `VERIFIED_SOURCE`. No licensed external nutrition dataset is configured, so catalog values are not independently verified merely by being present. Read/update/delete of another user's item returns 404. Shared catalog items are read-only. A food item referenced by a meal cannot be edited or deleted; create another item to preserve nutrition history.

### `GET /postgres/food-items/:id`, `PUT /postgres/food-items/:id`, `DELETE /postgres/food-items/:id`

Read the current user's item or an explicitly shared catalog row. Updates accept a non-empty subset of food-item fields and are limited to the owner. Deletion is limited to the owner and is rejected while meal records reference the item.

### `GET /postgres/health-goals` and `GET /postgres/health-goals/current`

Return the authenticated user's effective-dated health goals with nullable targets for unset values. Responses identify PostgreSQL as the source and omit internal user and goal IDs.

### `PUT /postgres/health-goals/current` and `DELETE /postgres/health-goals/current`

Create/update the current goal using any of `goalType`, `dailyCalories`, `proteinG`, `carbsG`, `fatG`, `fiberG`, `startDate`, and `endDate`. Omitted fields are preserved; explicit `null` clears nullable targets. Delete removes the current effective goal, not historical goals.

The Settings UI uses `/settings` for a combined profile/preferences save, but configured nutrition targets are written only to PostgreSQL; wellness objectives and other preferences stay in MongoDB. The response includes `dataSources.nutritionGoals`. If PostgreSQL is not configured, existing MongoDB goal behavior remains available and the source is reported as MongoDB.

### `POST /postgres/meals`

Creates a structured `REGULAR` meal from a catalog item. Required fields are `foodId`, `mealType`, positive `quantity`, and offset-bearing ISO `loggedAt`; `notes` and `context` are optional. Food IDs must be shared or belong to the authenticated user. The API snapshots catalog nutrition per serving and returns multiplied meal nutrition with `source: "POSTGRESQL"`.

### `GET /postgres/meals`

Returns only the authenticated user's PostgreSQL meals and pagination. Supports either `date=YYYY-MM-DD` (UTC calendar date) or both offset-bearing `startDate`/`endDate`, plus `mealType`, food-name `search`, `page`, `limit` (maximum 100), and `sort=asc|desc`.

### `GET /postgres/meals/:id`, `PUT /postgres/meals/:id`, `DELETE /postgres/meals/:id`

Read, replace, or delete an owned PostgreSQL meal. `PUT` accepts the same fields as `POST`, refreshes the nutrition snapshot, and updates the record timestamp. Another user's record returns 404. Deleting a meal deletes its snapshot and does not touch MongoDB journal entries.

## Hybrid unplanned meal creation

`POST /meals/unplanned` is the hybrid Quick Log creation path. It requires the authenticated cookie, CSRF validation, and an `Idempotency-Key` header containing a UUID. It does not fall back to the legacy MongoDB meal creation route. Existing `/meals` MongoDB CRUD remains available for historical/legacy journal entries.

The body selects a catalog food using its opaque `food_<uuid>` `publicId`, sends a positive serving quantity, meal type, an offset-bearing ISO timestamp, one canonical cue (`HUNGRY`, `CRAVING`, `OVERATE`, or `JUST_BECAUSE`), and optional cue detail, hunger, mood, context, and notes. Do not send a caller-supplied user ID or nutrition totals. The API resolves the authenticated Mongo identity to its PostgreSQL user, checks catalog ownership, and copies recorded per-serving values into a nutrition snapshot. Incomplete nutrition is rejected; unknown values are never filled with zero or estimated.

Example:

```http
POST /api/meals/unplanned
Idempotency-Key: 3e2b0589-32c5-47ef-a7d7-641fc8659de1
X-CSRF-Token: <in-memory CSRF token>
```

```json
{
  "foodId": "food_70810b17-5e32-4c97-bef5-cfcb15087bb6",
  "mealType": "SNACK",
  "quantity": 1.5,
  "loggedAt": "2026-11-25T22:15:00+05:30",
  "eatingCue": "CRAVING",
  "eatingCueDetail": "CRAVINGS",
  "hungerLevel": 3,
  "context": "Late evening"
}
```

The response contains `{ meal, syncStatus }`, where the meal has an opaque UUID `eventId`, `source: "HYBRID"`, catalog food public ID, calculated snapshot nutrition, and synchronization status. A successfully synchronized new record returns 201; an identical completed replay returns 200. If PostgreSQL commits while Mongo synchronization is pending, the endpoint returns HTTP 202 with `code: "SYNC_PENDING"`. The meal and outbox event commit atomically in PostgreSQL; MongoDB's `unplanned_meals` document is an idempotent supplement, not another journal meal. Reuse of an idempotency key with a changed body returns 409 `IDEMPOTENCY_KEY_REUSED`; a missing/inaccessible food returns 404; invalid or unavailable catalog nutrition returns a safe 4xx error. Retry a lost response with the same key and exact body.

The worker retries transient Mongo failures with bounded backoff and retains terminal failures for explicit operator repair. `npm run db:reconcile:unplanned -- --report` prints a read-only consistency summary. Repair, retry, and expiration cleanup require `--apply` plus `--confirm-database=<configured database name>`; use only the intended local database. Internal PostgreSQL IDs, Mongo `_id`, user IDs, and raw idempotency keys are never returned as API authorization inputs.

### `GET /meals/unplanned`

Returns the authenticated user's hybrid unplanned meal rows from PostgreSQL only, including opaque `eventId`, trusted nutrition snapshot values, and `syncStatus` (`PENDING`, `READY`, or `FAILED`). MongoDB supplements are not emitted as extra meal rows. Requires paired offset-bearing `startDate` and `endDate` instants, plus optional `mealType`, food-name `search`, `page`, `limit` (maximum 100), and `sort`. The client computes both boundaries in the saved account timezone and uses the same bounds for the legacy and PostgreSQL sections. Records with the legacy-unlinked migration state are excluded. There are no hybrid edit/delete endpoints in this phase; the UI presents these rows as read-only to avoid cross-database inconsistency.

## PostgreSQL health tracking

All routes below require the authenticated HttpOnly cookie. The backend derives relational ownership from the verified Mongo authentication identity; caller-supplied user IDs are rejected. Mutations require CSRF and the configured origin. Date/time filters use offset-bearing ISO instants, so the frontend computes day boundaries in the user's configured timezone. Responses identify `source: "POSTGRESQL"`; the UI keeps these records separate from MongoDB meal analytics.

### Exercise logs

- `GET /postgres/exercise-logs` returns paginated owned records. Supports a paired `startDate`/`endDate`, exact `activityType` filter, `page`, `limit` (maximum 100), and `sort=asc|desc`.
- `POST /postgres/exercise-logs` requires `activityType`, positive `durationMin`, non-negative `caloriesBurned`, and offset-bearing `loggedAt`. The calories field is user-recorded as required by the SQL contract; the application does not estimate it.
- `GET /postgres/exercise-logs/:id`, `PUT /postgres/exercise-logs/:id`, and `DELETE /postgres/exercise-logs/:id` read/update/delete only the authenticated owner's record. `PUT` accepts a non-empty subset of write fields. An unknown or foreign record returns 404.

### Body metrics

- `GET /postgres/body-metrics` returns paginated history in recorded-time order. Supports the paired offset-bearing `startDate`/`endDate`, `page`, `limit`, and `sort` filters; this history feeds the Dashboard's weight trend.
- `POST /postgres/body-metrics` requires a positive `weightKg` and offset-bearing `recordedAt`. `heightCm`, `bodyFatPct`, and `waistCm` are optional and remain `null` when unknown; no measurement is inferred. Height is recorded with the measurement, so historical BMI is calculated only when that row has a valid recorded height.
- `GET /postgres/body-metrics/:id`, `PUT /postgres/body-metrics/:id`, and `DELETE /postgres/body-metrics/:id` are owner-scoped. Partial updates preserve omitted fields; explicit `null` clears the nullable measurements.

### Water intake

- `GET /postgres/water-intake` returns a paginated list of the authenticated user's manually recorded water amounts and `totalAmountMl` for the selected range. It accepts a paired offset-bearing `startDate`/`endDate`, `page`, `limit` (maximum 100), and `sort`.
- `POST /postgres/water-intake` requires a positive `amountMl` (maximum 100,000), an offset-bearing `loggedAt`, and an optional note up to 500 characters. Amounts are stored in millilitres as user-entered records.
- `GET /postgres/water-intake/:id`, `PUT /postgres/water-intake/:id`, and `DELETE /postgres/water-intake/:id` are scoped to the authenticated relational owner. Partial updates preserve omitted fields; `notes: null` clears the note. Foreign and unknown records return 404.
- These records do not set a hydration target, estimate unrecorded intake, or affect meal nutrient totals. Migration 008 adds the table; the rollback refuses to drop it while user records exist.

### Meal planning

- `GET /postgres/meal-plans` returns paginated planned meal ideas for the authenticated user. Optional filters are a paired offset-bearing `startDate`/`endDate` range (maximum 93 days), `mealType` (`BREAKFAST`, `LUNCH`, `DINNER`, or `SNACK`), `page`, `limit` (maximum 100), and `sort`.
- `POST /postgres/meal-plans` accepts `{ "title": "Vegetable dosa", "mealType": "BREAKFAST", "plannedFor": "2026-11-26T08:00:00+05:30", "notes": null }`. `title` is required and trimmed (1–180 characters), `plannedFor` is an offset-bearing ISO timestamp, and `notes` is optional (maximum 1,000 characters). Returns HTTP 201 with `{ "source": "POSTGRESQL", "mealPlan": { "publicId", "title", "mealType", "plannedFor", "notes", "createdAt", "updatedAt" } }`.
- `GET /postgres/meal-plans/:id`, `PUT /postgres/meal-plans/:id`, and `DELETE /postgres/meal-plans/:id` use the opaque public UUID and are scoped to the authenticated relational owner. Updates accept a non-empty subset of writable fields; `notes: null` clears notes. Foreign and unknown entries return 404. Internal relational IDs are not returned or accepted for ownership.
- Plans are intentions only. They do not create or change meal logs, nutrition snapshots, or meal totals. Migration 009 adds the table, and its rollback refuses to remove a table that still contains plans.

### Daily nutrient details

- `GET /postgres/nutrition-details?startDate=<offset-bearing instant>&endDate=<offset-bearing instant>&timezone=<IANA zone>` aggregates catalog nutrition snapshots by local calendar date for ranges up to 184 days.
- The response's top-level `source: "POSTGRESQL_REGULAR_MEALS"` totals structured regular meals. A separate `hybridUnplanned` object with `source: "POSTGRESQL_HYBRID_UNPLANNED"` reports linked PostgreSQL Quick Log events and their sync counts; legacy-unlinked PostgreSQL rows are excluded. Neither subtotal includes MongoDB legacy journal entries, and the two subtotals are not combined with each other or the legacy MongoDB totals. The MongoDB supplement is not separately counted. Per-serving snapshot values are multiplied by the recorded quantity. Each nutrient reports its total and the number of meals with a recorded value; the total is `null` when no meal has that nutrient, and recorded zero remains zero.
- `nutritionSource` is `UNKNOWN`, `USER_ENTERED`, or `VERIFIED_SOURCE`. Current catalog creation supports `USER_ENTERED`; no licensed comprehensive dataset is configured. Values are records, not a diagnosis or reference-intake comparison.

### Nutrient alerts

- `GET /postgres/nutrient-alerts` lists owner-scoped alerts. Supports `nutrient`, `status`, paired offset-bearing `startDate`/`endDate`, and pagination. `calculatedFor` is the UTC date ending the five-day comparison, or `null` for legacy alerts whose calculation date was never stored; date filters use that field when present and fall back to the original `createdAt` for legacy rows.
- `PATCH /postgres/nutrient-alerts/:id` accepts `{ "status": "ACKNOWLEDGED" | "RESOLVED" }`. `ACTIVE` is the current unreviewed state and `ACKNOWLEDGED` is the reviewed state because the schema has no separate read flag.

Migration 007 replaces the insert-only trigger with recalculation after meal insert/update/delete and health-goal insert/update/delete. It compares the rolling five-calendar-day average to the effective PostgreSQL goal, skips unavailable targets, labels only above/below comparisons, and deduplicates active alerts per user, nutrient, window, and UTC calculation date. The returned explanation includes the recorded average, target, and window; it is not a diagnosis. Matching or no-longer-applicable active or acknowledged alerts are resolved; acknowledged status remains while the discrepancy persists, and its measured values are refreshed. A later goal change may create a new active alert for a previously resolved calculation date. Legacy alert rows retain a null calculation date because their original window is unknown.

### Stored hunger-pattern observations

- `GET /postgres/hunger-patterns` lists records owned by the user, filtered by `startDate`/`endDate` (date keys applied to `weekStart`) and optional `patternType`, with pagination.
- `POST /postgres/hunger-patterns` requires `weekStart`, `patternType`, `description`, `evidenceCount` (at least 1), and `confidence` (0–1). `keyNutrientGap` is optional.
- `GET /postgres/hunger-patterns/:id`, `PUT /postgres/hunger-patterns/:id`, and `DELETE /postgres/hunger-patterns/:id` provide owner-scoped retrieval and CRUD. Updates accept a non-empty subset of fields.

These rows are explicit user-entered observations. They are not automatically generated from MongoDB meal context, and the existing Patterns analytics continue to calculate from MongoDB journal records. The interface labels both sources separately; neither dataset is silently combined.

## Analytics

The analytics endpoints require the authenticated HttpOnly cookie and return `Cache-Control: no-store`. Every database match uses the verified cookie identity; no user ID is accepted from the client. Requests may include an IANA `timezone` value (the frontend sends the browser's configured timezone). If omitted, the API uses UTC. Date values are `YYYY-MM-DD` calendar dates in that timezone; custom ranges are inclusive and limited to 366 days.

Nutrition totals are `null` when none of the meals in a period recorded that nutrient. A recorded value of `0` remains zero. Goal values are omitted when the user has not configured them, and remaining-goal values are `null` unless both a configured goal and a recorded total are available.

### `GET /analytics/dashboard?date=2026-11-25&timezone=Asia/Kolkata`

Returns `{ date, timezone, summary, meals, mealListPagination }`. The summary contains meal, regular, and unplanned counts; calorie, protein, carbohydrate, and fat totals, averages, and recorded counts; configured goals; and remaining goals. `meals` is limited to the selected local day and the 100 most recently logged records; pagination metadata makes the limit explicit.

### `GET /analytics/trends?range=7&timezone=Asia/Kolkata`

`range` accepts `7`, `30`, or `90`. Alternatively, provide both `startDate` and `endDate` for an inclusive custom range (maximum 366 days). Returns configured goals and a zero-filled day series with meal counts, daily nutrition totals, and per-nutrient recorded-value counts. Empty days have null nutrient totals, not invented zero intake.

### `GET /analytics/patterns?range=30&timezone=Asia/Kolkata`

Accepts the same preset or custom range parameters. Returns current and equal-length previous-period counts, recorded cue and hunger distributions, meal category and time-of-day distributions, common local hours, available mood observations and cue/mood associations, plus a daily trend series. Optional values that were not saved do not contribute to distributions or averages. Mood summaries describe recorded associations and do not imply causation.

All three endpoints aggregate MongoDB meal history. When PostgreSQL is configured, dashboard/trend goal values come from PostgreSQL and `dataSources` identifies this split. Meal date filtering uses the existing `{ userId, loggedAt, _id }` index; nutrition lookups use the unique `{ userId, mealId }` index. Patterns uses two bounded aggregate operations (current period detail and previous-period summary), not an in-memory meal-history fetch.

## Profile and settings

These routes require the authenticated HttpOnly cookie. They always use the verified identity and never accept a user ID. Responses are `Cache-Control: no-store`; `PUT` requests also require CSRF validation. Settings updates are partial: omitted fields are preserved, and nullable optional profile, goal, and reminder-time values can be cleared by sending `null`.

### `GET /settings` and `PUT /settings`

`GET` returns `{ settings: { profile, goals, foodPreferences, applicationPreferences, dataSources } }`. New accounts receive neutral defaults: no configured nutrition goals, `NOT_SET` food style, empty preference lists, enabled notification preference with reminders off, `LIGHT` theme, and UTC timezone. A `PUT` body may contain any combination of these sections. The optional `profile` section can update full name, age, gender, height, weight, and activity level. Email is read-only. Food style accepts `NOT_SET`, `VEGETARIAN`, `NON_VEGETARIAN`, or `VEGAN`. Timezone must be an IANA timezone identifier. With PostgreSQL configured, nutrient targets are stored only in `health_goals`; wellness objectives remain in MongoDB. Without PostgreSQL, existing goal writes use MongoDB. The `dataSources` field names the active source.

Example:

```json
{
  "profile": { "fullName": "Asha Rao", "age": 31 },
  "goals": { "calories": 2000, "proteinG": 80, "objectives": ["Plan simple lunches"] },
  "foodPreferences": { "foodStyle": "VEGETARIAN", "allergies": ["peanuts"] },
  "applicationPreferences": { "timezone": "Asia/Kolkata", "mealReminderEnabled": true, "mealReminderTime": "08:30" }
}
```

### `GET /profile` and `PUT /profile`

`GET` returns `{ profile: { id, fullName, email, createdAt, age, gender, heightCm, weightKg, activityLevel } }`. `PUT` accepts the editable fields from the settings profile section and returns the updated profile and settings. Password hashes, reset tokens, and other sensitive account data are never returned.

### `GET /settings/health-assessment` and `PUT /settings/health-assessment`

Both routes require authentication; `PUT` also requires CSRF validation. Assessment and profile fields are stored in the authenticated account's MongoDB `users` and `usersettings` documents. The API never accepts a user ID. `PUT` accepts a non-empty partial update of age, equation coefficient, height, weight, activity, dietary style/preferences/allergies/foods to avoid, explicit preference review, pregnancy/breastfeeding and relevant-condition safety responses, and a goal preference with optional target weight and timeline. Omitted fields are preserved. Any requested user ID or unknown field is rejected. Cross-field checks compare partial goal/weight updates with already stored values so inconsistent targets cannot be introduced through either this route or profile updates.

The response includes `{ assessment: { profile, assessment, foodPreferences, completion, estimate, dataSources } }`. Saving a draft is supported; a complete, safety-cleared profile is required before personalized recommendations are returned. General food ideas remain separate. The server calculates BMI and adult BMI interpretation for age 20+, and an estimated REE with the Mifflin–St Jeor equation for ages 19–78 when the required equation coefficient and inputs are supplied. TDEE uses selected coarse activity factors (low 1.20, moderate 1.55, high 1.725). These figures are estimates, not prescriptions. No automatic weight-loss/gain calorie target is returned. Under-20 BMI categories, out-of-range energy estimates, undisclosed/reported safety concerns, or an unselected equation coefficient do not produce those outputs. A maintenance estimate is written to PostgreSQL `health_goals` only after the user explicitly chooses the save action in the UI.

New registrations are directed to `/onboarding`; existing sign-in continues to open `/dashboard`. Users can reopen the assessment from Settings.

## Recommendations

Recommendations require authentication and use the same verified account identity as settings and meal analytics. Recommendation IDs are account-scoped opaque IDs, so an ID copied from another account cannot be read or used for feedback. Recommendation reads return `Cache-Control: no-store`; all mutations require CSRF validation.

### `GET /recommendations`

Returns `{ plan }` with the 30-day period, meal count, nutrition-value coverage, supported pattern observations, `personalized` recommendations, and a separate `general` food-ideas list. Personalized rules have minimum evidence thresholds and explain the recorded counts behind each suggestion. Missing nutrition remains unknown. Food candidates are filtered against saved food style, dietary preferences, allergies, and foods to avoid. General ideas are explicitly labeled and are not presented as personalized.

The initial rule set uses the existing Patterns and nutrition trend aggregation internally. It is deterministic and rule-based; it does not call or claim to use an AI model. Fibre and ingredient variety are offered as general ideas because meal entries do not contain structured ingredient detail for those assessments.

### `GET /recommendations/:id`

Returns `{ recommendation }` only when that account's current plan contains the ID; otherwise returns 404.

### `POST /recommendations/:id/feedback`

Accepts at least one boolean field, for example `{ "helpful": true, "relevant": true }`. Feedback is stored against the authenticated user and the account-scoped recommendation ID.

### `GET /recommendations/saved`

Returns up to 100 saved recommendation snapshots with feedback state. A saved idea is checked again against the user's current food restrictions before it is returned.

### `POST /recommendations/:id/save` and `DELETE /recommendations/:id/save`

Save the current recommendation snapshot or remove it from the saved list. Feedback is retained when an item is unsaved. Saved snapshots remain available if their rule no longer appears in current analytics, subject to current dietary and allergy exclusions.

## Health endpoints

### `GET /health`

Liveness check. Returns HTTP 200 while the Express process serves requests.

### `GET /health/db`

Performs a MongoDB ping. Returns HTTP 200 with `dependencies.mongodb: "connected"` only after a successful ping; otherwise returns HTTP 503.
+

## Smart Meal Logger

- `POST /meals/analyze-nutrition` requires a verified session, CSRF token and UUID `Idempotency-Key`. Accepts `foodName`, optional opaque `foodPublicId`, confirmed `serving.quantity/unit`, optional `preparationMethod`, and optional ingredient names. The server returns verified catalog nutrition when the selected catalog record is marked verified; otherwise it uses the configured server-side OpenRouter model (defaults to `nvidia/nemotron-3.5-super-vl:free`) and returns schema-validated `ESTIMATED` values. Unknown micronutrients remain `null`; the image is not sent to OpenRouter. Provider fallbacks are disabled.
- `POST /meals/smart` requires a verified session, CSRF token and UUID `Idempotency-Key`. Saves one PostgreSQL meal group with 1–20 catalog or manual food items. `logType` may be `REGULAR` or `UNPLANNED`; unplanned groups enqueue linked MongoDB behavioral-supplement sync. Client-supplied nutrient values are rejected, and attaching an `analysisId` to a `VERIFIED_SOURCE` catalog item returns `409 VERIFIED_CATALOG_PRECEDENCE`. New groups return 201, exact replays return 200, and key/payload conflicts return 409. Migrations 011 and 012 must be applied in that environment; otherwise the endpoint returns a migration-required error.
- `GET /meals/smart` accepts a required `startDate` and `endDate` timestamp, optional `mealType` and `search`, and `page`/`limit`. The response identifies PostgreSQL as the source and returns each logical meal group with its food items once (including `category`, `catalogServingLabel`, `catalogServingG`, and `nutritionSource` for verified catalog items).
- `GET /meals/smart/analytics` returns source-labelled PostgreSQL group totals (`summary`, `daily`, `mealTypeBreakdown`, and `provenance` counts for verified/estimated/unknown items) for an explicit date range and IANA timezone. Smart-group item rows are excluded from legacy per-item meal summaries.
- `GET /meals/smart/:publicId` reads an owned active group; `PUT` updates with `expectedRevision` and an idempotency key; `DELETE` soft-deletes with the same concurrency and replay safeguards. Cross-user access returns not found. Unplanned edits/deletes enqueue revisioned supplement upserts/tombstones.
- `POST /meals/smart/:publicId/retry-sync` queues a retry of the current failed unplanned revision (`202`); `GET /meals/smart/sync-failures` lists the authenticated user's safe failure state.

The old `POST /meals/unplanned` contract remains compatible for a single verified catalog food. Smart unplanned groups use migration 012's separate group outbox and linked MongoDB supplement; legacy meal reconciliation excludes Smart-group child rows. Migrations 011 and 012 have been tested only in isolated databases and have not been applied to populated `wellora`. See [Smart Meal Logger contract](smart-meal-logger-contract.md).

## Errors and cross-origin requests

Errors use a consistent envelope:

```json
{
  "error": { "code": "NOT_FOUND", "message": "Route GET /api/missing was not found." },
  "requestId": "..."
}
```

Validation details may be included for invalid request bodies. Unexpected errors return a generic 500 message; internal exception messages, submitted credentials, and password hashes are not returned. Helmet supplies standard security headers.
# Administrator API

All endpoints below require an authenticated administrator. Unsafe methods require the existing CSRF token/header pair. User list endpoints are paginated. `DELETE /api/admin/users/:id` requires `{ "expectedEmail": "registered.user@example.com", "confirmation": "DELETE" }`, cannot target the current administrator, requires PostgreSQL configuration, and waits until that account has no pending hybrid-meal outbox work. User role and account status are read from MongoDB on each authenticated request.

- `GET /api/admin/dashboard`
- `GET /api/admin/users?search=&role=&status=&sort=&direction=&page=&limit=`
- `GET /api/admin/users/:id`
- `PATCH /api/admin/users/:id/role` with `{ "role": "user" | "admin" }`
- `PATCH /api/admin/users/:id/status` with `{ "status": "active" | "disabled" }`
- `DELETE /api/admin/users/:id`
- `GET /api/admin/food-items?search=&category=&scope=&page=&limit=`
- `POST /api/admin/food-items`, `PATCH /api/admin/food-items/:id`, and `DELETE /api/admin/food-items/:id`
- `GET /api/admin/system/health`
- `GET /api/admin/activity-logs?page=&limit=`

Food catalog endpoints require configured PostgreSQL and reuse the existing normalized `food_items` table. They do not create nutritional estimates. Recognition health is read from the configured AI service; request counts are not currently tracked. See the backend README for the interactive first-admin promotion command and deletion behavior.
