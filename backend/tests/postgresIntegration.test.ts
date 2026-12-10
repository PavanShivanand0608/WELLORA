import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Pool } from 'pg'
import mongoose from 'mongoose'
import request from 'supertest'
import { test } from 'node:test'
import { createApp } from '../app/app.js'
import { closePostgresPool, connectToPostgres, getPostgresPool } from '../app/database/postgres.js'
import { connectToMongo, disconnectFromMongo } from '../app/database/mongo.js'
import { UnplannedMeal, User, UserSettings } from '../app/models/index.js'
import { AdminActivity } from '../app/models/AdminActivity.js'
import { applyPendingMigrations, getMigrationStatus, rollbackLastMigration } from '../app/database/migrations.js'
import { assertIsolatedTestDatabaseName, dropIsolatedMongoDatabase, isolatedTestConfig } from './helpers.js'
import { claimPendingMealSyncEvents, failMealSyncEvent, getMealSyncState, retryFailedMealSyncEvent } from '../app/repositories/postgres/mealSyncOutboxRepository.js'
import { UnplannedMealLinkConflictError, upsertUnplannedMealSupplement } from '../app/repositories/mongo/unplannedMealsRepository.js'
import { processMealSyncEvent, startUnplannedMealOutboxWorker } from '../app/services/unplannedMealOutboxService.js'
import { processSmartMealGroupOutbox } from '../app/services/smartMealGroupOutboxService.js'
import { SmartMealSupplement } from '../app/models/SmartMealSupplement.js'
import { reconcileUnplannedMealState } from '../app/services/unplannedMealReconciliationService.js'
import { deleteRelationalUserByMongoIdentity } from '../app/repositories/postgres/usersRepository.js'

const testKeys = [
  'POSTGRES_TEST_HOST',
  'POSTGRES_TEST_PORT',
  'POSTGRES_TEST_DATABASE',
  'POSTGRES_TEST_USER',
  'POSTGRES_TEST_PASSWORD',
] as const
const testValues = Object.fromEntries(testKeys.map((key) => [key, process.env[key]]))
const configured = testKeys.every((key) => Boolean(testValues[key]))
const partiallyConfigured = testKeys.some((key) => Boolean(testValues[key])) && !configured
const migrationsDirectory = resolve(process.cwd(), '../database/migrations')

const testPassword = 'Wellora-Phase52-Postgres-Integration-2026!'
const adminSetupSecret = 'one-time-admin-setup-secret-for-postgres-tests'

type ApiTestClient = ReturnType<typeof request.agent>

async function apiCsrf(client: ApiTestClient, origin: string): Promise<string> {
  const response = await client.get('/api/auth/csrf').set('Origin', origin)
  assert.equal(response.status, 200)
  return response.body.csrfToken as string
}

async function apiWrite(client: ApiTestClient, origin: string, method: 'post' | 'put' | 'patch' | 'delete', path: string, body?: unknown) {
  const csrf = await apiCsrf(client, origin)
  const action = method === 'post' ? client.post(path)
    : method === 'put' ? client.put(path)
      : method === 'patch' ? client.patch(path)
        : client.delete(path)
  action.set('Origin', origin).set('X-CSRF-Token', csrf)
  return body === undefined ? action.send() : action.send(body as object)
}

async function apiCreateHybridMeal(client: ApiTestClient, origin: string, idempotencyKey: string, body: object) {
  const csrf = await apiCsrf(client, origin)
  return client.post('/api/meals/unplanned')
    .set('Origin', origin)
    .set('X-CSRF-Token', csrf)
    .set('Idempotency-Key', idempotencyKey)
    .send(body)
}

async function apiCreateIdempotentMealWrite(client: ApiTestClient, origin: string, path: string, idempotencyKey: string, body: object) {
  const csrf = await apiCsrf(client, origin)
  return client.post(path)
    .set('Origin', origin)
    .set('X-CSRF-Token', csrf)
    .set('Idempotency-Key', idempotencyKey)
    .send(body)
}

async function apiUpdateIdempotentMeal(client: ApiTestClient, origin: string, publicId: string, idempotencyKey: string, body: object) {
  const csrf = await apiCsrf(client, origin)
  return client.put(`/api/meals/smart/${encodeURIComponent(publicId)}`)
    .set('Origin', origin).set('X-CSRF-Token', csrf).set('Idempotency-Key', idempotencyKey).send(body)
}

async function apiRegister(client: ApiTestClient, origin: string, email: string, fullName: string) {
  const response = await apiWrite(client, origin, 'post', '/api/auth/register', {
    fullName, email, password: testPassword, confirmPassword: testPassword,
  })
  assert.equal(response.status, 201)
  const login = await apiWrite(client, origin, 'post', '/api/auth/login', { email, password: testPassword })
  assert.equal(login.status, 200)
  return login.body.user as { id: string; email: string }
}

async function apiSetupFirstAdmin(client: ApiTestClient, origin: string, email: string) {
  const csrf = await apiCsrf(client, origin)
  return client.post('/api/auth/first-admin')
    .set('Origin', origin)
    .set('X-CSRF-Token', csrf)
    .set('X-Admin-Setup-Secret', adminSetupSecret)
    .send({ fullName: 'First Administrator', email, password: testPassword, confirmPassword: testPassword })
}

