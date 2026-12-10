import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { Pool } from 'pg'
import mongoose from 'mongoose'
import request from 'supertest'
import { loadConfig } from './app/config/env.js'
import { createApp } from './app/app.js'
import { applyPendingMigrations } from './app/database/migrations.js'
import { closePostgresPool, connectToPostgres, getPostgresPool } from './app/database/postgres.js'
import { connectToMongo, disconnectFromMongo } from './app/database/mongo.js'

const baseConfig = loadConfig()
if (!baseConfig.openRouterApiKey) throw new Error('OPENROUTER_API_KEY is not configured.')
if (!baseConfig.postgres) throw new Error('PostgreSQL is not configured.')
const token = randomUUID().replaceAll('-', '').slice(0, 12)
const testDatabase = `wellora_openrouter_live_${token}_test`
const mongoDatabase = `wellora_openrouter_live_${token}_test`
const testConfig = {
  ...baseConfig,
  mongoDatabase,
  openRouterModel: 'nvidia/nemotron-3.5-super-vl:free',
  postgres: { ...baseConfig.postgres, database: testDatabase },
}
const adminPool = new Pool({ ...baseConfig.postgres, database: 'postgres', max: 1, application_name: 'wellora-openrouter-isolated-test' })
let createdDatabase = false
let connectedMongo = false
let connectedPostgres = false
let completion: unknown

try {
  const identity = await adminPool.query<{ current_database: string }>('SELECT current_database()')
  if (identity.rows[0]?.current_database !== 'postgres') throw new Error('Maintenance connection guard failed.')
  await adminPool.query(`CREATE DATABASE "${testDatabase}"`)
  createdDatabase = true
  await connectToMongo(testConfig)
  connectedMongo = true
  await connectToPostgres(testConfig.postgres)
  connectedPostgres = true
  await applyPendingMigrations(getPostgresPool(), resolve(process.cwd(), '../database/migrations'))

  const app = createApp(testConfig)
  const client = request.agent(app)
  const origin = testConfig.frontendOrigin
  const csrf = await client.get('/api/auth/csrf').set('Origin', origin)
  if (csrf.status !== 200) throw new Error(`CSRF setup failed with HTTP ${csrf.status}.`)
  const password = 'Isolated-Live-Test-Only-9a1!'
  const signup = await client.post('/api/auth/register').set('Origin', origin).set('X-CSRF-Token', csrf.body.csrfToken).send({
    fullName: 'OpenRouter Synthetic Test',
    email: `openrouter-${token}@example.test`,
    password,
    confirmPassword: password,
  })
  if (signup.status !== 201) throw new Error(`Isolated signup failed with HTTP ${signup.status}.`)
  const loginCsrf = await client.get('/api/auth/csrf').set('Origin', origin)
  const login = await client.post('/api/auth/login').set('Origin', origin).set('X-CSRF-Token', loginCsrf.body.csrfToken).send({
    email: `openrouter-${token}@example.test`, password,
  })
  if (login.status !== 200) throw new Error(`Isolated login failed with HTTP ${login.status}.`)
  const analysisCsrf = await client.get('/api/auth/csrf').set('Origin', origin)
  const startedAt = Date.now()
  const response = await client.post('/api/meals/analyze-nutrition')
    .set('Origin', origin)
    .set('X-CSRF-Token', analysisCsrf.body.csrfToken)
    .set('Idempotency-Key', randomUUID())
    .send({ foodName: 'plain rolled oats', serving: { quantity: 40, unit: 'g' }, preparationMethod: 'dry, uncooked', ingredients: ['rolled oats'] })
  const elapsedMs = Date.now() - startedAt
  const payload = response.body as { status?: string; source?: string; nutrition?: Record<string, unknown>; error?: { code?: string } }
  completion = {
    httpStatus: response.status,
    resultStatus: payload.status ?? null,
    source: payload.source ?? null,
    errorCode: payload.error?.code ?? null,
    nutrientFieldCount: payload.nutrition ? Object.keys(payload.nutrition).length : null,
    nullableMicronutrientsPreserved: payload.nutrition ? ['vitaminA', 'vitaminC', 'vitaminD', 'vitaminE', 'vitaminB12', 'folate'].every((key) => key in payload.nutrition!) : null,
    durationMs: elapsedMs,
    model: testConfig.openRouterModel,
  }
} catch (error) {
  completion = { setupOrRequestError: error instanceof Error ? error.message : 'Unknown error' }
} finally {
  if (connectedMongo) {
    if (mongoose.connection.name !== mongoDatabase || !/^wellora_openrouter_live_[a-f0-9]{12}_test$/.test(mongoDatabase)) {
      completion = { ...(completion as object), mongoCleanupGuardFailed: true }
    } else {
      await mongoose.connection.db?.dropDatabase()
    }
    await disconnectFromMongo().catch(() => undefined)
  }
  if (connectedPostgres) await closePostgresPool().catch(() => undefined)
  if (createdDatabase) {
    const identity = await adminPool.query<{ current_database: string }>('SELECT current_database()')
    if (identity.rows[0]?.current_database !== 'postgres' || !/^wellora_openrouter_live_[a-f0-9]{12}_test$/.test(testDatabase)) {
      completion = { ...(completion as object), postgresCleanupGuardFailed: true }
    } else {
      await adminPool.query(`DROP DATABASE "${testDatabase}"`)
    }
  }
  await adminPool.end()
}

process.stdout.write(`${JSON.stringify(completion)}\n`)
