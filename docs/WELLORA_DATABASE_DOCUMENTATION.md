# WELLORA Database Documentation

## Hybrid database responsibilities

| Data | Authority | Notes |
|---|---|---|
| Authentication users, password hashes, sessions' account identity | MongoDB | Mongo `users` collection; passwords are bcrypt hashes and are never copied to PostgreSQL. |
| Profile attributes, food preferences, reminders, health assessment | MongoDB | `users` and `usersettings`; settings are owner-scoped. |
| Legacy meal journal and its nutrition records | MongoDB | Existing `/api/meals` path; historical rows are not migrated. |
| Relational identity mapping | PostgreSQL | `users.mongo_user_id` is unique and password-free; authenticated Mongo identity drives reconciliation. |
| Nutrition goals, catalog, regular meal records and snapshots | PostgreSQL | Catalog nutrition is recorded with provenance; missing values remain unknown. |
| New hybrid unplanned meals | PostgreSQL event + MongoDB supplement | PostgreSQL `meal_logs` and outbox are canonical; one linked Mongo `unplanned_meals` supplement contains detail/context. |
| Exercise, body metrics, recorded water intake, nutrient alerts, manual hunger observations | PostgreSQL | User ownership enforced via relational mapping. Water entries are observations and are not hydration goals. |
| Planned meal ideas | PostgreSQL | Owner-scoped intentions; separate `meal_plan_entries` table and not included in meal or nutrition totals. |
| Computed historical analytics, recommendations and feedback | MongoDB | Existing analytics remain Mongo-only; recommendations are not generated from merged meal totals. |

## PostgreSQL schema and migrations

The nine original relational entities are `users`, `health_goals`, `food_items`, `meal_logs`, `exercise_logs`, `body_metrics`, `nutrient_alerts`, `hunger_patterns`, and `recommendations`. Additional tables support nutrition snapshots, hybrid idempotency, and a transactional outbox. Exact columns, constraints, relationships, four views, alert trigger, migration checksums, and rollback caveats are documented in [`../database/postgres/README.md`](../database/postgres/README.md) and the versioned SQL under [`../database/migrations/`](../database/migrations/).

Current migration files are paired `.up.sql`/`.down.sql` versions 001–009. Applied status is environment-specific; do not infer that a migration ran merely because a file exists. The API does not execute migrations at startup. Review every down migration before using it; migration 006 protects populated newly added values from destructive rollback. Migration 007 preserves alert rows, adds nullable calculation-date provenance, and replaces insert-only alert generation with recalculation triggers. Migration 008 adds owner-scoped water-intake observations in millilitres; its rollback refuses to drop the table while records remain. Migration 009 adds owner-scoped planned meal entries, deliberately separate from meal logs; its rollback also refuses to drop the table while entries remain.

### Local verification snapshot — 2026-12-07

The configured local application target was guarded and verified with `current_database() = wellora`. The backend migration-status command reported migrations 001–006 applied with current checksums and 007–009 pending. Read-only aggregate queries found one relational user row, one non-null `mongo_user_id` mapping, and zero PostgreSQL password-hash values. `/api/health` and `/api/health/db` both returned HTTP 200; the latter reported MongoDB and PostgreSQL connected. No application migrations or records were changed for this snapshot. Water persistence, meal planning, and the new nutrient-alert recalculation migration are not yet schema-enabled on this database.

Run status and forward migrations from `backend/` only after verifying the configured database name and purpose:

```sh
npm run db:migrate:status
npm run db:migrate
npm run db:migrate:status
```

PostgreSQL integration tests require explicitly configured, isolated `POSTGRES_TEST_*` variables and an empty test schema. The test runner validates target identity and does not drop the database. Never use application or production credentials for destructive test runs.

## MongoDB collections

Mongoose models in `backend/app/models/` cover `users`, `meals`, `nutritions`, `usersettings`, `eatingpatterns`, `recommendationfeedbacks`, `unplanned_meals`, and admin audit/operation records. Actual collection naming follows the model/Mongoose mapping; inspect the model before writing operational queries. User records are not deleted or migrated by this documentation.

The [`../database/mongo/README.md`](../database/mongo/README.md) records model fields, indexes, and integrity limitations. MongoDB transactions are not generally used across legacy meal and nutrition documents; service-level ownership and cleanup behavior should be considered for future hardening.

## Analytics and limitations

- PostgreSQL views group daily rows using UTC. `GET /api/postgres/nutrition-details` supports timezone-aware aggregation for PostgreSQL meal sources.
- MongoDB meal analytics use their own application aggregation path.
- Dashboard/Patterns must keep sources explicit; no broad cross-database total is currently defined.
- Migration 007 recalculates managed nutrient alerts after meal edits/deletes and goal changes. Legacy alerts with unknown calculation dates remain untouched. Acknowledged alerts retain their status while discrepancies remain, and are resolved when comparisons clear; resolved dates can be reevaluated if a later goal change makes an alert relevant again. The SQL alert view still uses UTC calendar dates.
- No licensed, comprehensive food nutrition dataset is configured. Catalog rows may be user-entered and are not verified simply because they exist.
- There is no historical MongoDB-to-PostgreSQL meal migration.

Never place credentials in migrations, source, screenshots, or reports. Use ignored `.env` files and the placeholder templates.