if (partiallyConfigured) {
  test('PostgreSQL integration settings must be supplied as a complete POSTGRES_TEST_* set', () => {
    assert.fail('Set all POSTGRES_TEST_* values, or leave all of them unset to skip PostgreSQL integration tests.')
  })
} else if (!configured) {
  test('PostgreSQL schema integration suite requires an explicitly configured isolated database', { skip: 'POSTGRES_TEST_* variables are not configured.' }, () => {})
} else {
  test('PostgreSQL migrations create and roll back the relational schema in an empty *_test database', async (context) => {
    const database = assertIsolatedTestDatabaseName(testValues.POSTGRES_TEST_DATABASE, 'PostgreSQL')

    const pool = new Pool({
      host: testValues.POSTGRES_TEST_HOST,
      port: Number(testValues.POSTGRES_TEST_PORT),
      database,
      user: testValues.POSTGRES_TEST_USER,
      password: testValues.POSTGRES_TEST_PASSWORD,
      max: 2,
      connectionTimeoutMillis: 2_000,
      idleTimeoutMillis: 1_000,
      application_name: 'wellora-postgres-test',
    })
    let ownsMigrationTable = false
    context.after(async () => {
      try {
        if (ownsMigrationTable) {
          // Clear synthetic test rows created by this isolated suite so partial failures never block rollback.
          await pool.query('DELETE FROM public.users').catch(() => {})
          await pool.query('DELETE FROM public.food_items').catch(() => {})
          while (await rollbackLastMigration(pool, migrationsDirectory)) { /* Roll back only migrations created by this isolated suite. */ }
          await pool.query('DROP TABLE IF EXISTS public.wellora_schema_migrations')
        }
      } finally {
        await pool.end()
      }
    })

    const identity = await pool.query<{ current_database: string }>('SELECT current_database()')
    assert.equal(identity.rows[0]?.current_database, database)
    const preexisting = await pool.query<{ relation_name: string; relation_kind: string }>(`
      SELECT c.relname AS relation_name, c.relkind AS relation_kind
      FROM pg_class AS c
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
      ORDER BY c.relname
    `)
    assert.deepEqual(preexisting.rows, [], 'Test database public schema must be empty; refusing to touch existing objects or user data.')

    const firstStatus = await getMigrationStatus(pool, migrationsDirectory)
    assert.equal(firstStatus.migrations.length, 13)
    assert.ok(firstStatus.migrations.every((migration) => migration.state === 'pending'))

    const applied = await applyPendingMigrations(pool, migrationsDirectory)
    ownsMigrationTable = true
    assert.deepEqual(applied, [
      '001_relational_core', '002_analytics_views_and_alert_trigger',
      '003_postgres_application_integration', '004_user_owned_food_catalog',
      '005_hybrid_unplanned_outbox', '006_nutrition_detail_and_height_snapshots',
      '007_recalculate_nutrient_alerts', '008_water_intake_logs', '009_meal_plan_entries',
      '010_health_onboarding_and_weight_checkins',
      '011_smart_meal_logger', '012_smart_meal_group_lifecycle', '013_retire_unused_tables',
    ])
    assert.deepEqual(await applyPendingMigrations(pool, migrationsDirectory), [], 'Repeated up must be idempotent.')

    // Verify Migration 013 retired the 3 unused tables (19 tables remaining) and rolls back cleanly to restore them.
    for (const retiredTable of ['recommendations', 'health_onboarding_completions', 'weight_checkin_requests']) {
      const reg = await pool.query<{ name: string | null }>('SELECT to_regclass($1)::text AS name', [`public.${retiredTable}`])
      assert.equal(reg.rows[0]?.name, null, `Migration 013 must drop public.${retiredTable}`)
    }
    const tablesAfter013 = await pool.query<{ n: number }>(`
      SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `)
    assert.equal(tablesAfter013.rows[0]?.n, 19)

    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '013_retire_unused_tables')
    for (const restoredTable of ['recommendations', 'health_onboarding_completions', 'weight_checkin_requests']) {
      const reg = await pool.query<{ name: string | null }>('SELECT to_regclass($1)::text AS name', [`public.${restoredTable}`])
      assert.equal(reg.rows[0]?.name, restoredTable, `Migration 013 rollback must restore public.${restoredTable}`)
    }
    const restoredIndexes = await pool.query<{ indexname: string }>(`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `)
    for (const restoredIndex of [
      'recommendations_user_created_at_idx',
      'recommendations_pattern_idx',
      'weight_checkin_requests_one_checkin_per_due_period_idx',
      'weight_checkin_requests_one_skip_per_local_day_idx',
      'weight_checkin_requests_user_created_idx',
    ]) {
      assert.ok(restoredIndexes.rows.some((row) => row.indexname === restoredIndex), `Migration 013 rollback must restore index ${restoredIndex}`)
    }

    // Exercise migration 010's conservative rollback guard and the database
    // uniqueness guarantees using only synthetic rows in this isolated DB.
    const fixtureMongoId = randomUUID().replaceAll('-', '').slice(0, 24)
    const migrationFixture = await pool.query<{ user_id: string }>(`
      INSERT INTO public.users (full_name, email, mongo_user_id)
      VALUES ('Migration fixture only', 'phase210.fixture@example.test', $1)
      RETURNING user_id
    `, [fixtureMongoId])
    const fixtureUserId = migrationFixture.rows[0]!.user_id
    try {
      const baseline = await pool.query<{ metric_id: string }>(`
        INSERT INTO public.body_metrics (user_id, weight_kg, recorded_at, entry_source)
        VALUES ($1, 70, now(), 'ONBOARDING_BASELINE') RETURNING metric_id
      `, [fixtureUserId])
      const estimate = await pool.query<{ goal_id: string }>(`
        INSERT INTO public.health_goals (
          user_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date,
          goal_source, calculation_method, calculation_version, calculation_inputs,
          calculation_results, macro_policy_version, protein_share_percent,
          carbohydrate_share_percent, fat_share_percent, creation_idempotency_key
        ) VALUES (
          $1, 'MAINTAIN', 2000, 100, 250, 66.67, 25, CURRENT_DATE,
          'ESTIMATED', 'MIFFLIN_ST_JEOR', 'phase210-v1',
          '{"ageYears":30,"heightCm":170,"weightKg":70}'::jsonb,
          '{"reeKcal":1600,"tdeeKcal":2000,"targetKcal":2000}'::jsonb,
          'macro-v1', 20, 50, 30, $2
        ) RETURNING goal_id
      `, [fixtureUserId, randomUUID()])
      const baselineId = baseline.rows[0]!.metric_id
      const goalId = estimate.rows[0]!.goal_id
      const goalIdempotencyKey = await pool.query<{ creation_idempotency_key: string }>(
        'SELECT creation_idempotency_key FROM public.health_goals WHERE goal_id = $1', [goalId],
      )
      const onboardingIdempotencyKey = goalIdempotencyKey.rows[0]!.creation_idempotency_key
      await assert.rejects(
        pool.query(`
          INSERT INTO public.health_goals (
            user_id, goal_type, start_date, goal_source, creation_idempotency_key,
            calculation_method, calculation_version, calculation_inputs, calculation_results,
            macro_policy_version, protein_share_percent, carbohydrate_share_percent, fat_share_percent
          ) VALUES ($1, 'MAINTAIN', CURRENT_DATE, 'ESTIMATED', $2, 'MIFFLIN_ST_JEOR', 'phase210-v1',
            '{}'::jsonb, '{}'::jsonb, 'macro-v1', 20, 50, 30)
        `, [fixtureUserId, onboardingIdempotencyKey]),
        (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505'),
        'Replaying the same goal operation key must not append a duplicate estimated goal.',
      )
      await assert.rejects(
        pool.query(`
          INSERT INTO public.body_metrics (user_id, weight_kg, recorded_at, entry_source)
          VALUES ($1, 69.9, now(), 'ONBOARDING_BASELINE')
        `, [fixtureUserId]),
        (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505'),
        'Only one initial onboarding baseline may exist per relational user.',
      )
      await pool.query(`
        INSERT INTO public.health_onboarding_completions
          (user_id, idempotency_key, payload_sha256, assessment_version, baseline_metric_id, estimated_goal_id)
        VALUES ($1, $2, $3, 'assessment-v1', $4, $5)
      `, [fixtureUserId, onboardingIdempotencyKey, 'a'.repeat(64), baselineId, goalId])

      assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '012_smart_meal_group_lifecycle', 'Migration 012 must roll back cleanly before Smart Meal lifecycle activity exists.')
      assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '011_smart_meal_logger', 'Migration 011 must roll back cleanly when no Smart Meal records exist.')
      assert.equal((await getMigrationStatus(pool, migrationsDirectory)).migrations.find((entry) => entry.name.startsWith('012_'))?.state, 'pending')
      // Migration 013 refuses to drop candidate tables while health_onboarding_completions holds a row;
      // verify that refusal first, then clear the temporary row to verify 011/012/013 reapply cleanly.
      await assert.rejects(
        applyPendingMigrations(pool, migrationsDirectory),
        /Migration 013 cannot retire candidate tables while rows exist/,
      )
      await assert.rejects(
        rollbackLastMigration(pool, migrationsDirectory),
        /Refusing to roll back migration 010/,
        'Rollback must refuse to discard an accepted onboarding snapshot or goal history.',
      )
      assert.equal((await getMigrationStatus(pool, migrationsDirectory)).migrations.find((entry) => entry.name.startsWith('010_'))?.state, 'applied')
      await pool.query('DELETE FROM public.health_onboarding_completions WHERE user_id = $1', [fixtureUserId])
      assert.deepEqual(await applyPendingMigrations(pool, migrationsDirectory), ['011_smart_meal_logger', '012_smart_meal_group_lifecycle', '013_retire_unused_tables'])
      assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '013_retire_unused_tables')
      await pool.query(`
        INSERT INTO public.health_onboarding_completions
          (user_id, idempotency_key, payload_sha256, assessment_version, baseline_metric_id, estimated_goal_id)
        VALUES ($1, $2, $3, 'assessment-v1', $4, $5)
      `, [fixtureUserId, onboardingIdempotencyKey, 'a'.repeat(64), baselineId, goalId])

      // Exercise migration 011's owner/idempotency links and NULL-vs-zero
      // nutrition behavior with synthetic records in this dedicated database.
      const smartFood = await pool.query<{ food_id: string }>(`
        INSERT INTO public.food_items (owner_user_id, name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, nutrition_data_status)
        VALUES ($1, 'Synthetic unknown food', 'TEST', 'g', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'UNKNOWN')
        RETURNING food_id
      `, [fixtureUserId])
      const smartKey = randomUUID()
      const smartGroup = await pool.query<{ meal_group_id: string; public_id: string }>(`
        INSERT INTO public.meal_groups (user_id, meal_type, log_type, logged_at, idempotency_key, request_fingerprint)
        VALUES ($1, 'LUNCH', 'REGULAR', now(), $2, $3)
        RETURNING meal_group_id, public_id
      `, [fixtureUserId, smartKey, '1'.repeat(64)])
      const smartMeal = await pool.query<{ meal_id: string }>(`
        INSERT INTO public.meal_logs (user_id, food_id, meal_type, log_type, quantity, logged_at, smart_group_id)
        VALUES ($1, $2, 'LUNCH', 'REGULAR', 1, now(), $3) RETURNING meal_id
      `, [fixtureUserId, smartFood.rows[0]!.food_id, smartGroup.rows[0]!.meal_group_id])
      await pool.query(`
        INSERT INTO public.meal_nutrition_snapshots (meal_id, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, nutrition_data_status)
        VALUES ($1, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'UNKNOWN')
      `, [smartMeal.rows[0]!.meal_id])
      await pool.query(`
        INSERT INTO public.meal_group_items (meal_id, meal_group_id, item_source, serving_quantity, serving_unit)
        VALUES ($1, $2, 'MANUAL', 150, 'g')
      `, [smartMeal.rows[0]!.meal_id, smartGroup.rows[0]!.meal_group_id])
      const unknownSnapshot = await pool.query<{ calories: string | null }>(
        'SELECT calories FROM public.meal_nutrition_snapshots WHERE meal_id = $1', [smartMeal.rows[0]!.meal_id],
      )
      assert.deepEqual(unknownSnapshot.rows, [{ calories: null }], 'Missing nutrition remains SQL NULL rather than zero.')
      await assert.rejects(
        pool.query(`
          INSERT INTO public.meal_groups (user_id, meal_type, log_type, logged_at, idempotency_key, request_fingerprint)
          VALUES ($1, 'LUNCH', 'REGULAR', now(), $2, $3)
        `, [fixtureUserId, smartKey, '2'.repeat(64)]),
        (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505'),
        'A user cannot create two Smart Meal groups with one idempotency key.',
      )
      const estimateId = randomUUID()
      await pool.query(`
        UPDATE public.meal_nutrition_snapshots SET
          calories = 240, protein_g = 8, carbs_g = 30, fat_g = 9,
          nutrition_data_status = 'LLM_ESTIMATED', nutrition_estimate_id = $2,
          nutrition_estimate_provider = 'OPENROUTER', nutrition_estimate_model = 'test/model',
          nutrition_estimate_assumptions = '["synthetic test only"]'::jsonb,
          nutrition_estimate_uncertainty_note = 'synthetic test only', nutrition_estimated_at = now()
        WHERE meal_id = $1
      `, [smartMeal.rows[0]!.meal_id, estimateId])
      const estimatedSnapshot = await pool.query<{ nutrition_data_status: string; nutrition_estimate_id: string }>(
        'SELECT nutrition_data_status, nutrition_estimate_id FROM public.meal_nutrition_snapshots WHERE meal_id = $1',
        [smartMeal.rows[0]!.meal_id],
      )
      assert.deepEqual(estimatedSnapshot.rows, [{ nutrition_data_status: 'LLM_ESTIMATED', nutrition_estimate_id: estimateId }])
      const otherGroup = await pool.query<{ meal_group_id: string }>(`
        INSERT INTO public.meal_groups (user_id, meal_type, log_type, logged_at, idempotency_key, request_fingerprint)
        VALUES ($1, 'DINNER', 'REGULAR', now(), $2, $3) RETURNING meal_group_id
      `, [fixtureUserId, randomUUID(), '3'.repeat(64)])
      const otherMeal = await pool.query<{ meal_id: string }>(`
        INSERT INTO public.meal_logs (user_id, food_id, meal_type, log_type, quantity, logged_at, smart_group_id)
        VALUES ($1, $2, 'LUNCH', 'REGULAR', 1, now(), $3) RETURNING meal_id
      `, [fixtureUserId, smartFood.rows[0]!.food_id, smartGroup.rows[0]!.meal_group_id])
      await assert.rejects(
        pool.query(`
          INSERT INTO public.meal_group_items (meal_id, meal_group_id, item_source, serving_quantity, serving_unit)
          VALUES ($1, $2, 'MANUAL', 1, 'g')
        `, [otherMeal.rows[0]!.meal_id, otherGroup.rows[0]!.meal_group_id]),
        (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23503'),
        'A food item cannot be attached to another meal group.',
      )
      await pool.query('DELETE FROM public.meal_groups WHERE meal_group_id = $1 AND user_id = $2', [smartGroup.rows[0]!.meal_group_id, fixtureUserId])
      assert.equal((await pool.query('SELECT 1 FROM public.meal_logs WHERE smart_group_id = $1', [smartGroup.rows[0]!.meal_group_id])).rowCount, 0, 'Removing a synthetic group cascades only its linked test rows.')
      await pool.query('DELETE FROM public.meal_groups WHERE meal_group_id = $1 AND user_id = $2', [otherGroup.rows[0]!.meal_group_id, fixtureUserId])
      await pool.query('DELETE FROM public.food_items WHERE food_id = $1', [smartFood.rows[0]!.food_id])

      const duePeriodDate = (await pool.query<{ due_date: string }>('SELECT (CURRENT_DATE + 7)::text AS due_date')).rows[0]!.due_date
      const concurrentMetricAttempts = await Promise.allSettled([
        pool.query<{ metric_id: string }>(`
          INSERT INTO public.body_metrics (user_id, weight_kg, recorded_at, entry_source, checkin_due_date)
          VALUES ($1, 69.8, now(), 'WEEKLY_CHECKIN', $2::date) RETURNING metric_id
        `, [fixtureUserId, duePeriodDate]),
        pool.query<{ metric_id: string }>(`
          INSERT INTO public.body_metrics (user_id, weight_kg, recorded_at, entry_source, checkin_due_date)
          VALUES ($1, 69.7, now(), 'WEEKLY_CHECKIN', $2::date) RETURNING metric_id
        `, [fixtureUserId, duePeriodDate]),
      ])
      const insertedMetrics = concurrentMetricAttempts.filter((result) => result.status === 'fulfilled')
      const rejectedMetricAttempts = concurrentMetricAttempts.filter((result) => result.status === 'rejected')
      assert.equal(insertedMetrics.length, 1, 'Concurrent measurement inserts must create exactly one row per due period.')
      assert.equal(rejectedMetricAttempts.length, 1)
      assert.ok(rejectedMetricAttempts[0]?.status === 'rejected'
        && typeof rejectedMetricAttempts[0].reason === 'object'
        && 'code' in rejectedMetricAttempts[0].reason
        && rejectedMetricAttempts[0].reason.code === '23505')
      const weeklyMetricId = insertedMetrics[0]?.status === 'fulfilled'
        ? insertedMetrics[0].value.rows[0]!.metric_id
        : undefined
      assert.ok(weeklyMetricId)
      const checkinKey = randomUUID()
      const concurrentRequestAttempts = await Promise.allSettled([
        pool.query(`
          INSERT INTO public.weight_checkin_requests
            (user_id, idempotency_key, payload_sha256, action, timezone_name, request_local_date, due_period_date, body_metric_id)
          VALUES ($1, $2, $3, 'CHECK_IN', 'Asia/Kolkata', CURRENT_DATE, $4::date, $5)
        `, [fixtureUserId, checkinKey, 'b'.repeat(64), duePeriodDate, weeklyMetricId]),
        pool.query(`
          INSERT INTO public.weight_checkin_requests
            (user_id, idempotency_key, payload_sha256, action, timezone_name, request_local_date, due_period_date, body_metric_id)
          VALUES ($1, $2, $3, 'CHECK_IN', 'Asia/Kolkata', CURRENT_DATE, $4::date, $5)
        `, [fixtureUserId, randomUUID(), 'c'.repeat(64), duePeriodDate, weeklyMetricId]),
      ])
      const insertedRequests = concurrentRequestAttempts.filter((result) => result.status === 'fulfilled')
      const rejectedRequests = concurrentRequestAttempts.filter((result) => result.status === 'rejected')
      assert.equal(insertedRequests.length, 1, 'Concurrent request inserts must accept only one request for a due period.')
      assert.equal(rejectedRequests.length, 1)
      assert.ok(rejectedRequests[0]?.status === 'rejected'
        && typeof rejectedRequests[0].reason === 'object'
        && 'code' in rejectedRequests[0].reason
        && rejectedRequests[0].reason.code === '23505')
      await assert.rejects(
        pool.query(`
          INSERT INTO public.health_onboarding_completions
            (user_id, idempotency_key, payload_sha256, assessment_version, baseline_metric_id, estimated_goal_id)
          VALUES ($1, $2, $3, 'assessment-v1', $4, $5)
        `, [fixtureUserId, randomUUID(), 'f'.repeat(64), baselineId, goalId]),
        (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505'),
        'A second onboarding request with a new key must not create another completion for this user.',
      )
      const skipValues = [fixtureUserId, randomUUID(), 'd'.repeat(64)]
      await pool.query(`
        INSERT INTO public.weight_checkin_requests
          (user_id, idempotency_key, payload_sha256, action, timezone_name, request_local_date)
        VALUES ($1, $2, $3, 'SKIP', 'Asia/Kolkata', CURRENT_DATE)
      `, skipValues)
      await assert.rejects(
        pool.query(`
          INSERT INTO public.weight_checkin_requests
            (user_id, idempotency_key, payload_sha256, action, timezone_name, request_local_date)
          VALUES ($1, $2, $3, 'SKIP', 'Asia/Kolkata', CURRENT_DATE)
        `, [fixtureUserId, randomUUID(), 'e'.repeat(64)]),
        (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505'),
        'A user may skip only once per account-local calendar day.',
      )
    } finally {
      await pool.query('DELETE FROM public.weight_checkin_requests WHERE user_id = $1', [fixtureUserId])
      await pool.query('DELETE FROM public.health_onboarding_completions WHERE user_id = $1', [fixtureUserId])
      await pool.query('DELETE FROM public.body_metrics WHERE user_id = $1', [fixtureUserId])
      await pool.query('DELETE FROM public.health_goals WHERE user_id = $1', [fixtureUserId])
      await pool.query('DELETE FROM public.users WHERE user_id = $1', [fixtureUserId])
    }
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '012_smart_meal_group_lifecycle')
    const unknownFoodForRollback = await pool.query<{ food_id: string }>(`
      INSERT INTO public.food_items (name, category, serving_label, nutrition_data_status)
      VALUES ('Unknown rollback guard fixture', 'TEST', 'one serving', 'UNKNOWN')
      RETURNING food_id
    `)
    await assert.rejects(
      rollbackLastMigration(pool, migrationsDirectory),
      /Migration 011 cannot restore NOT NULL nutrition columns while unknown nutrition values exist/,
    )
    await pool.query('DELETE FROM public.food_items WHERE food_id = $1', [unknownFoodForRollback.rows[0]!.food_id])
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '011_smart_meal_logger')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '010_health_onboarding_and_weight_checkins')
    assert.equal((await getMigrationStatus(pool, migrationsDirectory)).migrations.find((entry) => entry.name.startsWith('010_'))?.state, 'pending')
    assert.deepEqual(await applyPendingMigrations(pool, migrationsDirectory), ['010_health_onboarding_and_weight_checkins', '011_smart_meal_logger', '012_smart_meal_group_lifecycle', '013_retire_unused_tables'])

    const tableRows = await pool.query<{ table_name: string }>(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `)
    const expectedTables = [
      'body_metrics', 'exercise_logs', 'food_items', 'health_goals', 'hunger_patterns',
      'meal_group_items', 'meal_group_mutation_requests', 'meal_group_sync_outbox', 'meal_groups', 'meal_logs', 'meal_nutrition_analysis_requests', 'meal_nutrition_snapshots', 'meal_plan_entries', 'meal_sync_outbox', 'meal_write_requests',
      'nutrient_alerts', 'users',
      'water_intake_logs', 'wellora_schema_migrations',
    ]
    assert.equal(expectedTables.length, 19)
    assert.deepEqual(tableRows.rows.map((row) => row.table_name), expectedTables)

    const indexes = await pool.query<{ indexname: string }>(`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `)
    for (const expected of [
      'health_goals_user_start_idx',
      'meal_logs_user_logged_at_idx',
      'meal_logs_log_type_idx',
      'meal_logs_user_food_idx',
      'exercise_logs_user_logged_at_idx',
      'body_metrics_user_recorded_at_idx',
      'nutrient_alerts_user_created_at_idx',
      'nutrient_alerts_lookup_idx',
      'hunger_patterns_user_week_idx',
      'food_items_owner_name_idx',
      'meal_logs_public_id_key', 'meal_logs_hybrid_sync_lookup_idx', 'food_items_public_id_key',
      'meal_write_requests_expiry_idx', 'meal_sync_outbox_claim_idx', 'meal_sync_outbox_event_lookup_idx',
      'nutrient_alerts_one_active_calculation_idx',
      'water_intake_logs_user_logged_at_idx', 'water_intake_logs_public_id_key', 'meal_plan_entries_user_planned_for_idx',
      'health_goals_user_active_start_idx', 'body_metrics_one_onboarding_baseline_idx',
      'health_goals_user_creation_idempotency_key_idx',
      'body_metrics_one_checkin_per_due_period_idx', 'body_metrics_user_saved_at_idx',
      'meal_groups_user_logged_at_idx', 'meal_nutrition_analysis_user_status_idx',
      'meal_groups_user_active_logged_at_idx', 'meal_group_mutation_group_idx',
      'meal_group_sync_outbox_claim_idx', 'meal_group_sync_outbox_group_idx',
      'meal_nutrition_analysis_expiry_idx', 'meal_logs_user_smart_group_idx',
      'meal_group_items_group_idx', 'meal_group_items_analysis_id_key',
      'food_items_shared_name_serving_key', 'food_items_owner_name_serving_key',
    ]) {
      assert.ok(indexes.rows.some((row) => row.indexname === expected), `Missing index ${expected}`)
    }

    const primaryKeys = await pool.query<{ table_name: string }>(`
      SELECT n.nspname || '.' || c.relname AS table_name
      FROM pg_constraint AS con
      JOIN pg_class AS c ON c.oid = con.conrelid
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE con.contype = 'p' AND n.nspname = 'public'
    `)
    for (const expected of [
      'users', 'health_goals', 'food_items', 'meal_logs', 'exercise_logs',
      'body_metrics', 'nutrient_alerts', 'hunger_patterns', 'meal_nutrition_snapshots',
      'meal_write_requests', 'meal_sync_outbox',
      'water_intake_logs', 'meal_plan_entries',
      'meal_groups', 'meal_nutrition_analysis_requests', 'meal_group_items',
      'meal_group_mutation_requests', 'meal_group_sync_outbox',
    ]) {
      assert.ok(primaryKeys.rows.some((row) => row.table_name === `public.${expected}`), `Missing primary key on ${expected}`)
    }

    const foreignKeys = await pool.query<{ constraint_name: string }>(`
      SELECT conname AS constraint_name
      FROM pg_constraint
      WHERE contype = 'f' AND connamespace = 'public'::regnamespace
    `)
    for (const expected of [
      'health_goals_user_id_fkey',
      'meal_logs_user_id_fkey',
      'meal_logs_food_id_fkey',
      'exercise_logs_user_id_fkey',
      'body_metrics_user_id_fkey',
      'nutrient_alerts_user_id_fkey',
      'hunger_patterns_user_id_fkey',
      'meal_write_requests_user_id_fkey', 'meal_sync_outbox_user_id_fkey',
      'meal_nutrition_snapshots_meal_id_fkey',
      'food_items_owner_user_id_fkey',
      'water_intake_logs_user_id_fkey', 'meal_plan_entries_user_id_fkey',
      'meal_groups_user_id_fkey', 'meal_nutrition_analysis_requests_user_id_fkey',
      'meal_group_mutation_requests_user_id_fkey', 'meal_group_mutation_requests_meal_group_id_user_id_fkey',
      'meal_group_sync_outbox_user_id_fkey', 'meal_group_sync_outbox_meal_group_id_user_id_fkey',
      'meal_logs_smart_group_owner_fk', 'meal_group_items_meal_id_meal_group_id_fkey',
    ]) {
      assert.ok(foreignKeys.rows.some((row) => row.constraint_name === expected), `Missing foreign key ${expected}`)
    }

    const uniqueConstraints = await pool.query<{ constraint_name: string }>(`
      SELECT conname AS constraint_name
      FROM pg_constraint
      WHERE contype = 'u' AND connamespace = 'public'::regnamespace
    `)
    for (const expected of [
      'users_email_key', 'users_mongo_user_id_key', 'meal_groups_user_id_idempotency_key_key',
      'meal_groups_meal_group_id_user_id_key', 'meal_nutrition_analysis_requests_user_id_idempotency_key_key',
      'water_intake_logs_public_id_key', 'meal_plan_entries_public_id_key',
    ]) {
      assert.ok(uniqueConstraints.rows.some((row) => row.constraint_name === expected), `Missing unique constraint ${expected}`)
    }

    const checkConstraints = await pool.query<{ table_name: string; check_count: number }>(`
      SELECT n.nspname || '.' || c.relname AS table_name, COUNT(*)::int AS check_count
      FROM pg_constraint AS con
      JOIN pg_class AS c ON c.oid = con.conrelid
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE con.contype = 'c' AND n.nspname = 'public'
      GROUP BY n.nspname, c.relname
    `)
    for (const expected of [
      'users', 'health_goals', 'food_items', 'meal_logs', 'meal_write_requests', 'meal_sync_outbox', 'exercise_logs',
      'body_metrics', 'nutrient_alerts', 'hunger_patterns',
      'meal_nutrition_snapshots', 'meal_groups', 'meal_nutrition_analysis_requests', 'meal_group_items',
      'water_intake_logs', 'meal_plan_entries',
    ]) {
      assert.ok(checkConstraints.rows.some((row) => row.table_name === `public.${expected}` && row.check_count > 0), `Missing checks on ${expected}`)
    }

    const views = await pool.query<{ table_name: string }>(`
      SELECT table_name FROM information_schema.views WHERE table_schema = 'public' ORDER BY table_name
    `)
    assert.deepEqual(views.rows.map((row) => row.table_name), [
      'vw_daily_nutrients', 'vw_rolling_5day', 'vw_unplanned_vs_baseline', 'vw_weekly_baseline',
    ])
    const triggers = await pool.query<{ tgname: string }>(`
      SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.meal_logs'::regclass AND NOT tgisinternal
    `)
    assert.ok(triggers.rows.some((row) => row.tgname === 'meal_logs_recalculate_nutrient_alerts'))
    assert.ok(!triggers.rows.some((row) => row.tgname === 'meal_logs_create_nutrient_alerts'), 'The new trigger replaces the old insert-only trigger.')
    const goalTriggers = await pool.query<{ tgname: string }>(`
      SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.health_goals'::regclass AND NOT tgisinternal
    `)
    assert.ok(goalTriggers.rows.some((row) => row.tgname === 'health_goals_recalculate_nutrient_alerts'))
    const identityColumns = await pool.query<{ column_name: string; is_nullable: string }>(`
      SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users' AND column_name IN ('mongo_user_id', 'password_hash')
    `)
    assert.deepEqual(identityColumns.rows.sort((a, b) => a.column_name.localeCompare(b.column_name)), [
      { column_name: 'mongo_user_id', is_nullable: 'YES' },
      { column_name: 'password_hash', is_nullable: 'YES' },
    ])
    const goalColumns = await pool.query<{ column_name: string; is_nullable: string }>(`
      SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'health_goals'
        AND column_name IN ('daily_calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g')
      ORDER BY column_name
    `)
    assert.equal(goalColumns.rows.length, 5)
    assert.ok(goalColumns.rows.every((row) => row.is_nullable === 'YES'))
    const extensionColumns = await pool.query<{ table_name: string; column_name: string; is_nullable: string }>(`
      SELECT table_name, column_name, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND (
        (table_name = 'body_metrics' AND column_name = 'height_cm')
        OR (table_name = 'food_items' AND column_name IN ('nutrition_data_status', 'vitamin_c_mg', 'calcium_mg'))
        OR (table_name = 'meal_nutrition_snapshots' AND column_name IN ('nutrition_data_status', 'vitamin_c_mg', 'calcium_mg'))
      ) ORDER BY table_name, column_name
    `)
    assert.deepEqual(extensionColumns.rows, [
      { table_name: 'body_metrics', column_name: 'height_cm', is_nullable: 'YES' },
      { table_name: 'food_items', column_name: 'calcium_mg', is_nullable: 'YES' },
      { table_name: 'food_items', column_name: 'nutrition_data_status', is_nullable: 'NO' },
      { table_name: 'food_items', column_name: 'vitamin_c_mg', is_nullable: 'YES' },
      { table_name: 'meal_nutrition_snapshots', column_name: 'calcium_mg', is_nullable: 'YES' },
      { table_name: 'meal_nutrition_snapshots', column_name: 'nutrition_data_status', is_nullable: 'NO' },
      { table_name: 'meal_nutrition_snapshots', column_name: 'vitamin_c_mg', is_nullable: 'YES' },
    ])
    const alertDateColumn = await pool.query<{ is_nullable: string }>(`
      SELECT is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'nutrient_alerts' AND column_name = 'calculated_for'
    `)
    assert.deepEqual(alertDateColumn.rows, [{ is_nullable: 'YES' }], 'Legacy alerts retain an unknown calculation date.')
    const healthPhaseColumns = await pool.query<{ table_name: string; column_name: string; is_nullable: string }>(`
      SELECT table_name, column_name, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND (
        (table_name = 'health_goals' AND column_name IN (
          'goal_source', 'calculation_method', 'calculation_version', 'calculation_inputs',
          'calculation_results', 'macro_policy_version', 'creation_idempotency_key', 'protein_share_percent',
          'carbohydrate_share_percent', 'fat_share_percent', 'retired_at'
        ))
        OR (table_name = 'body_metrics' AND column_name IN ('entry_source', 'created_at', 'checkin_due_date'))
      ) ORDER BY table_name, column_name
    `)
    assert.deepEqual(healthPhaseColumns.rows, [
      { table_name: 'body_metrics', column_name: 'checkin_due_date', is_nullable: 'YES' },
      { table_name: 'body_metrics', column_name: 'created_at', is_nullable: 'YES' },
      { table_name: 'body_metrics', column_name: 'entry_source', is_nullable: 'NO' },
      { table_name: 'health_goals', column_name: 'calculation_inputs', is_nullable: 'YES' },
      { table_name: 'health_goals', column_name: 'calculation_method', is_nullable: 'YES' },
      { table_name: 'health_goals', column_name: 'calculation_results', is_nullable: 'YES' },
      { table_name: 'health_goals', column_name: 'calculation_version', is_nullable: 'YES' },
      { table_name: 'health_goals', column_name: 'carbohydrate_share_percent', is_nullable: 'YES' },
      { table_name: 'health_goals', column_name: 'creation_idempotency_key', is_nullable: 'YES' },
      { table_name: 'health_goals', column_name: 'fat_share_percent', is_nullable: 'YES' },
      { table_name: 'health_goals', column_name: 'goal_source', is_nullable: 'NO' },
      { table_name: 'health_goals', column_name: 'macro_policy_version', is_nullable: 'YES' },
      { table_name: 'health_goals', column_name: 'protein_share_percent', is_nullable: 'YES' },
      { table_name: 'health_goals', column_name: 'retired_at', is_nullable: 'YES' },
    ])

    await context.test('authenticated PostgreSQL APIs map Mongo identities and isolate relational meal records', async (apiTest) => {
      const pgConfig = {
        host: testValues.POSTGRES_TEST_HOST!,
        port: Number(testValues.POSTGRES_TEST_PORT),
        database,
        user: testValues.POSTGRES_TEST_USER!,
        password: testValues.POSTGRES_TEST_PASSWORD!,
        ssl: false,
        poolMax: 3,
        connectionTimeoutMillis: 2_000,
        idleTimeoutMillis: 1_000,
      }
      const mongoConfig = { ...isolatedTestConfig('postgres52'), postgres: pgConfig, nutritionAnalysisRateLimitMax: 30, adminSetupSecret }
      const app = createApp(mongoConfig)
      const origin = mongoConfig.frontendOrigin
      const hybridPreflight = await request(app).options('/api/meals/unplanned')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type,x-csrf-token,idempotency-key')
      assert.equal(hybridPreflight.status, 204)
      assert.match(hybridPreflight.headers['access-control-allow-headers'] as string, /idempotency-key/i)
      const mappedMongoIds: string[] = []
      const fixtureRelationalUserIds: string[] = []
      const testFoodIds: string[] = []
      apiTest.after(async () => {
        try {
          if (mappedMongoIds.length) {
            await pool.query('DELETE FROM public.meal_group_sync_outbox WHERE user_id IN (SELECT user_id FROM public.users WHERE mongo_user_id = ANY($1::text[]))', [mappedMongoIds])
            await pool.query('DELETE FROM public.meal_group_mutation_requests WHERE user_id IN (SELECT user_id FROM public.users WHERE mongo_user_id = ANY($1::text[]))', [mappedMongoIds])
            await pool.query('DELETE FROM public.meal_groups WHERE user_id IN (SELECT user_id FROM public.users WHERE mongo_user_id = ANY($1::text[]))', [mappedMongoIds])
            await pool.query('DELETE FROM public.meal_nutrition_analysis_requests WHERE user_id IN (SELECT user_id FROM public.users WHERE mongo_user_id = ANY($1::text[]))', [mappedMongoIds])
            await pool.query('DELETE FROM public.meal_sync_outbox WHERE user_id IN (SELECT user_id FROM public.users WHERE mongo_user_id = ANY($1::text[]))', [mappedMongoIds])
            await pool.query('DELETE FROM public.meal_write_requests WHERE user_id IN (SELECT user_id FROM public.users WHERE mongo_user_id = ANY($1::text[]))', [mappedMongoIds])
          }
          if (mappedMongoIds.length || fixtureRelationalUserIds.length) {
            await pool.query(
              'DELETE FROM public.users WHERE mongo_user_id = ANY($1::text[]) OR user_id = ANY($2::bigint[])',
              [mappedMongoIds, fixtureRelationalUserIds],
            )
          }
          if (testFoodIds.length) await pool.query('DELETE FROM public.food_items WHERE food_id = ANY($1::bigint[])', [testFoodIds])
          if (mongoose.connection.readyState === 1) {
            await dropIsolatedMongoDatabase(mongoose.connection, mongoConfig.mongoDatabase)
          }
        } finally {
          await disconnectFromMongo()
          await closePostgresPool()
        }
      })
      await connectToMongo(mongoConfig)
      await connectToPostgres(pgConfig)

      const previousMongoId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
      const existingRelational = await pool.query<{ user_id: string }>(
        `INSERT INTO public.users (full_name, email, password_hash, mongo_user_id)
         VALUES ('Preserved PostgreSQL profile', 'pg52.first-admin@example.test', NULL, $1)
         RETURNING user_id`,
        [previousMongoId],
      )
      const previousRelationalUserId = existingRelational.rows[0]!.user_id
      fixtureRelationalUserIds.push(previousRelationalUserId)
      await pool.query(
        `INSERT INTO public.health_goals
         (user_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date)
         VALUES ($1, 'MAINTAIN', 2000, 80, 250, 70, 25, '2026-01-01')`,
        [previousRelationalUserId],
      )

      const firstAdminClient = request.agent(app)
      const firstAdminSetup = await apiSetupFirstAdmin(firstAdminClient, origin, 'pg52.first-admin@example.test')
      assert.equal(firstAdminSetup.status, 201)
      const firstAdmin = await User.findOne({ email: 'pg52.first-admin@example.test' })
      assert.ok(firstAdmin)
      mappedMongoIds.push(firstAdmin._id.toString())
      const restoredRelational = await pool.query<{
        user_id: string
        full_name: string
        mongo_user_id: string | null
        password_hash: string | null
      }>(
        'SELECT user_id, full_name, mongo_user_id, password_hash FROM public.users WHERE email = $1',
        ['pg52.first-admin@example.test'],
      )
      assert.deepEqual(restoredRelational.rows[0], {
        user_id: previousRelationalUserId,
        full_name: 'Preserved PostgreSQL profile',
        mongo_user_id: firstAdmin._id.toString(),
        password_hash: null,
      })
      const retainedHistory = await pool.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM public.health_goals WHERE user_id = $1',
        [previousRelationalUserId],
      )
      assert.equal(retainedHistory.rows[0]?.count, '1', 'Relinking must retain PostgreSQL history attached to the existing user row.')
      const firstAdminLogin = await apiWrite(firstAdminClient, origin, 'post', '/api/auth/admin-login', {
        email: 'pg52.first-admin@example.test', password: testPassword,
      })
      assert.equal(firstAdminLogin.status, 200)
      assert.equal(firstAdminLogin.body.user.role, 'admin')
      const duplicateSetup = await apiSetupFirstAdmin(request.agent(app), origin, 'another.admin@example.test')
      assert.equal(duplicateSetup.status, 409)

      const unauthenticated = await request(app).get('/api/postgres/meals').set('Origin', origin)
      assert.equal(unauthenticated.status, 401)
      assert.equal((await request(app).get('/api/postgres/water-intake').set('Origin', origin)).status, 401)
      assert.equal((await request(app).get('/api/postgres/meal-plans').set('Origin', origin)).status, 401)
      const unauthenticatedHybridList = await request(app).get('/api/meals/unplanned?startDate=2026-11-25T00%3A00%3A00Z&endDate=2026-11-26T00%3A00%3A00Z').set('Origin', origin)
      assert.equal(unauthenticatedHybridList.status, 401)

      const userAClient = request.agent(app)
      const userBClient = request.agent(app)
      const userA = await apiRegister(userAClient, origin, 'pg52.user.a@example.test', 'PostgreSQL User A')
      mappedMongoIds.push(userA.id)
      const userB = await apiRegister(userBClient, origin, 'pg52.user.b@example.test', 'PostgreSQL User B')
      mappedMongoIds.push(userB.id)

      const immediateMappings = await pool.query<{ mapping_count: string; password_count: string }>(`
        SELECT count(*)::text AS mapping_count,
          count(*) FILTER (WHERE password_hash IS NOT NULL)::text AS password_count
        FROM public.users WHERE mongo_user_id = ANY($1::text[])
      `, [[userA.id, userB.id]])
      assert.deepEqual(immediateMappings.rows[0], { mapping_count: '2', password_count: '0' }, 'Successful Mongo registrations must immediately create one password-free relational mapping each.')
      const duplicateRegistration = await apiWrite(userAClient, origin, 'post', '/api/auth/register', {
        fullName: 'Duplicate Attempt', email: 'PG52.USER.A@example.test', password: testPassword, confirmPassword: testPassword,
      })
      assert.equal(duplicateRegistration.status, 409, 'MongoDB remains authoritative for duplicate-email detection.')
      const afterDuplicateCount = await pool.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM public.users WHERE mongo_user_id = $1', [userA.id],
      )
      assert.equal(afterDuplicateCount.rows[0]?.count, '1')

      const preservedEmail = `relational-preserved-${randomUUID()}@example.test`
      await pool.query('UPDATE public.users SET full_name = $2, email = $3 WHERE mongo_user_id = $1', [
        userA.id, 'Relational Record Maintained', preservedEmail,
      ])
      const restoredSession = await userAClient.get('/api/auth/me').set('Origin', origin)
      assert.equal(restoredSession.status, 200)
      const preservedMapping = await pool.query<{ full_name: string; email: string; password_hash: string | null }>(
        'SELECT full_name, email, password_hash FROM public.users WHERE mongo_user_id = $1', [userA.id],
      )
      assert.deepEqual(preservedMapping.rows[0], {
        full_name: 'Relational Record Maintained', email: preservedEmail, password_hash: null,
      }, 'Reconciliation must not overwrite a pre-existing relational user record.')

      const userCClient = request.agent(app)
      const sharedPool = getPostgresPool()
      const originalConnect = sharedPool.connect
      sharedPool.connect = (() => Promise.reject(new Error('Synthetic isolated test connection failure'))) as typeof sharedPool.connect
      const retryEmail = 'pg52.retry.user@example.test'
      let userC: { id: string; email: string }
      try {
        userC = await apiRegister(userCClient, origin, retryEmail, 'Retry Mapping User')
      } finally {
        sharedPool.connect = originalConnect
        const possiblyCreated = await User.findOne({ email: retryEmail }).select('_id')
        if (possiblyCreated && !mappedMongoIds.includes(possiblyCreated._id.toString())) mappedMongoIds.push(possiblyCreated._id.toString())
      }
      assert.ok(userC!, 'A PostgreSQL provisioning failure must not make MongoDB registration fail.')
      assert.ok(await User.findById(userC!.id).select('_id'), 'PostgreSQL failure must not roll back the Mongo authentication account.')
      const deferredMapping = await pool.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM public.users WHERE mongo_user_id = $1', [userC!.id],
      )
      assert.equal(deferredMapping.rows[0]?.count, '0')
      const retryOnSessionRestore = await userCClient.get('/api/auth/me').set('Origin', origin)
      assert.equal(retryOnSessionRestore.status, 200)
      const restoredMapping = await pool.query<{ count: string; password_hash: string | null }>(
        'SELECT count(*)::text AS count, max(password_hash) AS password_hash FROM public.users WHERE mongo_user_id = $1', [userC!.id],
      )
      assert.deepEqual(restoredMapping.rows[0], { count: '1', password_hash: null })

      const missingCsrf = await userAClient.post('/api/postgres/food-items').set('Origin', origin).send({})
      assert.equal(missingCsrf.status, 403)
      const goalSave = await apiWrite(userAClient, origin, 'put', '/api/settings', {
        goals: { calories: 2100, proteinG: 90, carbsG: 240, fatG: 70, objectives: ['Plan balanced meals'] },
      })
      assert.equal(goalSave.status, 200)
      assert.equal(goalSave.body.settings.dataSources.nutritionGoals, 'POSTGRESQL')
      assert.equal(goalSave.body.settings.goals.calories, 2100)
      assert.deepEqual(goalSave.body.settings.goals.objectives, ['Plan balanced meals'])
      assert.equal('passwordHash' in goalSave.body.settings.profile, false)
      const goalRead = await userAClient.get('/api/settings').set('Origin', origin)
      assert.equal(goalRead.status, 200)
      assert.equal(goalRead.body.settings.goals.proteinG, 90)
      const currentGoalRead = await userAClient.get('/api/postgres/health-goals/current').set('Origin', origin)
      assert.equal(currentGoalRead.status, 200)
      assert.equal(currentGoalRead.body.source, 'POSTGRESQL')
      assert.equal(currentGoalRead.body.goal.dailyCalories, 2100)
      assert.equal('goalId' in currentGoalRead.body.goal, false)
      const mongoSettings = await UserSettings.findOne({ userId: new mongoose.Types.ObjectId(userA.id) }).lean()
      assert.equal(mongoSettings?.goals?.calories, undefined, 'PostgreSQL owns configured nutrient targets when enabled.')
      assert.deepEqual(mongoSettings?.goals?.objectives, ['Plan balanced meals'])

      const foodPayload = {
        name: 'Phase 5.2 test food', category: 'TEST', servingLabel: 'one verified serving', servingG: 100,
        calories: 123, proteinG: 6, carbsG: 20, fatG: 2, fiberG: 4, sugarG: 3, sodiumMg: 30,
        micronutrients: { vitaminC_mg: 4, calcium_mg: null },
      }
      const createdFood = await apiWrite(userAClient, origin, 'post', '/api/postgres/food-items', foodPayload)
      assert.equal(createdFood.status, 201)
      assert.equal(createdFood.body.foodItem.nutritionSource.status, 'USER_ENTERED')
      assert.equal(createdFood.body.foodItem.micronutrients.vitaminC_mg, 4)
      assert.equal(createdFood.body.foodItem.micronutrients.calcium_mg, null)
      const foodId = createdFood.body.foodItem.foodId as string
      testFoodIds.push(foodId)
      const foodSearch = await userAClient.get('/api/postgres/food-items?search=Phase%205.2%20test').set('Origin', origin)
      assert.equal(foodSearch.status, 200)
      assert.equal(foodSearch.body.foodItems[0].name, foodPayload.name)
      const hiddenFoodSearch = await userBClient.get('/api/postgres/food-items?search=Phase%205.2%20test').set('Origin', origin)
      assert.equal(hiddenFoodSearch.status, 200)
      assert.equal(hiddenFoodSearch.body.pagination.total, 0)
      assert.equal((await userBClient.get(`/api/postgres/food-items/${foodId}`).set('Origin', origin)).status, 404)
      const foreignFoodUpdate = await apiWrite(userBClient, origin, 'put', `/api/postgres/food-items/${foodId}`, { calories: 999 })
      assert.equal(foreignFoodUpdate.status, 404)
      const updatedFood = await apiWrite(userAClient, origin, 'put', `/api/postgres/food-items/${foodId}`, { calories: 124 })
      assert.equal(updatedFood.status, 200)
      assert.equal(updatedFood.body.foodItem.calories, 124)

      await UnplannedMeal.syncIndexes()
      // Add a separate, clearly synthetic verified-source row only in this isolated database.
      // Keeping the USER_ENTERED row untouched also exercises immutable nutrition snapshots.
      const verifiedFixture = await pool.query<{ food_id: string; public_id: string }>(`
        INSERT INTO public.food_items
          (owner_user_id, name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g,
           fiber_g, sugar_g, sodium_mg, nutrition_data_status, nutrition_source_name,
           nutrition_source_url, nutrition_source_license, nutrition_source_checked_at)
        SELECT owner_user_id, name || ' (isolated verified fixture)', category, serving_label, serving_g,
               calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg,
               'VERIFIED_SOURCE', 'Synthetic test fixture', 'https://example.invalid/wellora-test-fixture',
               'Test fixture only', now()
        FROM public.food_items WHERE food_id = $1
        RETURNING food_id::text, public_id::text
      `, [foodId])
      assert.equal(verifiedFixture.rowCount, 1)
      testFoodIds.push(verifiedFixture.rows[0]!.food_id)
      const hybridFoodRowId = verifiedFixture.rows[0]!.food_id
      const hybridFoodId = `food_${verifiedFixture.rows[0]!.public_id}`

      const rejectedCatalogEstimate = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', randomUUID(), {
        foodName: `${foodPayload.name} (isolated verified fixture)`,
        foodPublicId: hybridFoodId,
        serving: { quantity: 1, unit: foodPayload.servingLabel },
      })
      assert.equal(rejectedCatalogEstimate.status, 400, 'Nutrition estimation must not accept or depend on catalog foodPublicId.')
      const missingProviderEstimate = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', randomUUID(), {
        foodName: foodPayload.name,
        serving: { quantity: 1, unit: foodPayload.servingLabel },
      })
      assert.equal(missingProviderEstimate.status, 503)
      assert.equal(missingProviderEstimate.body.error.code, 'NUTRITION_ESTIMATION_NOT_CONFIGURED')

      mongoConfig.openRouterApiKey = 'synthetic-test-key-never-sent-to-a-provider'
      mongoConfig.openRouterModel = 'synthetic-test/model'
      const estimatedFoodInput = {
        foodName: 'Synthetic manual porridge',
        serving: { quantity: 150, unit: 'g' },
        preparationMethod: 'Boiled',
        ingredients: ['oats', 'water'],
      }
      const syntheticNutrition = {
        calories: 240, protein_g: 9, carbs_g: 30, fat_g: 8,
        saturated_fat_g: 1, monounsaturated_fat_g: 2, polyunsaturated_fat_g: 1, trans_fat_g: null,
        dietary_fiber_g: 4, total_sugars_g: 2, added_sugars_g: null, cholesterol_mg: 10,
        sodium_mg: 300, potassium_mg: 250, calcium_mg: 100, iron_mg: 1, magnesium_mg: 30,
        zinc_mg: 1, vitamin_a_ug: 10, vitamin_c_mg: 5, vitamin_d_ug: null, vitamin_e_mg: 1,
        vitamin_b12_ug: null, folate_ug: 20, assumptions: ['Synthetic test estimate only.'], uncertainty_note: null,
      }
      const originalFetch = globalThis.fetch
      let syntheticProviderCalls = 0
      globalThis.fetch = (async (input, init) => {
        syntheticProviderCalls += 1
        assert.equal(String(input), `${mongoConfig.openRouterBaseUrl}/chat/completions`)
        assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${mongoConfig.openRouterApiKey}`)
        const providerBody = JSON.parse(String(init?.body)) as {
          model: string
          max_tokens: number
          reasoning: { enabled: boolean }
          provider: { allow_fallbacks: boolean }
          messages: Array<{ content: string }>
        }
        assert.equal(providerBody.model, mongoConfig.openRouterModel)
        assert.equal(providerBody.max_tokens, 2_048)
        assert.deepEqual(providerBody.reasoning, { enabled: false })
        assert.deepEqual(providerBody.provider, { allow_fallbacks: false })
        assert.deepEqual(JSON.parse(providerBody.messages[1]!.content), {
          food_name: estimatedFoodInput.foodName,
          serving: estimatedFoodInput.serving,
          preparation_method: estimatedFoodInput.preparationMethod,
          ingredients: estimatedFoodInput.ingredients,
        }, 'Only confirmed food text, portion and supplied ingredients are sent; image bytes are excluded.')
        return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: syntheticNutrition } }] }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        })
      }) as typeof fetch
      let estimatedNutrition: Awaited<ReturnType<typeof apiCreateIdempotentMealWrite>>
      const nutritionAnalysisKey = randomUUID()
      try {
        estimatedNutrition = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', nutritionAnalysisKey, estimatedFoodInput)
      } finally { globalThis.fetch = originalFetch }
      assert.equal(estimatedNutrition!.status, 200)
      assert.equal(estimatedNutrition!.body.status, 'ESTIMATED')
      assert.equal(estimatedNutrition!.body.nutrition.saturatedFatG, 1)
      assert.equal(estimatedNutrition!.body.nutrition.fiberG, 4)
      assert.equal(estimatedNutrition!.body.nutrition.addedSugarsG, null)
      assert.equal(estimatedNutrition!.body.nutrition.vitaminA, 10)
      assert.equal(estimatedNutrition!.body.nutrition.vitaminB12, null)
      assert.equal(syntheticProviderCalls, 1)
      const replayedEstimate = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', nutritionAnalysisKey, estimatedFoodInput)
      assert.equal(replayedEstimate.status, 200)
      assert.equal(replayedEstimate.body.analysisId, estimatedNutrition!.body.analysisId)
      assert.equal(syntheticProviderCalls, 1, 'Completed analysis replay must not make a second provider request.')
      const changedEstimate = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', nutritionAnalysisKey, {
        ...estimatedFoodInput, serving: { quantity: 151, unit: 'g' },
      })
      assert.equal(changedEstimate.status, 409)
      assert.equal(changedEstimate.body.error.code, 'IDEMPOTENCY_KEY_REUSED')

      for (const [providerStatus, expectedStatus, expectedCode] of [
        [401, 503, 'NUTRITION_PROVIDER_AUTH'],
        [402, 503, 'NUTRITION_PROVIDER_BILLING'],
        [429, 429, 'NUTRITION_PROVIDER_RATE_LIMIT'],
        [500, 503, 'NUTRITION_PROVIDER_UNAVAILABLE'],
        [404, 503, 'NUTRITION_MODEL_UNAVAILABLE'],
      ] as const) {
        const priorFetch = globalThis.fetch
        let attempts = 0
        globalThis.fetch = (async () => { attempts += 1; return new Response('Synthetic provider error body', { status: providerStatus }) }) as typeof fetch
        try {
          const providerErrorResponse = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', randomUUID(), estimatedFoodInput)
          assert.equal(providerErrorResponse.status, expectedStatus)
          assert.equal(providerErrorResponse.body.error.code, expectedCode)
          assert.equal(attempts, providerStatus === 500 || providerStatus === 429 ? 2 : 1, 'Only transient server errors and rate limits receive one bounded retry.')
        } finally { globalThis.fetch = priorFetch }
      }
      const incompleteResponseKey = randomUUID()
      const incompleteProviderFetch = globalThis.fetch
      globalThis.fetch = (async () => new Response(JSON.stringify({
        choices: [{ finish_reason: 'length', message: { content: syntheticNutrition } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch
      try {
        const incompleteResponse = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', incompleteResponseKey, estimatedFoodInput)
        assert.equal(incompleteResponse.status, 502)
        assert.equal(incompleteResponse.body.error.code, 'NUTRITION_PROVIDER_INCOMPLETE_RESPONSE')
      } finally { globalThis.fetch = incompleteProviderFetch }
      const retrySuccessKey = randomUUID()
      const retrySuccessFetch = globalThis.fetch
      let retrySuccessAttempts = 0
      globalThis.fetch = (async () => {
        retrySuccessAttempts += 1
        return retrySuccessAttempts === 1
          ? new Response('Synthetic transient error', { status: 502 })
          : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(syntheticNutrition) } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }) as typeof fetch
      try {
        const recoveredEstimate = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', retrySuccessKey, estimatedFoodInput)
        assert.equal(recoveredEstimate.status, 200)
        assert.equal(recoveredEstimate.body.status, 'ESTIMATED')
        assert.equal(retrySuccessAttempts, 2)
      } finally { globalThis.fetch = retrySuccessFetch }
      const rateLimitRecoveryKey = randomUUID()
      const rateLimitRecoveryFetch = globalThis.fetch
      let rateLimitAttempts = 0
      globalThis.fetch = (async () => {
        rateLimitAttempts += 1
        return rateLimitAttempts === 1
          ? new Response('Rate limited', { status: 429, headers: { 'Retry-After': '0' } })
          : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(syntheticNutrition) } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }) as typeof fetch
      try {
        const recoveredRateLimit = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', rateLimitRecoveryKey, estimatedFoodInput)
        assert.equal(recoveredRateLimit.status, 200)
        assert.equal(recoveredRateLimit.body.status, 'ESTIMATED')
        assert.equal(rateLimitAttempts, 2)
      } finally { globalThis.fetch = rateLimitRecoveryFetch }
      const timeoutKey = randomUUID()
      const priorFetch = globalThis.fetch
      let timeoutAttempts = 0
      globalThis.fetch = (async () => { timeoutAttempts += 1; throw new DOMException('Synthetic test timeout', 'TimeoutError') }) as typeof fetch
      try {
        const timeoutResponse = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', timeoutKey, estimatedFoodInput)
        assert.equal(timeoutResponse.status, 504)
        assert.equal(timeoutResponse.body.error.code, 'NUTRITION_PROVIDER_TIMEOUT')
        assert.equal(timeoutAttempts, 1, 'Timeouts must not be retried automatically.')
      } finally { globalThis.fetch = priorFetch }
      const timeoutReplay = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', timeoutKey, estimatedFoodInput)
      assert.equal(timeoutReplay.status, 409)
      assert.equal(timeoutReplay.body.error.code, 'NUTRITION_ANALYSIS_OUTCOME_UNKNOWN')

      // Network errors, malformed JSON, empty bodies, embedded provider error payloads, and missing model config.
      for (const [label, handler, expectedStatus, expectedCode] of [
        ['network error', () => Promise.reject(new TypeError('fetch failed')), 503, 'NUTRITION_PROVIDER_UNAVAILABLE'],
        ['malformed JSON', () => Promise.resolve(new Response('not-json', { status: 200 })), 502, 'NUTRITION_PROVIDER_INVALID_RESPONSE'],
        ['empty response body', () => Promise.resolve(new Response('', { status: 200 })), 502, 'NUTRITION_PROVIDER_INVALID_RESPONSE'],
        ['empty choices array', () => Promise.resolve(new Response(JSON.stringify({ choices: [] }), { status: 200 })), 502, 'NUTRITION_PROVIDER_INVALID_RESPONSE'],
        ['embedded 429 error object', () => Promise.resolve(new Response(JSON.stringify({ error: { code: 429, message: 'Rate limited' } }), { status: 200 })), 429, 'NUTRITION_PROVIDER_RATE_LIMIT'],
      ] as const) {
        const savedFetch = globalThis.fetch
        let handlerAttempts = 0
        globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
          handlerAttempts += 1
          return (handler as (...a: Parameters<typeof fetch>) => ReturnType<typeof fetch>)(...args)
        }) as typeof fetch
        try {
          const response = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', randomUUID(), estimatedFoodInput)
          assert.equal(response.status, expectedStatus, `Expected ${expectedStatus} for ${label}`)
          assert.equal(response.body.error.code, expectedCode, `Expected ${expectedCode} for ${label}`)
          assert.equal(handlerAttempts, 1, `Non-retryable ${label} must only attempt once.`)
        } finally { globalThis.fetch = savedFetch }
      }
      const savedModel = mongoConfig.openRouterModel
      mongoConfig.openRouterModel = ''
      try {
        const missingModelResponse = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', randomUUID(), estimatedFoodInput)
        assert.equal(missingModelResponse.status, 503)
        assert.equal(missingModelResponse.body.error.code, 'NUTRITION_ESTIMATION_NOT_CONFIGURED')
      } finally { mongoConfig.openRouterModel = savedModel }

      // Confirmed FAILED request replays 502 under the same key, while rotating to a new key retries the provider cleanly.
      const failedThenRetriedKey = randomUUID()
      const savedRetryFetch = globalThis.fetch
      let retryRotationCall = 0
      globalThis.fetch = (async () => {
        retryRotationCall += 1
        return retryRotationCall <= 2
          ? new Response('Provider gateway unavailable', { status: 503 })
          : new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: syntheticNutrition } }] }), {
            status: 200, headers: { 'Content-Type': 'application/json' },
          })
      }) as typeof fetch
      try {
        const firstAttempt = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', failedThenRetriedKey, estimatedFoodInput)
        assert.equal(firstAttempt.status, 503)
        const staleKeyReplay = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', failedThenRetriedKey, estimatedFoodInput)
        assert.equal(staleKeyReplay.status, 502)
        assert.equal(retryRotationCall, 2, 'Confirmed FAILED key replay must not invoke the provider.')
        const freshKeyRetry = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/analyze-nutrition', randomUUID(), estimatedFoodInput)
        assert.equal(freshKeyRetry.status, 200)
        assert.equal(freshKeyRetry.body.status, 'ESTIMATED')
        assert.equal(retryRotationCall, 3)
      } finally { globalThis.fetch = savedRetryFetch }

      // Nutrition rate limiting is user-scoped and ignores validation-rejected payloads.
      const rateLimitedApp = createApp({ ...mongoConfig, nutritionAnalysisRateLimitMax: 1 })
      const userARateClient = request.agent(rateLimitedApp)
      const userBRateClient = request.agent(rateLimitedApp)
      await apiWrite(userARateClient, origin, 'post', '/api/auth/login', { email: userA.email, password: testPassword })
      await apiWrite(userBRateClient, origin, 'post', '/api/auth/login', { email: userB.email, password: testPassword })
      const invalidPayload = await apiCreateIdempotentMealWrite(userARateClient, origin, '/api/meals/analyze-nutrition', randomUUID(), {
        foodName: '', serving: { quantity: 0, unit: '' },
      })
      assert.equal(invalidPayload.status, 400)
      const rateFetch = globalThis.fetch
      globalThis.fetch = (async () => new Response(JSON.stringify({
        choices: [{ finish_reason: 'stop', message: { content: syntheticNutrition } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch
      try {
        const firstAllowed = await apiCreateIdempotentMealWrite(userARateClient, origin, '/api/meals/analyze-nutrition', randomUUID(), estimatedFoodInput)
        assert.equal(firstAllowed.status, 200)
        const secondBlocked = await apiCreateIdempotentMealWrite(userARateClient, origin, '/api/meals/analyze-nutrition', randomUUID(), estimatedFoodInput)
        assert.equal(secondBlocked.status, 429)
        assert.equal(secondBlocked.body.error.code, 'NUTRITION_ANALYSIS_RATE_LIMITED')
        const otherUserAllowed = await apiCreateIdempotentMealWrite(userBRateClient, origin, '/api/meals/analyze-nutrition', randomUUID(), estimatedFoodInput)
        assert.equal(otherUserAllowed.status, 200)
      } finally { globalThis.fetch = rateFetch }

      const todayUtc = new Date().toISOString().slice(0, 10)
      // Verified catalog precedence: attaching an LLM estimate analysisId to a VERIFIED_SOURCE catalog item must be rejected.
      const verifiedOverrideAttempt = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/smart', randomUUID(), {
        mealType: 'LUNCH',
        loggedAt: `${todayUtc}T12:30:00.000Z`,
        items: [{ source: 'CATALOG', foodPublicId: hybridFoodId, quantity: 1, servingUnit: foodPayload.servingLabel, analysisId: estimatedNutrition!.body.analysisId }],
      })
      assert.equal(verifiedOverrideAttempt.status, 409)
      assert.equal(verifiedOverrideAttempt.body.error.code, 'VERIFIED_CATALOG_PRECEDENCE')

      const smartMealKey = randomUUID()
      const smartMealPayload = {
        mealType: 'LUNCH',
        loggedAt: `${todayUtc}T12:30:00.000Z`,
        notes: 'Synthetic Smart Meal API fixture',
        items: [
          { source: 'CATALOG', foodPublicId: hybridFoodId, quantity: 1, servingUnit: foodPayload.servingLabel },
          { source: 'MANUAL', foodName: 'Synthetic manual porridge', category: 'Breakfast', quantity: 150, servingUnit: 'g', analysisId: estimatedNutrition!.body.analysisId },
        ],
      }
      const missingSmartCsrf = await userAClient.post('/api/meals/smart').set('Origin', origin)
        .set('Idempotency-Key', smartMealKey).send(smartMealPayload)
      assert.equal(missingSmartCsrf.status, 403)
      const savedSmartMeal = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/smart', smartMealKey, smartMealPayload)
      assert.equal(savedSmartMeal.status, 201)
      assert.equal(savedSmartMeal.body.source, 'POSTGRESQL')
      assert.equal(savedSmartMeal.body.items.length, 2)
      assert.equal(savedSmartMeal.body.items[0].nutritionStatus, 'VERIFIED_SOURCE')
      assert.equal(savedSmartMeal.body.items[0].nutrition.caloriesKcal, 124)
      assert.equal(savedSmartMeal.body.items[1].nutritionStatus, 'LLM_ESTIMATED')
      assert.equal(savedSmartMeal.body.items[1].nutrition.caloriesKcal, 240)
      assert.equal(savedSmartMeal.body.items[1].nutrition.proteinG, 9)
      assert.equal(savedSmartMeal.body.items[1].nutrition.carbohydratesG, 30)
      // fat_g is stored per unit in NUMERIC(10, 2): 8 / 150 rounds to 0.05, so readback is 0.05 * 150 = 7.5.
      assert.equal(savedSmartMeal.body.items[1].nutrition.totalFatG, 7.5)
      // Regression check: PostgreSQL NUMERIC(10, 2) preserves exact values when per-unit fat is exact to 2 decimals (8 / 100 = 0.08 -> 8).
      const precisionCheck = await pool.query<{ rounded_total: string; exact_total: string }>(`
        SELECT (($1::numeric / 150)::numeric(10, 2) * 150)::numeric(10, 2) AS rounded_total,
               (($1::numeric / 100)::numeric(10, 2) * 100)::numeric(10, 2) AS exact_total
      `, [8])
      assert.equal(Number(precisionCheck.rows[0]?.rounded_total), 7.5)
      assert.equal(Number(precisionCheck.rows[0]?.exact_total), 8)
      const expectedScaled = (total: number, qty: number, scale: 2 | 4) => Number((total / qty).toFixed(scale)) * qty
      assert.equal(savedSmartMeal.body.items[1].nutrition.saturatedFatG, expectedScaled(1, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.monounsaturatedFatG, expectedScaled(2, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.polyunsaturatedFatG, expectedScaled(1, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.transFatG, null)
      assert.equal(savedSmartMeal.body.items[1].nutrition.fiberG, expectedScaled(4, 150, 2))
      assert.equal(savedSmartMeal.body.items[1].nutrition.totalSugarsG, expectedScaled(2, 150, 2))
      assert.equal(savedSmartMeal.body.items[1].nutrition.addedSugarsG, null)
      assert.equal(savedSmartMeal.body.items[1].nutrition.cholesterolMg, expectedScaled(10, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.sodiumMg, expectedScaled(300, 150, 2))
      assert.equal(savedSmartMeal.body.items[1].nutrition.potassiumMg, expectedScaled(250, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.calciumMg, expectedScaled(100, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.ironMg, expectedScaled(1, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.magnesiumMg, expectedScaled(30, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.zincMg, expectedScaled(1, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.vitaminA, expectedScaled(10, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.vitaminC, expectedScaled(5, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.vitaminD, null)
      assert.equal(savedSmartMeal.body.items[1].nutrition.vitaminE, expectedScaled(1, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].nutrition.vitaminB12, null)
      assert.equal(savedSmartMeal.body.items[1].nutrition.folate, expectedScaled(20, 150, 4))
      assert.equal(savedSmartMeal.body.items[1].estimate.provider, 'OPENROUTER')
      assert.equal(savedSmartMeal.body.items[1].estimate.model, 'synthetic-test/model')
      const manualSmartFood = await pool.query<{ food_id: string }>(
        `SELECT food_id::text FROM public.food_items
         WHERE owner_user_id = (SELECT user_id FROM public.users WHERE mongo_user_id = $1) AND name = $2`,
        [userA.id, 'Synthetic manual porridge'],
      )
      assert.equal(manualSmartFood.rowCount, 1)
      testFoodIds.push(manualSmartFood.rows[0]!.food_id)
      const replayedSmartMeal = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/smart', smartMealKey, smartMealPayload)
      assert.equal(replayedSmartMeal.status, 200)
      assert.equal(replayedSmartMeal.body.replayed, true)
      const conflictingSmartMeal = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/smart', smartMealKey, {
        ...smartMealPayload, notes: 'Changed payload under same key',
      })
      assert.equal(conflictingSmartMeal.status, 409)
      assert.equal(conflictingSmartMeal.body.error.code, 'IDEMPOTENCY_KEY_REUSED')
      const smartRange = '?startDate=2020-01-01T00%3A00%3A00.000Z&endDate=2100-01-01T00%3A00%3A00.000Z'
      const ownerSmartHistory = await userAClient.get(`/api/meals/smart${smartRange}`).set('Origin', origin)
      const otherUserSmartHistory = await userBClient.get(`/api/meals/smart${smartRange}`).set('Origin', origin)
      assert.equal(ownerSmartHistory.status, 200)
      assert.equal(ownerSmartHistory.body.pagination.total, 1)
      assert.equal(ownerSmartHistory.body.meals[0].publicId, savedSmartMeal.body.publicId)
      assert.equal(otherUserSmartHistory.status, 200)
      assert.equal(otherUserSmartHistory.body.pagination.total, 0)

      const smartPublicId = savedSmartMeal.body.publicId as string
      const smartDetail = await userAClient.get(`/api/meals/smart/${smartPublicId}`).set('Origin', origin)
      assert.equal(smartDetail.status, 200)
      assert.equal(smartDetail.body.items.length, 2)
      assert.equal((await userBClient.get(`/api/meals/smart/${smartPublicId}`).set('Origin', origin)).status, 404)
      const smartAnalytics = await userAClient.get('/api/meals/smart/analytics').query({
        startDate: '2020-01-01T00:00:00Z', endDate: '2100-01-01T00:00:00Z', timezone: 'Asia/Kolkata',
      }).set('Origin', origin)
      assert.equal(smartAnalytics.status, 200)
      assert.equal(smartAnalytics.body.source, 'POSTGRESQL_SMART_MEAL_GROUPS')

      const pgPersonalized = await userAClient.get('/api/analytics/personalized-nutrition').query({
        date: todayUtc, rangeDays: 1,
      }).set('Origin', origin)
      assert.equal(pgPersonalized.status, 200)
      assert.equal(pgPersonalized.body.nutrients.length, 20)
      assert.ok(pgPersonalized.body.mealCount >= 1)
      const pgCal = pgPersonalized.body.nutrients.find((n: { key: string }) => n.key === 'calories')
      const pgIron = pgPersonalized.body.nutrients.find((n: { key: string }) => n.key === 'iron_mg')
      assert.ok((pgCal?.consumed ?? 0) >= 364)
      assert.ok((pgIron?.consumed ?? 0) >= 1)
      assert.equal(smartAnalytics.body.summary.mealCount, 1)
      assert.equal(smartAnalytics.body.summary.itemCount, 2)
      assert.equal(smartAnalytics.body.summary.caloriesKcal.total, 364)
      assert.deepEqual(smartAnalytics.body.summary.provenance, { verifiedCount: 1, estimatedCount: 1, unknownCount: 0 })
      assert.equal(smartAnalytics.body.daily.length, 1)
      assert.equal(smartAnalytics.body.daily[0].caloriesKcal.total, 364)
      assert.equal(smartAnalytics.body.mealTypeBreakdown.length, 1)
      assert.equal(smartAnalytics.body.mealTypeBreakdown[0].mealType, 'LUNCH')
      assert.equal(smartAnalytics.body.mealTypeBreakdown[0].caloriesKcal.total, 364)
      const separatePostgresTotals = await userAClient.get('/api/postgres/nutrition-details').query({
        // nutrition-details intentionally caps ranges at 184 days.
        startDate: '2026-11-01T00:00:00Z', endDate: '2026-12-31T00:00:00Z', timezone: 'Asia/Kolkata',
      }).set('Origin', origin)
      assert.equal(separatePostgresTotals.status, 200)
      assert.equal(separatePostgresTotals.body.sourceCounts.estimated, 1, 'Nutrition details include Smart Meal estimates.')
      assert.equal(separatePostgresTotals.body.nutrients.saturatedFatG.total, Number(expectedScaled(1, 150, 4).toFixed(4)))
      assert.equal(separatePostgresTotals.body.nutrients.saturatedFatG.recordedMeals, 1)
      assert.equal(separatePostgresTotals.body.nutrients.addedSugarsG.total, null)
      assert.equal(separatePostgresTotals.body.hybridUnplanned.mealCount, 0, 'Smart groups must not be repeated in legacy hybrid totals.')

      // Recommendations read PostgreSQL Smart Meal intake, nutrition snapshots, and health assessment together.
      const assessedForRecs = await apiWrite(userAClient, origin, 'put', '/api/settings/health-assessment', {
        dateOfBirth: '1994-01-01', gender: 'MALE', sexForEquation: 'MALE', heightCm: 175, weightKg: 80,
        activityLevel: 'MODERATELY_ACTIVE', workoutDuration: '30_TO_60_MIN', workoutDaysPerWeek: 3,
        bodyGoal: 'MAINTAIN', foodStyle: 'VEGETARIAN', allergies: [], dietaryPreferences: [], foodsToAvoid: [],
        foodPreferencesReviewed: true, pregnancyStatus: 'NO', relevantConditionStatus: 'NO', goalType: 'MAINTAIN',
      })
      assert.equal(assessedForRecs.status, 200)
      const smartRecs = await userAClient.get('/api/recommendations').set('Origin', origin)
      assert.equal(smartRecs.status, 200)
      assert.equal(smartRecs.body.plan.mealCount, 1)
      assert.equal(smartRecs.body.plan.dataSources.mealHistory, 'POSTGRESQL')
      assert.equal(smartRecs.body.plan.hasEnoughHistory, true)
      assert.ok(smartRecs.body.plan.personalized.length > 0)
      assert.ok(
        smartRecs.body.plan.personalized.some((item: { whySuggested: string }) => /kcal\/day/i.test(item.whySuggested) && /protein/i.test(smartRecs.body.plan.personalized.map((r: { whySuggested: string }) => r.whySuggested).join(' '))),
        'Personalized recommendations should reference both assessment calorie maintenance and recorded Smart Meal nutrition.',
      )
      const userBRecs = await userBClient.get('/api/recommendations').set('Origin', origin)
      assert.equal(userBRecs.status, 200)
      assert.equal(userBRecs.body.plan.mealCount, 0)
      assert.deepEqual(userBRecs.body.plan.personalized, [])

      // Patterns analytics includes PostgreSQL Smart Meal groups alongside MongoDB meals without cross-user leakage.
      const smartPatterns = await userAClient.get('/api/analytics/patterns').query({ range: '30', timezone: 'Asia/Kolkata' }).set('Origin', origin)
      assert.equal(smartPatterns.status, 200)
      assert.equal(smartPatterns.body.mealCount, 1)
      assert.equal(smartPatterns.body.mealCategoryDistribution.some((item: { key: string; count: number }) => item.key === 'LUNCH' && item.count === 1), true)
      const userBPatterns = await userBClient.get('/api/analytics/patterns').query({ range: '30', timezone: 'Asia/Kolkata' }).set('Origin', origin)
      assert.equal(userBPatterns.status, 200)
      assert.equal(userBPatterns.body.mealCount, 0)

      const updatePayload = {
        expectedRevision: savedSmartMeal.body.revision as number,
        mealType: 'DINNER',
        logType: 'REGULAR',
        loggedAt: `${todayUtc}T19:30:00.000Z`,
        notes: 'Synthetic updated Smart Meal fixture',
        items: smartMealPayload.items,
      }
      const updateKeys = [randomUUID(), randomUUID()]
      const concurrentUpdates = await Promise.all(updateKeys.map((key) => apiUpdateIdempotentMeal(userAClient, origin, smartPublicId, key, updatePayload)))
      assert.deepEqual(concurrentUpdates.map((result) => result.status).sort(), [200, 409], 'Concurrent writes from the same revision must allow one update only.')
      const updateWinner = concurrentUpdates.find((result) => result.status === 200)!
      const winnerIndex = concurrentUpdates.indexOf(updateWinner)
      assert.equal(updateWinner.body.revision, 2)
      assert.equal(updateWinner.body.mealType, 'DINNER')
      assert.equal(updateWinner.body.notes, updatePayload.notes)
      assert.equal(updateWinner.body.items.length, 2)
      const updateReplay = await apiUpdateIdempotentMeal(userAClient, origin, smartPublicId, updateKeys[winnerIndex]!, updatePayload)
      assert.equal(updateReplay.status, 200)
      assert.equal(updateReplay.body.replayed, true)
      assert.equal((await apiUpdateIdempotentMeal(userBClient, origin, smartPublicId, randomUUID(), updatePayload)).status, 404)
      const staleUpdate = await apiUpdateIdempotentMeal(userAClient, origin, smartPublicId, randomUUID(), updatePayload)
      assert.equal(staleUpdate.status, 409)
      assert.equal(staleUpdate.body.error.code, 'SMART_MEAL_REVISION_CONFLICT')
      const changedReplay = await apiUpdateIdempotentMeal(userAClient, origin, smartPublicId, updateKeys[winnerIndex]!, {
        ...updatePayload, notes: 'Different body under the same update key',
      })
      assert.equal(changedReplay.status, 409)
      assert.equal(changedReplay.body.error.code, 'IDEMPOTENCY_KEY_REUSED')
      const deletePayload = { expectedRevision: 2 }
      const deleteKey = randomUUID()
      const deleteCsrf = await apiCsrf(userAClient, origin)
      const deletedSmartMeal = await userAClient.delete(`/api/meals/smart/${smartPublicId}`).set('Origin', origin)
        .set('X-CSRF-Token', deleteCsrf).set('Idempotency-Key', deleteKey).send(deletePayload)
      assert.equal(deletedSmartMeal.status, 200)
      assert.equal(deletedSmartMeal.body.deleted, true)
      const deleteReplayCsrf = await apiCsrf(userAClient, origin)
      const deleteReplay = await userAClient.delete(`/api/meals/smart/${smartPublicId}`).set('Origin', origin)
        .set('X-CSRF-Token', deleteReplayCsrf).set('Idempotency-Key', deleteKey).send(deletePayload)
      assert.equal(deleteReplay.status, 200)
      assert.equal(deleteReplay.body.replayed, true)
      assert.equal((await userBClient.delete(`/api/meals/smart/${smartPublicId}`).set('Origin', origin).set('Idempotency-Key', randomUUID()).send({ expectedRevision: 2 })).status, 403)
      assert.equal((await userAClient.get(`/api/meals/smart/${smartPublicId}`).set('Origin', origin)).status, 404)
      const smartHistoryAfterDelete = await userAClient.get(`/api/meals/smart${smartRange}`).set('Origin', origin)
      assert.equal(smartHistoryAfterDelete.body.pagination.total, 0)
      const analyticsAfterDelete = await userAClient.get('/api/meals/smart/analytics').query({
        startDate: '2020-01-01T00:00:00Z', endDate: '2100-01-01T00:00:00Z', timezone: 'Asia/Kolkata',
      }).set('Origin', origin)
      assert.equal(analyticsAfterDelete.body.summary.mealCount, 0)

      const smartUnplannedPayload = {
        mealType: 'SNACK', logType: 'UNPLANNED', loggedAt: new Date().toISOString(),
        eatingCue: 'CRAVING', eatingCueDetail: 'CRAVINGS', context: 'Synthetic outbox lifecycle fixture',
        hungerLevel: 3, moodBefore: 'Tired', moodAfter: 'Calmer',
        items: [{ source: 'CATALOG', foodPublicId: hybridFoodId, quantity: 1, servingUnit: foodPayload.servingLabel }],
      }
      const savedUnplannedGroup = await apiCreateIdempotentMealWrite(userAClient, origin, '/api/meals/smart', randomUUID(), smartUnplannedPayload)
      assert.equal(savedUnplannedGroup.status, 201)
      assert.equal(savedUnplannedGroup.body.logType, 'UNPLANNED')
      assert.equal(savedUnplannedGroup.body.syncStatus, 'PENDING')
      const unplannedGroupPublicId = savedUnplannedGroup.body.publicId as string
      const groupEvent = await pool.query<{ event_id: string }>(`SELECT event_id FROM public.meal_group_sync_outbox
        WHERE group_public_id = $1 AND revision = 1 AND operation = 'UPSERT'`, [unplannedGroupPublicId])
      assert.equal(groupEvent.rowCount, 1)
      await pool.query(`UPDATE public.meal_group_sync_outbox SET status = 'FAILED', last_error_code = 'SYNTHETIC_FAILURE'
        WHERE event_id = $1`, [groupEvent.rows[0]!.event_id])
      await pool.query(`UPDATE public.meal_groups SET hybrid_sync_state = 'FAILED' WHERE public_id = $1`, [unplannedGroupPublicId])
      await pool.query(`UPDATE public.meal_logs SET hybrid_sync_state = 'FAILED' WHERE smart_group_id = (
        SELECT meal_group_id FROM public.meal_groups WHERE public_id = $1)`, [unplannedGroupPublicId])
      const visibleFailure = await userAClient.get('/api/meals/smart/sync-failures').set('Origin', origin)
      assert.equal(visibleFailure.status, 200)
      assert.equal(visibleFailure.body.failures.some((failure: { publicId: string }) => failure.publicId === unplannedGroupPublicId), true)
      const retryCsrf = await apiCsrf(userAClient, origin)
      const retryGroup = await userAClient.post(`/api/meals/smart/${unplannedGroupPublicId}/retry-sync`).set('Origin', origin)
        .set('X-CSRF-Token', retryCsrf).send()
      assert.equal(retryGroup.status, 202)
      assert.equal(await processSmartMealGroupOutbox(), 1)
      const firstSupplement = await SmartMealSupplement.findOne({ public_group_id: unplannedGroupPublicId }).setOptions({ useBigInt64: true }).lean()
      assert.equal(firstSupplement?.sync_state, 'ACTIVE')
      assert.equal(firstSupplement?.revision, 1)

      await pool.query(`UPDATE public.meal_group_sync_outbox SET status = 'FAILED', completed_at = NULL,
        last_error_code = 'SYNTHETIC_LATER_FAILURE' WHERE event_id = $1`, [groupEvent.rows[0]!.event_id])
      await pool.query(`UPDATE public.meal_groups SET hybrid_sync_state = 'FAILED' WHERE public_id = $1`, [unplannedGroupPublicId])
      const editedUnplanned = await apiUpdateIdempotentMeal(userAClient, origin, unplannedGroupPublicId, randomUUID(), {
        ...smartUnplannedPayload, expectedRevision: 1, context: 'Edited synthetic context', moodAfter: 'Rested',
      })
      assert.equal(editedUnplanned.status, 200)
      assert.equal(editedUnplanned.body.revision, 2)
      assert.equal(editedUnplanned.body.syncStatus, 'PENDING')
      assert.equal(await processSmartMealGroupOutbox(), 1, 'A newer revision must proceed after an older terminal failure.')
      const latestSupplement = await SmartMealSupplement.findOne({ public_group_id: unplannedGroupPublicId }).setOptions({ useBigInt64: true }).lean()
      assert.equal(latestSupplement?.revision, 2)
      assert.equal(latestSupplement?.context, 'Edited synthetic context')
      assert.equal(latestSupplement?.mood_after, 'Rested')
      assert.equal(latestSupplement?.sync_state, 'ACTIVE')

      const deleteUnplannedCsrf = await apiCsrf(userAClient, origin)
      const deleteUnplanned = await userAClient.delete(`/api/meals/smart/${unplannedGroupPublicId}`).set('Origin', origin)
        .set('X-CSRF-Token', deleteUnplannedCsrf).set('Idempotency-Key', randomUUID()).send({ expectedRevision: 2 })
      assert.equal(deleteUnplanned.status, 200)
      const deleteEvent = await pool.query<{ event_id: string }>(`SELECT event_id FROM public.meal_group_sync_outbox
        WHERE group_public_id = $1 AND revision = 3 AND operation = 'DELETE'`, [unplannedGroupPublicId])
      assert.equal(deleteEvent.rowCount, 1)
      await pool.query(`UPDATE public.meal_group_sync_outbox SET status = 'FAILED', last_error_code = 'SYNTHETIC_DELETE_FAILURE'
        WHERE event_id = $1`, [deleteEvent.rows[0]!.event_id])
      await pool.query(`UPDATE public.meal_groups SET hybrid_sync_state = 'FAILED' WHERE public_id = $1`, [unplannedGroupPublicId])
      const deletedFailure = await userAClient.get('/api/meals/smart/sync-failures').set('Origin', origin)
      assert.equal(deletedFailure.body.failures.some((failure: { publicId: string; deleted: boolean; operation: string }) =>
        failure.publicId === unplannedGroupPublicId && failure.deleted && failure.operation === 'DELETE'), true)
      const retryDeleteCsrf = await apiCsrf(userAClient, origin)
      const retryDelete = await userAClient.post(`/api/meals/smart/${unplannedGroupPublicId}/retry-sync`).set('Origin', origin)
        .set('X-CSRF-Token', retryDeleteCsrf).send()
      assert.equal(retryDelete.status, 202)
      assert.equal(await processSmartMealGroupOutbox(), 1)
      const tombstonedSupplement = await SmartMealSupplement.findOne({ public_group_id: unplannedGroupPublicId }).lean()
      assert.equal(tombstonedSupplement?.sync_state, 'DELETED')
      assert.equal(tombstonedSupplement?.revision, 3)
      const failureAfterRecovery = await userAClient.get('/api/meals/smart/sync-failures').set('Origin', origin)
      assert.equal(failureAfterRecovery.body.failures.some((failure: { publicId: string }) => failure.publicId === unplannedGroupPublicId), false)

      const hybridKey = randomUUID()
      const hybridBody = {
        foodId: hybridFoodId,
        mealType: 'SNACK',
        quantity: 1.5,
        loggedAt: '2026-11-25T22:15:00+05:30',
        eatingCue: 'CRAVING',
        eatingCueDetail: 'CRAVINGS',
        hungerLevel: 3,
        moodBefore: 'Tired',
        moodAfter: 'Settled',
        context: 'Synthetic test context',
        notes: 'Synthetic test note',
      }
      const unverifiedQuickLog = await apiCreateHybridMeal(userAClient, origin, randomUUID(), {
        ...hybridBody,
        foodId: createdFood.body.foodItem.publicId as string,
      })
      assert.equal(unverifiedQuickLog.status, 422)
      assert.equal(unverifiedQuickLog.body.error.code, 'FOOD_NUTRITION_UNVERIFIED')
      const relationalOwner = await pool.query<{ user_id: string }>(
        'SELECT user_id FROM public.users WHERE mongo_user_id = $1', [userA.id],
      )
      assert.equal(relationalOwner.rowCount, 1)
      const unverifiedMealCount = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM public.meal_logs
         WHERE user_id = $1 AND log_type = 'UNPLANNED' AND smart_group_id IS NULL`, [relationalOwner.rows[0]!.user_id],
      )
      assert.equal(unverifiedMealCount.rows[0]?.count, '0', 'Unverified user-entered nutrition must not create a legacy hybrid meal.')
      assert.equal((await request(app).post('/api/meals/unplanned').set('Origin', origin).send(hybridBody)).status, 401)
      const missingHybridCsrf = await userAClient.post('/api/meals/unplanned')
        .set('Origin', origin).set('Idempotency-Key', hybridKey).send(hybridBody)
      assert.equal(missingHybridCsrf.status, 403)
      const missingIdempotency = await apiWrite(userAClient, origin, 'post', '/api/meals/unplanned', hybridBody)
      assert.equal(missingIdempotency.status, 400)
      const callerSuppliedOwner = await apiCreateHybridMeal(userAClient, origin, randomUUID(), { ...hybridBody, userId: userB.id })
      assert.equal(callerSuppliedOwner.status, 400)
      const foreignCatalogSelection = await apiCreateHybridMeal(userBClient, origin, randomUUID(), hybridBody)
      assert.equal(foreignCatalogSelection.status, 404)

      const hybridCreated = await apiCreateHybridMeal(userAClient, origin, hybridKey, hybridBody)
      const initialOutboxState = await pool.query<{ status: string; last_error_code: string | null; attempt_count: number }>(
        'SELECT status, last_error_code, attempt_count FROM public.meal_sync_outbox WHERE event_id = (SELECT event_id FROM public.meal_sync_outbox ORDER BY created_at DESC LIMIT 1)',
      )
      assert.equal(hybridCreated.status, 201, JSON.stringify(initialOutboxState.rows[0]))
      assert.equal(hybridCreated.body.meal.source, 'HYBRID')
      assert.equal(hybridCreated.body.meal.logType, 'UNPLANNED')
      assert.equal(hybridCreated.body.meal.syncStatus, 'READY')
      assert.equal(hybridCreated.body.meal.nutrition.calories, 186)
      assert.equal(hybridCreated.body.meal.nutrition.proteinG, 9)
      assert.equal(hybridCreated.body.meal.eatingCueDetail, 'CRAVINGS')
      assert.equal('userId' in hybridCreated.body.meal, false)
      assert.equal('mealId' in hybridCreated.body.meal, false)
      const hybridPublicId = hybridCreated.body.meal.eventId as string
      const hybridListRange = 'startDate=2026-11-25T00%3A00%3A00%2B05%3A30&endDate=2026-11-25T23%3A59%3A59.999%2B05%3A30'
      const hybridList = await userAClient.get(`/api/meals/unplanned?${hybridListRange}&mealType=SNACK&search=Phase%205.2%20test&page=1&limit=10&sort=asc`).set('Origin', origin)
      assert.equal(hybridList.status, 200)
      assert.equal(hybridList.body.source, 'HYBRID')
      assert.equal(hybridList.body.pagination.total, 1)
      assert.equal(hybridList.body.meals[0].eventId, hybridPublicId)
      assert.equal(hybridList.body.meals[0].syncStatus, 'READY')
      assert.equal('meal_id' in hybridList.body.meals[0], false)
      const foreignHybridList = await userBClient.get(`/api/meals/unplanned?${hybridListRange}`).set('Origin', origin)
      assert.equal(foreignHybridList.status, 200)
      assert.equal(foreignHybridList.body.pagination.total, 0)
      const invalidHybridList = await userAClient.get('/api/meals/unplanned?startDate=not-a-date&endDate=2026-11-25T23%3A59%3A59Z').set('Origin', origin)
      assert.equal(invalidHybridList.status, 400)
      const hybridSqlRow = await pool.query<{ meal_id: string; public_id: string }>(
        'SELECT meal_id, public_id FROM public.meal_logs WHERE user_id = $1 AND public_id = $2 AND log_type = \'UNPLANNED\'',
        [relationalOwner.rows[0]!.user_id, hybridPublicId],
      )
      assert.equal(hybridSqlRow.rows.length, 1)
      const rollbackGuardClient = await pool.connect()
      try {
        await rollbackGuardClient.query('BEGIN')
        const hybridMigrationDown = await readFile(resolve(migrationsDirectory, '005_hybrid_unplanned_outbox.down.sql'), 'utf8')
        await assert.rejects(
          rollbackGuardClient.query(hybridMigrationDown),
          /Cannot roll back hybrid unplanned persistence/,
          'Migration rollback must stop while hybrid records exist.',
        )
      } finally {
        await rollbackGuardClient.query('ROLLBACK').catch(() => undefined)
        rollbackGuardClient.release()
      }
      const hybridSupplement = await UnplannedMeal.findOne({ linked_meal_log_id: BigInt(hybridSqlRow.rows[0]!.meal_id) })
        .setOptions({ useBigInt64: true }).lean()
      const supplementIndexes = await UnplannedMeal.collection.indexes()
      const uniqueLinkIndex = supplementIndexes.find((index) => index.name === 'unplanned_meals_linked_meal_log_id_key')
      assert.equal(uniqueLinkIndex?.unique, true, 'Mongo supplement link must have a unique index.')
      assert.ok(hybridSupplement)
      assert.equal(hybridSupplement?.user_id, BigInt(relationalOwner.rows[0]!.user_id))
      assert.equal(hybridSupplement?.public_meal_id, hybridPublicId)
      assert.equal(hybridSupplement?.cue_detail, 'CRAVINGS')
      assert.equal(hybridSupplement?.context, hybridBody.context)
      const overateResponse = await apiCreateHybridMeal(userAClient, origin, randomUUID(), {
        foodId: hybridFoodId,
        mealType: 'DINNER',
        quantity: 0.5,
        loggedAt: '2026-11-25T21:00:00+05:30',
        eatingCue: 'OVERATE',
        hungerLevel: 2,
      })
      assert.equal(overateResponse.status, 201)
      assert.equal(overateResponse.body.meal.eatingCue, 'OVERATE')
      const overateSupplement = await UnplannedMeal.findOne({ public_meal_id: overateResponse.body.meal.eventId })
        .setOptions({ useBigInt64: true }).lean()
      assert.equal(overateSupplement?.cue, 'OVERATE')
      assert.equal(overateSupplement?.cue_detail, null)
      const foreignRelationalOwner = await pool.query<{ user_id: string }>(
        'SELECT user_id FROM public.users WHERE mongo_user_id = $1', [userB.id],
      )
      await assert.rejects(upsertUnplannedMealSupplement({
        mealId: hybridSqlRow.rows[0]!.meal_id,
        mealPublicId: hybridPublicId,
        userId: foreignRelationalOwner.rows[0]!.user_id,
        cue: 'CRAVING',
        cueDetail: 'CRAVINGS',
        context: 'cross-owner attempt',
        hungerLevel: 3,
        moodBefore: null,
        moodAfter: null,
        revision: 1,
      }), UnplannedMealLinkConflictError)
      const hybridEvent = await pool.query<{ event_id: string }>(
        'SELECT event_id FROM public.meal_sync_outbox WHERE meal_public_id = $1 AND operation = \'UPSERT\'', [hybridPublicId],
      )
      assert.equal(hybridEvent.rows.length, 1)

      const duplicateLinkResult = await UnplannedMeal.create({
        public_meal_id: randomUUID(),
        linked_meal_log_id: BigInt(hybridSqlRow.rows[0]!.meal_id),
        user_id: BigInt(relationalOwner.rows[0]!.user_id),
        cue: 'CRAVING',
      } as never).then(() => ({ created: true, name: undefined, code: undefined, message: undefined }), (error: unknown) => ({
        created: false,
        name: error instanceof Error ? error.name : 'UnknownError',
        code: typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined,
        message: error instanceof Error ? error.message : 'Unknown failure',
      }))
      assert.equal(duplicateLinkResult.created, false, JSON.stringify(duplicateLinkResult))
      assert.equal(duplicateLinkResult.code, 11000, JSON.stringify(duplicateLinkResult))

      const hybridReplay = await apiCreateHybridMeal(userAClient, origin, hybridKey, hybridBody)
      assert.equal(hybridReplay.status, 200)
      assert.equal(hybridReplay.body.meal.eventId, hybridPublicId)
      const hybridCounts = await pool.query<{ meal_count: string; request_count: string; event_count: string }>(`
        SELECT
          (SELECT count(*) FROM public.meal_logs WHERE public_id = $1)::text AS meal_count,
          (SELECT count(*) FROM public.meal_write_requests WHERE user_id = $2 AND idempotency_key = $3)::text AS request_count,
          (SELECT count(*) FROM public.meal_sync_outbox WHERE meal_public_id = $1 AND operation = 'UPSERT')::text AS event_count
      `, [hybridPublicId, relationalOwner.rows[0]!.user_id, hybridKey])
      assert.deepEqual(hybridCounts.rows[0], { meal_count: '1', request_count: '1', event_count: '1' })
      const mismatchedReplay = await apiCreateHybridMeal(userAClient, origin, hybridKey, { ...hybridBody, quantity: 2 })
      assert.equal(mismatchedReplay.status, 409)

      await processMealSyncEvent(hybridEvent.rows[0]!.event_id)
      assert.equal(await UnplannedMeal.countDocuments({ linked_meal_log_id: BigInt(hybridSqlRow.rows[0]!.meal_id) }), 1)
      await UnplannedMeal.deleteOne({ linked_meal_log_id: BigInt(hybridSqlRow.rows[0]!.meal_id), user_id: BigInt(relationalOwner.rows[0]!.user_id) })
      const repairReport = await reconcileUnplannedMealState({ repairMissing: true })
      assert.equal(repairReport.meals.missingSupplements, 1)
      assert.equal(repairReport.repairsQueued, 1)
      const stopWorker = startUnplannedMealOutboxWorker()
      assert.strictEqual(startUnplannedMealOutboxWorker(), stopWorker, 'Worker startup must be idempotent within one process.')
      try {
        const deadline = Date.now() + 6_000
        let syncState: string | undefined
        while (Date.now() < deadline) {
          syncState = await getMealSyncState(relationalOwner.rows[0]!.user_id, hybridPublicId)
          if (syncState === 'READY') break
          await new Promise((resolveDelay) => setTimeout(resolveDelay, 100))
        }
        assert.equal(syncState, 'READY', 'A restarted worker should deliver a pending repair after its poll interval.')
      } finally {
        await stopWorker()
      }
      assert.equal(await UnplannedMeal.countDocuments({ linked_meal_log_id: BigInt(hybridSqlRow.rows[0]!.meal_id) }), 1)

      await pool.query(`
        UPDATE public.meal_sync_outbox
        SET status = 'PENDING', attempt_count = 0, available_at = now(), claimed_by = NULL,
            claimed_until = NULL, completed_at = NULL
        WHERE event_id = $1
      `, [hybridEvent.rows[0]!.event_id])
      await pool.query(`UPDATE public.meal_logs SET hybrid_sync_state = 'PENDING' WHERE public_id = $1`, [hybridPublicId])
      await pool.query(`UPDATE public.meal_write_requests SET state = 'SYNC_PENDING' WHERE meal_public_id = $1`, [hybridPublicId])
      const concurrentClaims = await Promise.all([
        claimPendingMealSyncEvents('phase542-worker-a', 1, 30_000),
        claimPendingMealSyncEvents('phase542-worker-b', 1, 30_000),
      ])
      assert.equal(concurrentClaims.flat().length, 1, 'Concurrent workers must claim a single outbox event at most once.')
      const firstAttempt = concurrentClaims.flat()[0]!
      assert.equal(await failMealSyncEvent(firstAttempt, 'SYNTHETIC_TRANSIENT_FAILURE', true, 2), 'retry')
      await pool.query(`UPDATE public.meal_sync_outbox SET available_at = now() WHERE event_id = $1`, [hybridEvent.rows[0]!.event_id])
      const secondAttempt = await claimPendingMealSyncEvents('phase542-worker-c', 1, 30_000)
      assert.equal(secondAttempt.length, 1)
      assert.equal(secondAttempt[0]?.attemptCount, 2)
      assert.equal(await failMealSyncEvent(secondAttempt[0]!, 'SYNTHETIC_TRANSIENT_FAILURE', true, 2), 'failed')
      assert.equal(await getMealSyncState(relationalOwner.rows[0]!.user_id, hybridPublicId), 'FAILED')
      assert.equal(await retryFailedMealSyncEvent(hybridEvent.rows[0]!.event_id), true, 'Operators can safely return failed events to the retry queue.')
      await processMealSyncEvent(hybridEvent.rows[0]!.event_id)
      assert.equal(await getMealSyncState(relationalOwner.rows[0]!.user_id, hybridPublicId), 'READY')

      await pool.query(`
        UPDATE public.meal_write_requests
        SET created_at = now() - interval '31 days', expires_at = now() - interval '1 day'
        WHERE user_id = $1 AND idempotency_key = $2
      `, [relationalOwner.rows[0]!.user_id, hybridKey])
      const expiredTombstoneReplay = await apiCreateHybridMeal(userAClient, origin, hybridKey, hybridBody)
      assert.equal(expiredTombstoneReplay.status, 201, 'An expired, terminal idempotency tombstone may be reused.')
      assert.notEqual(expiredTombstoneReplay.body.meal.eventId, hybridPublicId)

      const rollbackKey = randomUUID()
      await pool.query(`
        CREATE OR REPLACE FUNCTION public.test_fail_hybrid_outbox_insert() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'synthetic outbox insertion failure'; END; $$
      `)
      await pool.query(`CREATE TRIGGER test_fail_hybrid_outbox_insert BEFORE INSERT ON public.meal_sync_outbox
        FOR EACH ROW EXECUTE FUNCTION public.test_fail_hybrid_outbox_insert()`)
      try {
        const rollbackResponse = await apiCreateHybridMeal(userAClient, origin, rollbackKey, {
          ...hybridBody, loggedAt: '2026-11-26T01:03:00+05:30', notes: 'Rollback test only',
        })
        assert.equal(rollbackResponse.status, 500)
        const rollbackCounts = await pool.query<{ meal_count: string; request_count: string }>(`
          SELECT
            (SELECT count(*) FROM public.meal_logs WHERE user_id = $1 AND logged_at = $2::timestamptz AND notes = 'Rollback test only')::text AS meal_count,
            (SELECT count(*) FROM public.meal_write_requests WHERE user_id = $1 AND idempotency_key = $3)::text AS request_count
        `, [relationalOwner.rows[0]!.user_id, '2026-11-26T01:03:00+05:30', rollbackKey])
        assert.deepEqual(rollbackCounts.rows[0], { meal_count: '0', request_count: '0' })
      } finally {
        await pool.query('DROP TRIGGER IF EXISTS test_fail_hybrid_outbox_insert ON public.meal_sync_outbox')
        await pool.query('DROP FUNCTION IF EXISTS public.test_fail_hybrid_outbox_insert()')
      }

      const unavailableKey = randomUUID()
      const originalFindOne = UnplannedMeal.findOne
      const simulatedMongoFailure = new Error('Synthetic test-only Mongo transport failure')
      simulatedMongoFailure.name = 'MongoNetworkError'
      UnplannedMeal.findOne = (() => ({
        setOptions() { return this },
        lean() { return Promise.reject(simulatedMongoFailure) },
      })) as unknown as typeof UnplannedMeal.findOne
      let pendingAfterMongoFailure: Awaited<ReturnType<typeof apiCreateHybridMeal>>
      try {
        pendingAfterMongoFailure = await apiCreateHybridMeal(userAClient, origin, unavailableKey, {
          ...hybridBody, loggedAt: '2026-11-26T02:04:00+05:30', notes: 'Synthetic retry test',
        })
      } finally {
        UnplannedMeal.findOne = originalFindOne
      }
      assert.equal(pendingAfterMongoFailure!.status, 202)
      assert.equal(pendingAfterMongoFailure!.body.code, 'SYNC_PENDING')
      assert.equal(pendingAfterMongoFailure!.body.meal.syncStatus, 'PENDING')
      const pendingPublicId = pendingAfterMongoFailure!.body.meal.eventId as string
      const pendingEvent = await pool.query<{ event_id: string; status: string; attempt_count: number }>(`
        SELECT event_id, status, attempt_count FROM public.meal_sync_outbox WHERE meal_public_id = $1
      `, [pendingPublicId])
      assert.equal(pendingEvent.rows[0]?.status, 'PENDING')
      assert.equal(pendingEvent.rows[0]?.attempt_count, 1)
      await pool.query('UPDATE public.meal_sync_outbox SET available_at = now() WHERE event_id = $1', [pendingEvent.rows[0]!.event_id])
      await processMealSyncEvent(pendingEvent.rows[0]!.event_id)
      assert.equal(await getMealSyncState(relationalOwner.rows[0]!.user_id, pendingPublicId), 'READY')

      const mealPayload = { foodId, mealType: 'LUNCH', quantity: 2, loggedAt: '2026-11-25T12:15:00+05:30', notes: 'Measured from food packaging.' }
      const invalidMeal = await apiWrite(userAClient, origin, 'post', '/api/postgres/meals', { ...mealPayload, userId: userB.id })
      assert.equal(invalidMeal.status, 400)
      const createdMeal = await apiWrite(userAClient, origin, 'post', '/api/postgres/meals', mealPayload)
      assert.equal(createdMeal.status, 201)
      const mealId = createdMeal.body.meal.id as string
      assert.equal(createdMeal.body.meal.source, 'POSTGRESQL')
      assert.equal(createdMeal.body.meal.nutrition.calories, 248)
      assert.equal(createdMeal.body.meal.nutrition.micronutrients.vitaminC_mg, 8)
      assert.equal(createdMeal.body.meal.nutrition.micronutrients.calcium_mg, null)
      assert.equal(createdMeal.body.meal.nutrition.nutritionSource.status, 'USER_ENTERED')
      const detailStart = '2026-11-25T00:00:00+05:30'
      const detailEnd = '2026-11-25T23:59:59.999+05:30'
      const nutritionDetails = await userAClient.get(`/api/postgres/nutrition-details?startDate=${encodeURIComponent(detailStart)}&endDate=${encodeURIComponent(detailEnd)}&timezone=Asia%2FKolkata`).set('Origin', origin)
      assert.equal(nutritionDetails.status, 200)
      assert.equal(nutritionDetails.body.source, 'POSTGRESQL_REGULAR_MEALS')
      assert.equal(nutritionDetails.body.mealCount, 1)
      assert.equal(nutritionDetails.body.nutrients.vitaminC_mg.total, 8)
      assert.equal(nutritionDetails.body.nutrients.vitaminC_mg.recordedMeals, 1)
      assert.equal(nutritionDetails.body.nutrients.calcium_mg.total, null)
      assert.equal(nutritionDetails.body.sourceCounts.userEntered, 1)
      const hybridSqlTotals = await pool.query<{ meal_count: string; calories_total: string | null }>(`
        SELECT count(*)::text AS meal_count,
          SUM(snapshot.calories * meal.quantity) FILTER (WHERE snapshot.calories IS NOT NULL)::text AS calories_total
        FROM public.meal_logs AS meal
        JOIN public.meal_nutrition_snapshots AS snapshot ON snapshot.meal_id = meal.meal_id
        WHERE meal.user_id = $1 AND meal.log_type = 'UNPLANNED'
          AND meal.hybrid_sync_state <> 'LEGACY_UNLINKED'
          AND meal.logged_at >= $2::timestamptz AND meal.logged_at <= $3::timestamptz
      `, [relationalOwner.rows[0]!.user_id, detailStart, detailEnd])
      assert.equal(nutritionDetails.body.hybridUnplanned.source, 'POSTGRESQL_HYBRID_UNPLANNED')
      assert.equal(nutritionDetails.body.hybridUnplanned.mealCount, Number(hybridSqlTotals.rows[0]!.meal_count))
      assert.equal(nutritionDetails.body.hybridUnplanned.nutrients.calories.total, Number(hybridSqlTotals.rows[0]!.calories_total))
      assert.equal(nutritionDetails.body.hybridUnplanned.daily[0]?.syncCounts.ready, Number(hybridSqlTotals.rows[0]!.meal_count))
      const userBDetails = await userBClient.get(`/api/postgres/nutrition-details?startDate=${encodeURIComponent(detailStart)}&endDate=${encodeURIComponent(detailEnd)}&timezone=Asia%2FKolkata`).set('Origin', origin)
      assert.equal(userBDetails.body.mealCount, 0)
      assert.equal(userBDetails.body.hybridUnplanned.mealCount, 0)
      const mappedUser = await pool.query<{ user_id: string; password_hash: string | null }>(
        'SELECT user_id, password_hash FROM public.users WHERE mongo_user_id = $1', [userA.id],
      )
      assert.equal(mappedUser.rows.length, 1)
      assert.equal(mappedUser.rows[0]?.password_hash, null, 'Mongo password hashes must not be copied to PostgreSQL.')

      const exercisePayload = { activityType: 'Evening walk', durationMin: 28, caloriesBurned: 0, loggedAt: '2026-11-25T18:30:00+05:30' }
      const invalidExercise = await apiWrite(userAClient, origin, 'post', '/api/postgres/exercise-logs', { ...exercisePayload, durationMin: -1 })
      assert.equal(invalidExercise.status, 400)
      const createdExercise = await apiWrite(userAClient, origin, 'post', '/api/postgres/exercise-logs', exercisePayload)
      assert.equal(createdExercise.status, 201)
      const exerciseId = createdExercise.body.exerciseLog.exerciseId as string
      const exerciseRange = '/api/postgres/exercise-logs?startDate=2026-11-25T00%3A00%3A00Z&endDate=2026-11-25T23%3A59%3A59Z'
      assert.equal((await userAClient.get(exerciseRange).set('Origin', origin)).body.pagination.total, 1)
      assert.equal((await userBClient.get(`/api/postgres/exercise-logs/${exerciseId}`).set('Origin', origin)).status, 404)
      assert.equal((await apiWrite(userBClient, origin, 'put', `/api/postgres/exercise-logs/${exerciseId}`, { durationMin: 40 })).status, 404)
      assert.equal((await apiWrite(userBClient, origin, 'delete', `/api/postgres/exercise-logs/${exerciseId}`)).status, 404)
      const updatedExercise = await apiWrite(userAClient, origin, 'put', `/api/postgres/exercise-logs/${exerciseId}`, { activityType: 'Brisk evening walk', durationMin: 35 })
      assert.equal(updatedExercise.status, 200)
      assert.equal(updatedExercise.body.exerciseLog.durationMin, 35)

      const metricPayload = { weightKg: 62.4, heightCm: 168.3, bodyFatPct: null, waistCm: 76.5, recordedAt: '2026-11-25T07:00:00+05:30' }
      const invalidMetric = await apiWrite(userAClient, origin, 'post', '/api/postgres/body-metrics', { ...metricPayload, weightKg: 0 })
      assert.equal(invalidMetric.status, 400)
      const createdMetric = await apiWrite(userAClient, origin, 'post', '/api/postgres/body-metrics', metricPayload)
      assert.equal(createdMetric.status, 201)
      const metricId = createdMetric.body.bodyMetric.metricId as string
      assert.equal(createdMetric.body.bodyMetric.bodyFatPct, null)
      assert.equal(createdMetric.body.bodyMetric.heightCm, 168.3)
      assert.equal((await userAClient.get('/api/postgres/body-metrics?startDate=2026-11-25T00%3A00%3A00Z&endDate=2026-11-25T23%3A59%3A59Z').set('Origin', origin)).body.pagination.total, 1)
      assert.equal((await userBClient.get(`/api/postgres/body-metrics/${metricId}`).set('Origin', origin)).status, 404)
      const updatedMetric = await apiWrite(userAClient, origin, 'put', `/api/postgres/body-metrics/${metricId}`, { weightKg: 62.1, bodyFatPct: null })
      assert.equal(updatedMetric.status, 200)
      assert.equal(updatedMetric.body.bodyMetric.weightKg, 62.1)
      assert.equal(updatedMetric.body.bodyMetric.heightCm, 168.3, 'A weight-only edit preserves the captured height snapshot.')
      assert.equal(updatedMetric.body.bodyMetric.bodyFatPct, null)

      const waterPayload = { amountMl: 475, loggedAt: '2026-11-25T09:15:00+05:30', notes: 'Synthetic integration test record.' }
      const invalidWater = await apiWrite(userAClient, origin, 'post', '/api/postgres/water-intake', { ...waterPayload, amountMl: 0 })
      assert.equal(invalidWater.status, 400)
      assert.equal((await apiWrite(userAClient, origin, 'post', '/api/postgres/water-intake', { ...waterPayload, amountMl: '475' })).status, 400)
      const missingWaterCsrf = await userAClient.post('/api/postgres/water-intake').set('Origin', origin).send(waterPayload)
      assert.equal(missingWaterCsrf.status, 403)
      const createdWater = await apiWrite(userAClient, origin, 'post', '/api/postgres/water-intake', waterPayload)
      assert.equal(createdWater.status, 201)
      assert.equal(createdWater.body.waterLog.amountMl, 475)
      assert.equal(createdWater.body.waterLog.notes, waterPayload.notes)
      const waterId = createdWater.body.waterLog.publicId as string
      const secondWater = await apiWrite(userAClient, origin, 'post', '/api/postgres/water-intake', { amountMl: 300, loggedAt: '2026-11-25T13:00:00+05:30' })
      assert.equal(secondWater.status, 201)
      const secondWaterId = secondWater.body.waterLog.publicId as string
      const waterDownSql = await readFile(resolve(migrationsDirectory, '008_water_intake_logs.down.sql'), 'utf8')
      await assert.rejects(pool.query(waterDownSql), /Cannot roll back water intake while user records exist/)
      const waterAfterGuard = await pool.query<{ record_count: string }>('SELECT count(*)::text AS record_count FROM public.water_intake_logs WHERE user_id = $1', [mappedUser.rows[0]!.user_id])
      assert.equal(waterAfterGuard.rows[0]?.record_count, '2', 'A guarded rollback must leave user water records intact.')
      const waterRange = '/api/postgres/water-intake?startDate=2026-11-25T00%3A00%3A00Z&endDate=2026-11-25T23%3A59%3A59Z'
      assert.equal((await userAClient.get('/api/postgres/water-intake?startDate=2026-11-25T00%3A00%3A00Z').set('Origin', origin)).status, 400)
      assert.equal((await userAClient.get('/api/postgres/water-intake/not-a-uuid').set('Origin', origin)).status, 400)
      const waterList = await userAClient.get(waterRange).set('Origin', origin)
      assert.equal(waterList.status, 200)
      assert.equal(waterList.body.pagination.total, 2)
      assert.equal(waterList.body.totalAmountMl, 775)
      const waterPage = await userAClient.get('/api/postgres/water-intake').query({ startDate: '2026-11-25T00:00:00Z', endDate: '2026-11-25T23:59:59Z', page: 2, limit: 1 }).set('Origin', origin)
      assert.equal(waterPage.body.waterLogs.length, 1)
      assert.equal(waterPage.body.pagination.page, 2)
      assert.equal((await userBClient.get(`/api/postgres/water-intake/${waterId}`).set('Origin', origin)).status, 404)
      assert.equal((await apiWrite(userBClient, origin, 'put', `/api/postgres/water-intake/${waterId}`, { amountMl: 600 })).status, 404)
      assert.equal((await apiWrite(userBClient, origin, 'delete', `/api/postgres/water-intake/${waterId}`)).status, 404)
      const updatedWater = await apiWrite(userAClient, origin, 'put', `/api/postgres/water-intake/${waterId}`, { amountMl: 625, notes: null })
      assert.equal(updatedWater.status, 200)
      assert.equal(updatedWater.body.waterLog.amountMl, 625)
      assert.equal(updatedWater.body.waterLog.notes, null)
      assert.equal((await apiWrite(userAClient, origin, 'delete', `/api/postgres/water-intake/${waterId}`)).status, 200)
      assert.equal((await userAClient.get(waterRange).set('Origin', origin)).body.totalAmountMl, 300)
      assert.equal((await apiWrite(userAClient, origin, 'delete', `/api/postgres/water-intake/${secondWaterId}`)).status, 200)
      assert.equal((await userAClient.get(waterRange).set('Origin', origin)).body.totalAmountMl, 0)

      const mealsBeforePlans = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM public.meal_logs WHERE user_id = $1', [mappedUser.rows[0]!.user_id])
      const mealPlanPayload = { title: 'Vegetable dosa', mealType: 'BREAKFAST', plannedFor: '2026-11-26T08:00:00+05:30', notes: 'Synthetic plan entry.' }
      assert.equal((await apiWrite(userAClient, origin, 'post', '/api/postgres/meal-plans', { ...mealPlanPayload, title: '   ' })).status, 400)
      assert.equal((await apiWrite(userAClient, origin, 'post', '/api/postgres/meal-plans', { ...mealPlanPayload, mealType: 'BRUNCH' })).status, 400)
      assert.equal((await apiWrite(userAClient, origin, 'post', '/api/postgres/meal-plans', { ...mealPlanPayload, plannedFor: 'not-a-date' })).status, 400)
      const missingMealPlanCsrf = await userAClient.post('/api/postgres/meal-plans').set('Origin', origin).send(mealPlanPayload)
      assert.equal(missingMealPlanCsrf.status, 403)
      const createdPlan = await apiWrite(userAClient, origin, 'post', '/api/postgres/meal-plans', mealPlanPayload)
      assert.equal(createdPlan.status, 201)
      assert.equal(createdPlan.body.mealPlan.title, mealPlanPayload.title)
      assert.equal(createdPlan.body.mealPlan.mealType, mealPlanPayload.mealType)
      assert.match(createdPlan.body.mealPlan.publicId, /^[0-9a-f-]{36}$/i)
      assert.equal('plannedMealId' in createdPlan.body.mealPlan, false, 'Internal relational identifiers are not exposed.')
      const planId = createdPlan.body.mealPlan.publicId as string
      const secondPlan = await apiWrite(userAClient, origin, 'post', '/api/postgres/meal-plans', { ...mealPlanPayload, title: 'Fruit and yogurt', mealType: 'SNACK', plannedFor: '2026-11-27T15:00:00+05:30' })
      assert.equal(secondPlan.status, 201)
      const planDownSql = await readFile(resolve(migrationsDirectory, '009_meal_plan_entries.down.sql'), 'utf8')
      await assert.rejects(pool.query(planDownSql), /Cannot roll back meal planning while user plan entries exist/)
      const plansAfterGuard = await pool.query<{ record_count: string }>('SELECT count(*)::text AS record_count FROM public.meal_plan_entries WHERE user_id = $1', [mappedUser.rows[0]!.user_id])
      assert.equal(plansAfterGuard.rows[0]?.record_count, '2', 'A guarded rollback must preserve planned entries.')
      const planRange = '/api/postgres/meal-plans?startDate=2026-11-25T00%3A00%3A00Z&endDate=2026-11-30T23%3A59%3A59Z'
      assert.equal((await userAClient.get('/api/postgres/meal-plans?startDate=2026-11-25T00%3A00%3A00Z').set('Origin', origin)).status, 400)
      assert.equal((await userAClient.get('/api/postgres/meal-plans/not-a-uuid').set('Origin', origin)).status, 400)
      const planList = await userAClient.get(planRange).set('Origin', origin)
      assert.equal(planList.status, 200)
      assert.equal(planList.body.pagination.total, 2)
      assert.equal((await userAClient.get('/api/postgres/meal-plans').query({ mealType: 'SNACK' }).set('Origin', origin)).body.pagination.total, 1)
      assert.equal((await userAClient.get('/api/postgres/meal-plans').query({ startDate: '2026-11-25T00:00:00Z', endDate: '2027-03-01T00:00:00Z' }).set('Origin', origin)).status, 400)
      assert.equal((await userBClient.get(`/api/postgres/meal-plans/${planId}`).set('Origin', origin)).status, 404)
      assert.equal((await apiWrite(userBClient, origin, 'put', `/api/postgres/meal-plans/${planId}`, { title: 'Other owner' })).status, 404)
      assert.equal((await apiWrite(userBClient, origin, 'delete', `/api/postgres/meal-plans/${planId}`)).status, 404)
      const updatedPlan = await apiWrite(userAClient, origin, 'put', `/api/postgres/meal-plans/${planId}`, { title: 'Spinach dosa', notes: null })
      assert.equal(updatedPlan.status, 200)
      assert.equal(updatedPlan.body.mealPlan.title, 'Spinach dosa')
      assert.equal(updatedPlan.body.mealPlan.notes, null)
      assert.equal((await apiWrite(userAClient, origin, 'delete', `/api/postgres/meal-plans/${planId}`)).status, 200)
      assert.equal((await apiWrite(userAClient, origin, 'delete', `/api/postgres/meal-plans/${secondPlan.body.mealPlan.publicId}`)).status, 200)
      assert.equal((await userAClient.get(planRange).set('Origin', origin)).body.pagination.total, 0)
      const mealsAfterPlans = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM public.meal_logs WHERE user_id = $1', [mappedUser.rows[0]!.user_id])
      assert.deepEqual(mealsAfterPlans.rows[0], mealsBeforePlans.rows[0], 'Planning entries do not create logged meals or alter nutrition records.')

      const patternPayload = { weekStart: '2026-11-23', patternType: 'Recorded evening cue', description: 'Synthetic test observation entered with source evidence; not an inferred insight.', evidenceCount: 3, confidence: 0.75, keyNutrientGap: null }
      const invalidPattern = await apiWrite(userAClient, origin, 'post', '/api/postgres/hunger-patterns', { ...patternPayload, confidence: 1.2 })
      assert.equal(invalidPattern.status, 400)
      const createdPattern = await apiWrite(userAClient, origin, 'post', '/api/postgres/hunger-patterns', patternPayload)
      assert.equal(createdPattern.status, 201)
      assert.equal(createdPattern.body.pattern.weekStart, patternPayload.weekStart, 'Date-only fields must remain ISO date keys in API responses.')
      const patternId = createdPattern.body.pattern.patternId as string
      assert.equal((await userAClient.get('/api/postgres/hunger-patterns?startDate=2026-11-23&endDate=2026-11-29').set('Origin', origin)).body.pagination.total, 1)
      assert.equal((await userBClient.get(`/api/postgres/hunger-patterns/${patternId}`).set('Origin', origin)).status, 404)
      const updatedPattern = await apiWrite(userAClient, origin, 'put', `/api/postgres/hunger-patterns/${patternId}`, { evidenceCount: 4, description: 'Updated test observation with four supporting entries.' })
      assert.equal(updatedPattern.status, 200)
      assert.equal(updatedPattern.body.pattern.evidenceCount, 4)

      const alertOwnerId = mappedUser.rows[0]!.user_id
      const alertInserted = await pool.query<{ alert_id: string }>(
        `INSERT INTO public.nutrient_alerts (user_id, nutrient, window_days, avg_value, target_value, severity)
         VALUES ($1, 'PROTEIN', 5, 40, 60, 'LOW') RETURNING alert_id`, [alertOwnerId],
      )
      const alertId = alertInserted.rows[0]!.alert_id
      const alertList = await userAClient.get('/api/postgres/nutrient-alerts?nutrient=PROTEIN&status=ACTIVE').set('Origin', origin)
      assert.equal(alertList.status, 200)
      assert.ok(alertList.body.alerts.some((alert: { alertId: string; explanation: string }) => alert.alertId === alertId && alert.explanation.includes('not a health diagnosis')))
      assert.equal((await apiWrite(userBClient, origin, 'patch', `/api/postgres/nutrient-alerts/${alertId}`, { status: 'ACKNOWLEDGED' })).status, 404)
      const acknowledged = await apiWrite(userAClient, origin, 'patch', `/api/postgres/nutrient-alerts/${alertId}`, { status: 'ACKNOWLEDGED' })
      assert.equal(acknowledged.status, 200)
      assert.equal(acknowledged.body.alert.status, 'ACKNOWLEDGED')

      assert.equal((await apiWrite(userBClient, origin, 'delete', `/api/postgres/body-metrics/${metricId}`)).status, 404)
      assert.equal((await apiWrite(userAClient, origin, 'delete', `/api/postgres/body-metrics/${metricId}`)).status, 200)
      assert.equal((await apiWrite(userAClient, origin, 'delete', `/api/postgres/exercise-logs/${exerciseId}`)).status, 200)
      assert.equal((await apiWrite(userAClient, origin, 'delete', `/api/postgres/hunger-patterns/${patternId}`)).status, 200)
      const list = await userAClient.get('/api/postgres/meals?date=2026-11-25&search=Phase%205.2').set('Origin', origin)
      assert.equal(list.status, 200)
      assert.equal(list.body.pagination.total, 1)
      const foreignRead = await userBClient.get(`/api/postgres/meals/${mealId}`).set('Origin', origin)
      assert.equal(foreignRead.status, 404)
      const foreignFoodMeal = await apiWrite(userBClient, origin, 'post', '/api/postgres/meals', mealPayload)
      assert.equal(foreignFoodMeal.status, 404)
      const foreignUpdate = await apiWrite(userBClient, origin, 'put', `/api/postgres/meals/${mealId}`, mealPayload)
      assert.equal(foreignUpdate.status, 404)
      const foreignDelete = await apiWrite(userBClient, origin, 'delete', `/api/postgres/meals/${mealId}`)
      assert.equal(foreignDelete.status, 404)
      const referencedFoodUpdate = await apiWrite(userAClient, origin, 'put', `/api/postgres/food-items/${foodId}`, { calories: 125 })
      assert.equal(referencedFoodUpdate.status, 409)
      const referencedFoodDelete = await apiWrite(userAClient, origin, 'delete', `/api/postgres/food-items/${foodId}`)
      assert.equal(referencedFoodDelete.status, 409, JSON.stringify(referencedFoodDelete.body))
      const updatedMeal = await apiWrite(userAClient, origin, 'put', `/api/postgres/meals/${mealId}`, { ...mealPayload, quantity: 1.5 })
      assert.equal(updatedMeal.status, 200)
      assert.equal(updatedMeal.body.meal.nutrition.calories, 186)
      const mongoMealSummary = await userAClient.get('/api/meals/summary?date=2026-11-25').set('Origin', origin)
      assert.equal(mongoMealSummary.status, 200)
      assert.equal(mongoMealSummary.body.summary.mealCount, 0, 'Legacy Mongo meal summaries must not silently include PostgreSQL records.')
      assert.equal(mongoMealSummary.body.summary.goals.calories, 2100)
      const dashboard = await userAClient.get('/api/analytics/dashboard?date=2026-11-25&timezone=Asia%2FKolkata').set('Origin', origin)
      assert.equal(dashboard.status, 200)
      assert.equal(dashboard.body.summary.goals.calories, 2100)
      assert.deepEqual(dashboard.body.dataSources, { meals: 'MONGODB', nutritionGoals: 'POSTGRESQL' })
      const goalList = await userAClient.get('/api/postgres/health-goals').set('Origin', origin)
      assert.equal(goalList.status, 200)
      assert.equal(goalList.body.healthGoals.length, 1)
      const deletedMeal = await apiWrite(userAClient, origin, 'delete', `/api/postgres/meals/${mealId}`)
      assert.equal(deletedMeal.status, 200)
      const deletedFood = await apiWrite(userAClient, origin, 'delete', `/api/postgres/food-items/${hybridFoodRowId}`)
      assert.equal(deletedFood.status, 409, 'A linked hybrid meal must keep its catalog food item in use.')
      const deletedGoal = await apiWrite(userAClient, origin, 'delete', '/api/postgres/health-goals/current')
      assert.equal(deletedGoal.status, 200)
      assert.equal(deletedGoal.body.deleted, true)

      const nonAdminCatalog = await userBClient.get('/api/admin/food-items').set('Origin', origin)
      assert.equal(nonAdminCatalog.status, 403)
      await User.updateOne({ _id: userA.id }, { $set: { role: 'admin' } })
      const nonAdminLogin = await apiWrite(userBClient, origin, 'post', '/api/auth/admin-login', {
        email: userB.email, password: testPassword,
      })
      assert.equal(nonAdminLogin.status, 403)
      const adminClient = request.agent(app)
      const adminLogin = await apiWrite(adminClient, origin, 'post', '/api/auth/admin-login', {
        email: userA.email, password: testPassword,
      })
      assert.equal(adminLogin.status, 200)
      assert.equal(adminLogin.body.user.role, 'admin')
      const restoredAdminSession = await adminClient.get('/api/auth/me').set('Origin', origin)
      assert.equal(restoredAdminSession.status, 200)
      assert.equal(restoredAdminSession.body.user.role, 'admin')

      const adminDashboard = await adminClient.get('/api/admin/dashboard').set('Origin', origin)
      assert.equal(adminDashboard.status, 200)
      assert.equal(adminDashboard.body.dashboard.totals.registeredUsers, await User.countDocuments())
      const catalogCount = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM public.food_items')
      assert.equal(adminDashboard.body.dashboard.foodCatalog.totalItems, Number(catalogCount.rows[0]?.count))
      const adminHealth = await adminClient.get('/api/admin/system/health').set('Origin', origin)
      assert.equal(adminHealth.status, 200)

      const adminFood = {
        name: `Admin fixture ${randomUUID()}`,
        category: 'AUDIT', servingLabel: 'test serving', servingG: 100,
        calories: 100, proteinG: 8, carbsG: 12, fatG: 3, fiberG: 2, sugarG: 1, sodiumMg: 20,
      }
      const invalidAdminFood = await apiWrite(adminClient, origin, 'post', '/api/admin/food-items', { ...adminFood, calories: -1 })
      assert.equal(invalidAdminFood.status, 400)
      const createdAdminFood = await apiWrite(adminClient, origin, 'post', '/api/admin/food-items', adminFood)
      assert.equal(createdAdminFood.status, 201)
      const adminFoodPublicId = createdAdminFood.body.foodItem.publicId as string
      const adminFoodSearch = await adminClient.get(`/api/admin/food-items?search=${encodeURIComponent(adminFood.name)}`).set('Origin', origin)
      assert.equal(adminFoodSearch.status, 200)
      assert.equal(adminFoodSearch.body.pagination.total, 1)
      assert.equal(adminFoodSearch.body.foodItems[0].publicId, adminFoodPublicId)

      const updatedAdminFood = await apiWrite(adminClient, origin, 'patch', `/api/admin/food-items/${adminFoodPublicId}`, { category: 'AUDIT_UPDATED' })
      assert.equal(updatedAdminFood.status, 200)
      const persistedAdminFood = await pool.query<{ category: string }>(
        'SELECT category FROM public.food_items WHERE public_id = $1', [adminFoodPublicId.slice('food_'.length)],
      )
      assert.equal(persistedAdminFood.rows[0]?.category, 'AUDIT_UPDATED')
      for (const action of ['food_item.created', 'food_item.updated']) {
        const log = await AdminActivity.findOne({ actorUserId: userA.id, action, resourceId: adminFoodPublicId }).lean()
        assert.ok(log, `Missing persisted admin activity ${action}`)
        assert.ok(log.createdAt instanceof Date)
      }
      const deletedAdminFood = await apiWrite(adminClient, origin, 'delete', `/api/admin/food-items/${adminFoodPublicId}`)
      assert.equal(deletedAdminFood.status, 200)
      assert.equal((await pool.query('SELECT 1 FROM public.food_items WHERE public_id = $1', [adminFoodPublicId.slice('food_'.length)])).rowCount, 0)
      assert.ok(await AdminActivity.findOne({ actorUserId: userA.id, action: 'food_item.deleted', resourceId: adminFoodPublicId }))
      const adminActivity = await adminClient.get('/api/admin/activity-logs?page=1&limit=100').set('Origin', origin)
      assert.equal(adminActivity.status, 200)
      for (const action of ['food_item.created', 'food_item.updated', 'food_item.deleted', 'system.health_viewed']) {
        assert.ok(adminActivity.body.activity.some((entry: { action: string; resourceId: string }) => entry.action === action && (action === 'system.health_viewed' || entry.resourceId === adminFoodPublicId)))
      }
    })

    await assert.rejects(
      pool.query(`INSERT INTO public.health_goals (user_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date) VALUES (-9000001, 'MAINTAIN', 2000, 80, 200, 60, 25, CURRENT_DATE)`),
      (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23503'),
    )
    await assert.rejects(
      pool.query(`INSERT INTO public.users (full_name, email, password_hash) VALUES (NULL, 'required-field@example.test', 'test-hash-not-a-credential')`),
      (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23502'),
    )

    const user = await pool.query<{ user_id: string }>(`
      INSERT INTO public.users (full_name, email, password_hash, created_at)
      VALUES ('WELLORA PostgreSQL Test', 'wellora-postgres-integration@example.test', 'test-hash-not-a-credential', now() - interval '10 days')
      RETURNING user_id
    `)
    const userId = user.rows[0]!.user_id
    await pool.query(`
      INSERT INTO public.health_goals (user_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date)
      VALUES ($1, 'MAINTAIN', 1000, 30, 40, 10, 3, CURRENT_DATE - 10)
    `, [userId])
    const regularFood = await pool.query<{ food_id: string }>(`
      INSERT INTO public.food_items (name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg)
      VALUES ('Regular test meal', 'TEST', 'one serving', 100, 100, 3, 10, 2, 1, 4, 50)
      RETURNING food_id
    `)
    const unplannedFood = await pool.query<{ food_id: string }>(`
      INSERT INTO public.food_items (name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg)
      VALUES ('Unplanned test meal', 'TEST', 'one serving', 100, 150, 4, 20, 3, 2, 5, 60)
      RETURNING food_id
    `)
    const regularFoodId = regularFood.rows[0]!.food_id
    const unplannedFoodId = unplannedFood.rows[0]!.food_id

    await assert.rejects(
      pool.query(`INSERT INTO public.meal_logs (user_id, food_id, meal_type, log_type, quantity, logged_at) VALUES ($1, -9000002, 'LUNCH', 'REGULAR', 1, now())`, [userId]),
      (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23503'),
    )
    await assert.rejects(
      pool.query(`INSERT INTO public.meal_logs (user_id, food_id, log_type, quantity, logged_at) VALUES ($1, $2, 'REGULAR', 1, now())`, [userId, regularFoodId]),
      (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23502'),
    )

    await assert.rejects(
      pool.query(`INSERT INTO public.meal_logs (user_id, food_id, meal_type, log_type, quantity, logged_at) VALUES ($1, $2, 'LUNCH', 'REGULAR', 0, now())`, [userId, regularFoodId]),
      (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23514'),
    )
    await assert.rejects(
      pool.query(`INSERT INTO public.meal_logs (user_id, food_id, meal_type, log_type, quantity, logged_at, eating_cue) VALUES ($1, $2, 'LUNCH', 'REGULAR', 1, now(), 'CRAVING')`, [userId, regularFoodId]),
      (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23514'),
    )

    await pool.query(`
      INSERT INTO public.meal_logs (user_id, food_id, meal_type, log_type, quantity, logged_at, eating_cue, hybrid_sync_state)
      VALUES ($1, $2, 'BREAKFAST', 'REGULAR', 1, now(), NULL, 'NOT_APPLICABLE'),
             ($1, $3, 'SNACK', 'UNPLANNED', 2, now(), 'CRAVING', 'LEGACY_UNLINKED')
    `, [userId, regularFoodId, unplannedFoodId])
    const daily = await pool.query<{
      calories_total: string
      protein_g_total: string
      carbs_g_total: string
      fat_g_total: string
      fiber_g_total: string
      days_in_window: string
      calories_5day_avg: number
    }>(`
      SELECT daily.calories_total::text, daily.protein_g_total::text, daily.carbs_g_total::text,
        daily.fat_g_total::text, daily.fiber_g_total::text, rolling.days_in_window::text,
        rolling.calories_5day_avg::float8 AS calories_5day_avg
      FROM public.vw_daily_nutrients AS daily
      JOIN public.vw_rolling_5day AS rolling USING (user_id, day)
      WHERE daily.user_id = $1 AND daily.day = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
    `, [userId])
    assert.equal(daily.rows[0]?.calories_total, '400.00')
    assert.equal(daily.rows[0]?.protein_g_total, '11.00')
    assert.equal(daily.rows[0]?.carbs_g_total, '50.00')
    assert.equal(daily.rows[0]?.fat_g_total, '8.00')
    assert.equal(daily.rows[0]?.fiber_g_total, '5.00')
    assert.ok(Number(daily.rows[0]?.days_in_window) >= 5)
    assert.equal(daily.rows[0]?.calories_5day_avg, 80)

    const weekly = await pool.query<{ regular_meal_count: number; avg_calories_per_meal: number }>(`
      SELECT regular_meal_count::int, avg_calories_per_meal::float8
      FROM public.vw_weekly_baseline
      WHERE user_id = $1 AND week_start = date_trunc('week', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
    `, [userId])
    assert.equal(weekly.rows[0]?.regular_meal_count, 1)
    assert.equal(weekly.rows[0]?.avg_calories_per_meal, 100)

    const comparison = await pool.query<{ regular_meal_count: number; unplanned_meal_count: number; regular_avg_calories: number; unplanned_avg_calories: number }>(`
      SELECT regular_meal_count::int, unplanned_meal_count::int,
        regular_avg_calories::float8, unplanned_avg_calories::float8
      FROM public.vw_unplanned_vs_baseline
      WHERE user_id = $1 AND week_start = date_trunc('week', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
    `, [userId])
    assert.equal(comparison.rows[0]?.regular_meal_count, 1)
    assert.equal(comparison.rows[0]?.unplanned_meal_count, 1)
    assert.equal(comparison.rows[0]?.regular_avg_calories, 100)
    assert.equal(comparison.rows[0]?.unplanned_avg_calories, 300)

    const alerts = await pool.query<{ nutrient: string; severity: string; window_days: number; calculated_for: string | null }>(`
      SELECT nutrient, severity, window_days, calculated_for::text
      FROM public.nutrient_alerts
      WHERE user_id = $1
      ORDER BY nutrient
    `, [userId])
    const databaseUtcDate = await pool.query<{ today: string }>(`SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date::text AS today`)
    assert.equal(alerts.rows.length, 5, 'The insert trigger should create one alert per nutrient and avoid duplicate alerts for a day.')
    assert.ok(alerts.rows.every((alert) => alert.severity === 'LOW' && alert.window_days === 5 && alert.calculated_for === databaseUtcDate.rows[0]?.today))

    const caloriesAlertBeforeEdit = await pool.query<{ alert_id: string; avg_value: string }>(`
      SELECT alert_id, avg_value::text FROM public.nutrient_alerts
      WHERE user_id = $1 AND nutrient = 'CALORIES' AND status = 'ACTIVE' AND calculated_for = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
    `, [userId])
    assert.equal(caloriesAlertBeforeEdit.rows.length, 1)
    await pool.query(`UPDATE public.meal_logs SET quantity = 1 WHERE user_id = $1 AND log_type = 'UNPLANNED'`, [userId])
    const caloriesAlertAfterEdit = await pool.query<{ alert_id: string; avg_value: string }>(`
      SELECT alert_id, avg_value::text FROM public.nutrient_alerts
      WHERE user_id = $1 AND nutrient = 'CALORIES' AND status = 'ACTIVE' AND calculated_for = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
    `, [userId])
    assert.equal(caloriesAlertAfterEdit.rows.length, 1, 'Editing a meal updates the existing alert without creating a duplicate.')
    assert.equal(caloriesAlertAfterEdit.rows[0]?.alert_id, caloriesAlertBeforeEdit.rows[0]?.alert_id)
    assert.equal(caloriesAlertAfterEdit.rows[0]?.avg_value, '50.00')

    await pool.query(`DELETE FROM public.meal_logs WHERE user_id = $1 AND log_type = 'UNPLANNED'`, [userId])
    const caloriesAlertAfterDelete = await pool.query<{ avg_value: string }>(`
      SELECT avg_value::text FROM public.nutrient_alerts
      WHERE user_id = $1 AND nutrient = 'CALORIES' AND status = 'ACTIVE' AND calculated_for = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
    `, [userId])
    assert.equal(caloriesAlertAfterDelete.rows[0]?.avg_value, '20.00', 'Deleting a meal recalculates the rolling average.')

    await pool.query(`UPDATE public.health_goals SET daily_calories = 15 WHERE user_id = $1`, [userId])
    const alertAfterGoalChange = await pool.query<{ alert_id: string; severity: string; target_value: string; status: string }>(`
      SELECT alert_id, severity, target_value::text, status FROM public.nutrient_alerts
      WHERE user_id = $1 AND nutrient = 'CALORIES' AND calculated_for = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AND status = 'ACTIVE'
    `, [userId])
    assert.equal(alertAfterGoalChange.rows.length, 1)
    assert.equal(alertAfterGoalChange.rows[0]?.severity, 'HIGH')
    assert.equal(alertAfterGoalChange.rows[0]?.target_value, '15.00')
    assert.equal(alertAfterGoalChange.rows[0]?.status, 'ACTIVE')

    await pool.query(`UPDATE public.health_goals SET daily_calories = 20 WHERE user_id = $1`, [userId])
    const resolvedAfterMatchingGoal = await pool.query<{ status: string }>(`
      SELECT status FROM public.nutrient_alerts
      WHERE user_id = $1 AND nutrient = 'CALORIES' AND calculated_for = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
    `, [userId])
    assert.equal(resolvedAfterMatchingGoal.rows[0]?.status, 'RESOLVED', 'A matching goal resolves the active alert without deleting its history.')

    await pool.query(`UPDATE public.health_goals SET daily_calories = 15 WHERE user_id = $1`, [userId])
    const reopenedAfterGoalChange = await pool.query<{ alert_id: string; avg_value: string }>(`
      SELECT alert_id, avg_value::text FROM public.nutrient_alerts
      WHERE user_id = $1 AND nutrient = 'CALORIES' AND calculated_for = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AND status = 'ACTIVE'
    `, [userId])
    assert.equal(reopenedAfterGoalChange.rows.length, 1, 'A later goal change can create a current alert while retaining resolved history.')
    assert.notEqual(reopenedAfterGoalChange.rows[0]?.alert_id, caloriesAlertBeforeEdit.rows[0]?.alert_id)

    await pool.query(`UPDATE public.nutrient_alerts SET status = 'ACKNOWLEDGED' WHERE alert_id = $1`, [reopenedAfterGoalChange.rows[0]!.alert_id])
    await pool.query(`UPDATE public.meal_logs SET quantity = 2 WHERE user_id = $1 AND log_type = 'REGULAR'`, [userId])
    const acknowledgedAfterMealChange = await pool.query<{ alert_id: string; avg_value: string; status: string }>(`
      SELECT alert_id, avg_value::text, status FROM public.nutrient_alerts
      WHERE user_id = $1 AND nutrient = 'CALORIES' AND calculated_for = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
        AND status IN ('ACTIVE', 'ACKNOWLEDGED')
    `, [userId])
    assert.equal(acknowledgedAfterMealChange.rows.length, 1, 'Meal recalculation does not create a duplicate when the matching alert was acknowledged.')
    assert.equal(acknowledgedAfterMealChange.rows[0]?.alert_id, reopenedAfterGoalChange.rows[0]?.alert_id)
    assert.equal(acknowledgedAfterMealChange.rows[0]?.avg_value, '40.00')
    assert.equal(acknowledgedAfterMealChange.rows[0]?.status, 'ACKNOWLEDGED')
    await assert.rejects(
      pool.query(`UPDATE public.food_items SET calories = calories + 1 WHERE food_id = $1`, [regularFoodId]),
      (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23514'),
    )

    const checksum = await pool.query<{ checksum: string }>(`
      SELECT checksum FROM public.wellora_schema_migrations WHERE migration_name = '001_relational_core'
    `)
    assert.ok(checksum.rows[0]?.checksum)
    await pool.query(`UPDATE public.wellora_schema_migrations SET checksum = $1 WHERE migration_name = '001_relational_core'`, ['0'.repeat(64)])
    try {
      await assert.rejects(applyPendingMigrations(pool, migrationsDirectory), /has changed/)
    } finally {
      await pool.query(`UPDATE public.wellora_schema_migrations SET checksum = $1 WHERE migration_name = '001_relational_core'`, [checksum.rows[0]!.checksum])
    }

    await pool.query('DELETE FROM public.users WHERE user_id = $1', [userId])
    await pool.query('DELETE FROM public.food_items WHERE food_id = ANY($1::bigint[])', [[regularFoodId, unplannedFoodId]])

    // Verify user deletion via usersRepository succeeds after Migration 013 retired public.recommendations.
    const deletableMongoId = randomUUID().replaceAll('-', '').slice(0, 24)
    const deletableEmail = `delete-after-013-${deletableMongoId}@example.test`
    await pool.query(
      `INSERT INTO public.users (full_name, email, mongo_user_id) VALUES ('Delete after 013', $1, $2)`,
      [deletableEmail, deletableMongoId],
    )
    await connectToPostgres({
      host: testValues.POSTGRES_TEST_HOST!,
      port: Number(testValues.POSTGRES_TEST_PORT),
      database,
      user: testValues.POSTGRES_TEST_USER!,
      password: testValues.POSTGRES_TEST_PASSWORD!,
      ssl: false,
      poolMax: 2,
      connectionTimeoutMillis: 2_000,
      idleTimeoutMillis: 1_000,
    })
    try {
      await deleteRelationalUserByMongoIdentity(deletableMongoId, deletableEmail)
    } finally {
      await closePostgresPool()
    }
    assert.equal((await pool.query('SELECT 1 FROM public.users WHERE mongo_user_id = $1', [deletableMongoId])).rowCount, 0)

    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '013_retire_unused_tables')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '012_smart_meal_group_lifecycle')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '011_smart_meal_logger')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '010_health_onboarding_and_weight_checkins')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '009_meal_plan_entries')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '008_water_intake_logs')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '007_recalculate_nutrient_alerts')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '006_nutrition_detail_and_height_snapshots')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '005_hybrid_unplanned_outbox')
    const legacyUser = await pool.query<{ user_id: string }>(`
      INSERT INTO public.users (full_name, email, password_hash)
      VALUES ('Legacy migration fixture', 'legacy-unplanned-migration@example.test', 'synthetic-only')
      RETURNING user_id
    `)
    const legacyFood = await pool.query<{ food_id: string }>(`
      INSERT INTO public.food_items (name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg)
      VALUES ('Legacy migration fixture food', 'TEST', 'one serving', 100, 10, 1, 1, 1, 1, 1, 1)
      RETURNING food_id
    `)
    await pool.query(`
      INSERT INTO public.meal_logs (user_id, food_id, meal_type, log_type, quantity, logged_at, eating_cue)
      VALUES ($1, $2, 'SNACK', 'UNPLANNED', 1, now(), 'CRAVING')
    `, [legacyUser.rows[0]!.user_id, legacyFood.rows[0]!.food_id])
    assert.deepEqual(await applyPendingMigrations(pool, migrationsDirectory), [
      '005_hybrid_unplanned_outbox', '006_nutrition_detail_and_height_snapshots', '007_recalculate_nutrient_alerts',
      '008_water_intake_logs', '009_meal_plan_entries', '010_health_onboarding_and_weight_checkins', '011_smart_meal_logger', '012_smart_meal_group_lifecycle', '013_retire_unused_tables',
    ])
    const legacyState = await pool.query<{ hybrid_sync_state: string; public_id: string }>(`
      SELECT hybrid_sync_state, public_id FROM public.meal_logs
      WHERE user_id = $1 AND log_type = 'UNPLANNED'
    `, [legacyUser.rows[0]!.user_id])
    assert.equal(legacyState.rows[0]?.hybrid_sync_state, 'LEGACY_UNLINKED')
    assert.ok(legacyState.rows[0]?.public_id)
    await pool.query('DELETE FROM public.users WHERE user_id = $1', [legacyUser.rows[0]!.user_id])
    await pool.query('DELETE FROM public.food_items WHERE food_id = $1', [legacyFood.rows[0]!.food_id])
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '013_retire_unused_tables')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '012_smart_meal_group_lifecycle')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '011_smart_meal_logger')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '010_health_onboarding_and_weight_checkins')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '009_meal_plan_entries')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '008_water_intake_logs')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '007_recalculate_nutrient_alerts')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '006_nutrition_detail_and_height_snapshots')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '005_hybrid_unplanned_outbox')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '004_user_owned_food_catalog')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '003_postgres_application_integration')
    const afterRollback = await getMigrationStatus(pool, migrationsDirectory)
    assert.equal(afterRollback.migrations.find((migration) => migration.name.startsWith('003_'))?.state, 'pending')
    const snapshotTableAfterRollback = await pool.query<{ table_name: string | null }>("SELECT to_regclass('public.meal_nutrition_snapshots')::text AS table_name")
    assert.equal(snapshotTableAfterRollback.rows[0]?.table_name, null)
    assert.deepEqual(await applyPendingMigrations(pool, migrationsDirectory), [
      '003_postgres_application_integration', '004_user_owned_food_catalog', '005_hybrid_unplanned_outbox',
      '006_nutrition_detail_and_height_snapshots', '007_recalculate_nutrient_alerts',
      '008_water_intake_logs', '009_meal_plan_entries', '010_health_onboarding_and_weight_checkins', '011_smart_meal_logger', '012_smart_meal_group_lifecycle', '013_retire_unused_tables',
    ])
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '013_retire_unused_tables')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '012_smart_meal_group_lifecycle')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '011_smart_meal_logger')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '010_health_onboarding_and_weight_checkins')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '009_meal_plan_entries')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '008_water_intake_logs')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '007_recalculate_nutrient_alerts')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '006_nutrition_detail_and_height_snapshots')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '005_hybrid_unplanned_outbox')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '004_user_owned_food_catalog')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '003_postgres_application_integration')
    assert.equal(await rollbackLastMigration(pool, migrationsDirectory), '002_analytics_views_and_alert_trigger')
    const viewsAfterRollback = await pool.query<{ table_name: string }>(`
      SELECT table_name FROM information_schema.views WHERE table_schema = 'public'
    `)
    assert.deepEqual(viewsAfterRollback.rows, [])
    assert.deepEqual(await applyPendingMigrations(pool, migrationsDirectory), [
      '002_analytics_views_and_alert_trigger', '003_postgres_application_integration',
      '004_user_owned_food_catalog', '005_hybrid_unplanned_outbox', '006_nutrition_detail_and_height_snapshots',
      '007_recalculate_nutrient_alerts', '008_water_intake_logs', '009_meal_plan_entries',
      '010_health_onboarding_and_weight_checkins', '011_smart_meal_logger', '012_smart_meal_group_lifecycle', '013_retire_unused_tables',
    ])
    const reappliedStatus = await getMigrationStatus(pool, migrationsDirectory)
    assert.ok(reappliedStatus.migrations.every((migration) => migration.state === 'applied'))
  })
}
