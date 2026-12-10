# Smart Meal Logger: API and Persistence Contract

Status: Smart Meal group creation, edit/delete, group-level hybrid synchronization, and PostgreSQL group analytics are implemented in source. Migrations 011 and 012 are additive and have only been exercised in isolated test databases during this phase; they must not be applied to populated `wellora` without explicit approval. Nutrition estimation uses the server-configured OpenRouter model (default `nvidia/nemotron-3.5-super-vl:free`); it remains unavailable when the backend key is absent or the selected model/provider is unavailable.

## Unified experience and preserved routes

- `/meals` renders the Smart Meal Logger composer and the existing date-filtered meal history.
- `/quick-log` redirects to `/meals?mode=unplanned`.
- `/recognize` redirects to `/meals?mode=image`.
- The query mode selects the initial entry method; there is one composer.
- Existing MongoDB journal records, PostgreSQL regular meals, hybrid Quick Log records, and new PostgreSQL Smart Meal groups stay in separately labelled history sections. Existing meal APIs and historic records are preserved.

## Food identification and serving rules

1. **Image:** after the user checks the one-time consent box, JPEG/PNG is sent to the authenticated Express recognition proxy, which forwards it to the existing FastAPI classifier. It returns candidate class names and confidence only. The user must select/correct a candidate in the catalog or use manual entry. This classifier does not reject non-food images reliably, identify portion sizes, or provide nutrition.
2. **Catalog:** `GET /api/postgres/food-items` searches shared records and the authenticated user's private records. Public opaque IDs are used by the client; authorization is rechecked by the backend.
3. **Manual:** the user may enter a food name, category, serving unit, and quantity. Unknown nutrition is retained as `NULL`; client-submitted nutrient values are rejected.
4. All serving amounts are confirmed by the user. Verified catalog values are scaled from the catalog serving, or from grams only when a gram weight exists. No portion is inferred from the photograph.

## Nutrition source priority

- A complete `VERIFIED_SOURCE` catalog selection uses its stored values and provenance; it is never overwritten by an estimate. Attempting to attach an `analysisId` to a `VERIFIED_SOURCE` catalog item returns `409 VERIFIED_CATALOG_PRECEDENCE`.
- Other catalog entries and manual foods may request a text-only OpenRouter estimate after the user confirms the food and serving. The original image, notes, and credentials are not sent to OpenRouter.
- Missing provider configuration (missing `OPENROUTER_API_KEY` or empty `OPENROUTER_MODEL`) returns `503 NUTRITION_ESTIMATION_NOT_CONFIGURED`. The user can continue with verified catalog values or unavailable/null nutrition.
- Estimates are marked `LLM_ESTIMATED` with provider/model, assumptions, uncertainty and timestamp; they are not verified measurements or catalog facts. Optional markdown JSON fences in string responses are stripped before strict schema validation; embedded provider error objects, empty responses, malformed JSON, timeouts, HTTP 401/402/404/429, and HTTP 5xx (at most one bounded retry) are handled explicitly.

## Nutrition analysis API

`POST /api/meals/analyze-nutrition`

Headers: authenticated HttpOnly session cookie, CSRF token, and UUID `Idempotency-Key`.

Request:

```json
{
  "foodName": "Vegetable pulao",
  "foodPublicId": "food_<uuid>",
  "serving": { "quantity": 200, "unit": "g" },
  "preparationMethod": "Cooked",
  "ingredients": ["rice", "vegetables"]
}
```

`foodPublicId`, preparation, and ingredients are optional. The server validates a strict structured response and returns normalized core and optional nutrients, using `null` when an optional nutrient is unavailable, plus `analysisId`, `status`, source/model, assumptions and uncertainty. Negative, non-finite, missing-core, extra-key, invalid-JSON, and oversized responses are rejected. The output does not expose the API key or provider response.

OpenRouter is asked for all 24 core/additional nutrient fields in snake_case. The backend normalizes those keys to the existing camelCase API contract before validation and persistence. Smart Meal snapshots retain nullable values and estimate provenance; the nutrition-details API includes those snapshots alongside historical regular meal snapshots. No migration is needed for these fields: migrations 006 and 011 already provide the nullable nutrient columns used by this flow.

Repeating the same request with the same key replays its stored response. Reusing a key for a different request returns `409 IDEMPOTENCY_KEY_REUSED`. A timeout is recorded as uncertain because a provider may have received the request; the UI does not retry automatically. It permits an explicit new attempt only after explaining the possibility of another provider charge.

## Smart meal write and history APIs

