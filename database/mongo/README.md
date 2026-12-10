# WELLORA MongoDB schema foundation

Mongoose schemas and indexes are defined in `backend/app/models/`. MongoDB stores the six document types below. Every user-owned document is scoped to its required `userId` reference. Authenticated APIs are active for meals and nutrition, analytics, profile and settings, recommendations, and recommendation feedback.

## Collections and relationships

| Model / collection | Important fields | Relationships and indexes |
|---|---|---|
| `User` | `fullName`, normalized unique `email`, `passwordHash`, optional `age`, `gender`, `heightCm`, `weightKg`, `activityLevel`, password-reset token hash/expiry | Unique index on `email`; password and reset hashes have `select: false`; sparse unique reset-token hash index; timestamps |
| `Meal` | `userId`, `foodName`, `mealType`, `logType`, `quantity`, `servingUnit`, `loggedAt`, cue/context/mood fields | `userId` references User; indexes `(userId, loggedAt)` and `(userId, logType, loggedAt)` |
| `Nutrition` | `userId`, `mealId`, optional `calories`, `proteinG`, `carbsG`, `fatG`, `fiberG`, `sugarG`, `sodiumMg` | Meal and User references; unique `(userId, mealId)`; absent nutrient fields remain unknown rather than zero |
| `UserSettings` | `userId`, goals, food preferences, application preferences | Unique index on `userId`; timestamps. Profile attributes live on User to avoid duplicate storage. |
| `EatingPattern` | `userId`, `weekStart`, `weekEnd`, `patternType`, description, evidence count, confidence, evidence summary | Index `(userId, weekStart desc)`; confidence constrained to 0–1; descriptions are associations, not causal claims |
| `RecommendationFeedback` | `userId`, `recommendationKey`, optional helpful/relevant feedback, saved state | Unique `(userId, recommendationKey)`; timestamps |
| `UnplannedMeal` (`unplanned_meals`) | PostgreSQL meal public UUID, BSON Int64 link to relational `meal_id`, relational owner ID, canonical/detail cue, context, hunger, moods, raw text/NLP metadata, revision and sync state | Unique `linked_meal_log_id` ensures at most one supplement per hybrid PostgreSQL meal; `(user_id, created_at desc)` supports owner history; timestamps |

All schemas use Mongoose timestamps (`createdAt`, `updatedAt`) and omit the version key. Production startup disables automatic index creation; run an explicit reviewed index migration before deploying a production database. Development enables schema indexes automatically.

## Authentication data lifecycle

Registration normalizes email and stores only a bcrypt hash. It creates the unique `UserSettings` document immediately after the User; if settings creation fails, registration attempts to remove the new User. MongoDB's unique email index handles concurrent duplicate registrations. Password reset stores only a SHA-256 token hash and expiry; the raw token is not returned publicly. Reset clears those fields after use. Access JWTs are stateless and are not persisted in MongoDB or revoked on logout.

## Isolation and integrity notes

- `userId` is required and immutable on user-owned records.
- `Nutrition` has a unique user/meal pair to avoid duplicate nutrition summaries for one user's meal.
- Meal categories and log kinds match the existing frontend enums. Nutrient values are optional and non-negative; absence is preserved.
- Meal and nutrition services scope referenced records to the same authenticated `userId`; Mongoose references alone do not enforce cross-document ownership.
- Meal deletion removes its matching Nutrition document through the service layer. MongoDB transactions and general-purpose cascade behavior are not implemented, so production operations spanning multiple documents should be reviewed for transaction support before scaling.

The approved architecture retains Express/TypeScript and uses PostgreSQL for structured relational data while retaining MongoDB/Mongoose for authentication, the existing journal, profile and preference fields, recommendations, and supplemental unplanned-meal details/NLP metadata. PostgreSQL owns configured nutrition goals, the relational user mapping, catalog-backed regular meals, and new hybrid unplanned-meal events. A hybrid event is canonical in PostgreSQL `meal_logs` plus its nutrition snapshot; exactly one Mongo `unplanned_meals` supplement is linked by the SQL internal meal key and uses the relational owner key. The transactional outbox retries synchronization after partial failures. Existing MongoDB `Meal` documents and legacy CRUD are unchanged; historical documents are not migrated or dual-written. The supplement is not a second journal entry and must not be counted independently.
