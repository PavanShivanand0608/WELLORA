import assert from 'node:assert/strict'
import { test } from 'node:test'
import { closePostgresPool, connectToPostgres } from '../app/database/postgres.js'
import type { PostgresConfig } from '../app/config/env.js'

const unreachablePostgres: PostgresConfig = {
  host: '127.0.0.1',
  port: 1,
  database: 'wellora_test',
  user: 'wellora_test',
  password: 'test-only-not-a-credential',
  ssl: false,
  poolMax: 1,
  connectionTimeoutMillis: 300,
  idleTimeoutMillis: 1_000,
}

test('PostgreSQL connection validation reports an unreachable server and closes independently', async () => {
  await assert.rejects(connectToPostgres(unreachablePostgres))
  await closePostgresPool()
})