- `POST /api/meals/smart`: save a PostgreSQL Smart Meal group. `REGULAR` groups stay PostgreSQL-only; `UNPLANNED` groups create a PostgreSQL group plus a transactional group-outbox event that writes a linked MongoDB behavioral supplement.
- `GET /api/meals/smart?startDate=...&endDate=...&mealType=...&search=...&page=...&limit=...`: list a user's Smart Meal groups.
- `GET /api/meals/smart/:publicId`: retrieve one active group by its opaque public UUID.
- `PUT /api/meals/smart/:publicId`: update a group using `expectedRevision` and an idempotency key. Item changes and nutrition snapshots are transactional; unplanned edits advance the group revision and enqueue a matching supplement update.
- `DELETE /api/meals/smart/:publicId`: soft-delete the group using `expectedRevision` and an idempotency key. Unplanned deletion queues a revisioned Mongo supplement tombstone. Soft-deleted groups are excluded from normal history and analytics.
- `POST /api/meals/smart/:publicId/retry-sync`: retry a failed current-revision supplement write/delete; returns `202` when queued.
- `GET /api/meals/smart/sync-failures`: list the authenticated user's current failed group synchronizations using only public identifiers and safe status metadata.
- `GET /api/meals/smart/analytics`: return PostgreSQL Smart-group nutrition totals, daily summaries, meal-type breakdown, and provenance counts (`verifiedCount`, `estimatedCount`, `unknownCount`) for the requested date range and IANA timezone.
- Dashboard integration displays Today's Smart Meal intake (calories, protein, carbohydrates, fat, and provenance badges compared read-only against configured goals), 7-day daily nutrition summaries, 7-day meal-type breakdown, and Today's Smart Meal history, kept separate from legacy MongoDB and legacy per-item PostgreSQL totals to prevent double-counting.
- Both require authentication. POST also requires CSRF and a UUID `Idempotency-Key`.

Request:

```json
{
  "mealType": "LUNCH",
  "loggedAt": "2026-12-09T07:30:00.000Z",
  "notes": "Optional meal note",
  "items": [
    {
      "source": "CATALOG",
      "foodPublicId": "food_<uuid>",
      "quantity": 1,
      "servingUnit": "1 bowl",
      "analysisId": null
    },
    {
      "source": "MANUAL",
      "foodName": "Homemade vegetable upma",
      "category": "Breakfast",
      "quantity": 200,
      "servingUnit": "g"
    }
  ]
}
```

Items are bounded to 1–20. Unknown fields (including client-supplied nutrition) are rejected. Groups are committed atomically in PostgreSQL. New saves return `201`, exact replays return `200`, and key/payload conflicts return `409 IDEMPOTENCY_KEY_REUSED`. Concurrent edits from the same revision are serialized; one can advance the revision and stale edits receive `409 SMART_MEAL_REVISION_CONFLICT`. Edits/deletes are themselves idempotent and preserve prior revisions. These group APIs require migrations 011 and 012; absent schema produces a safe migration-required error.

The client invalidates meal, health, and Smart Meal group caches after a successful write. The Smart history returns one logical group containing its foods, so rows are not shown a second time in the per-item PostgreSQL regular-meal list.

## Hybrid unplanned synchronization and legacy compatibility

The existing `POST /api/meals/unplanned` remains backward compatible and accepts **one verified catalog food per unplanned event** using the original per-item outbox. Smart Meal unplanned groups use the additive group-level outbox and `SmartMealSupplement` Mongo collection. PostgreSQL is authoritative for group identity, food items, confirmed quantities, nutrition snapshots, provenance and lifecycle revision; MongoDB contains linked cue/context supplements only. Both records share the opaque group UUID and revision. Repeated delivery is idempotent, newer events supersede terminally failed older revisions, and tombstones represent deletion. The legacy MongoDB meal journal and its reconciler remain separate; legacy reconciliation explicitly excludes Smart-group rows to prevent cross-pipeline repair or duplicate counting.

The unified composer sends regular and unplanned groups through `/api/meals/smart`; cue and behavioral fields are retained in PostgreSQL and synchronized to MongoDB only for unplanned groups. If Mongo delivery is pending or failed, the group remains available in PostgreSQL and the UI exposes retry/status separately. Dashboard source panels keep legacy MongoDB, legacy per-item PostgreSQL, and Smart Meal group analytics separate; Smart group child rows are excluded from legacy PostgreSQL meal totals.

## Migration 011

The additive migration creates `meal_groups`, `meal_group_items`, and `meal_nutrition_analysis_requests`; adds nullable nutrient fields and estimate provenance to snapshots; allows unknown serving/nutrition values to remain `NULL`; scopes catalog uniqueness by owner; and links meal-log rows to their group. It does not migrate historical MongoDB meals. Its rollback refuses to proceed if Smart Meal data exists or if existing data cannot satisfy the prior constraints.

Test migration 011 only in a dedicated isolated PostgreSQL test database. Do not apply or roll it back on populated `wellora` without explicit approval.

## Migration 012: group lifecycle and synchronization

Migration 012 adds a positive group revision, soft-delete timestamp, detailed cue/hunger/mood fields, and an explicit group hybrid-sync state; it adds idempotent group mutation request records and a revisioned `meal_group_sync_outbox`. It does not delete or backfill historical meal records. Its down migration is guarded and refuses rollback after group lifecycle or outbox activity; rollback and reapplication are verified only in an isolated test database. Do not apply, roll back, or migrate populated `wellora` without explicit approval.

## OpenRouter setup

Configure only the backend environment:

```dotenv
OPENROUTER_API_KEY=replace_with_your_server_side_key
OPENROUTER_MODEL=nvidia/nemotron-3.5-super-vl:free
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
OPENROUTER_TIMEOUT_MS=20000
NUTRITION_ANALYSIS_RATE_LIMIT_WINDOW_MS=900000
NUTRITION_ANALYSIS_RATE_LIMIT_MAX=3
```

Use real values only in the ignored local `backend/.env`. Never use a Vite variable, commit a key, or print it. The backend uses structured JSON output, disables provider fallback, validates all model output, retries at most once for transient HTTP 5xx responses, and does not automatically retry timeouts or rate limits. A real provider request must be reported separately from mocked provider tests; no provider result is verified catalog nutrition.

