import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reconcileRelationalIdentity } from '../app/services/relationalIdentityReconciliationService.js'

const configured = { postgres: {
  host: '127.0.0.1', port: 5432, database: 'isolated_test', user: 'test_user', password: 'test_only',
  ssl: false, poolMax: 1, connectionTimeoutMillis: 250, idleTimeoutMillis: 1_000,
} }

test('relational identity reconciliation skips cleanly when PostgreSQL is not configured', async () => {
  let calls = 0
  const result = await reconcileRelationalIdentity('mongo-user', { postgres: undefined }, async () => {
    calls += 1
    return 'unexpected'
  })
  assert.equal(result, 'not-configured')
  assert.equal(calls, 0)
})

test('relational identity reconciliation provisions a configured Mongo identity', async () => {
  const calls: string[] = []
  const result = await reconcileRelationalIdentity('mongo-user', configured, async (mongoUserId) => {
    calls.push(mongoUserId)
    return 'relational-id'
  })
  assert.equal(result, 'ready')
  assert.deepEqual(calls, ['mongo-user'])
})

test('PostgreSQL provisioning failure is deferred without failing Mongo authentication', async () => {
  const result = await reconcileRelationalIdentity('mongo-user', configured, async () => {
    const error = new Error('test-only connection failure') as Error & { code: string }
    error.code = 'ECONNREFUSED'
    throw error
  })
  assert.equal(result, 'deferred')
})

test('repeated reconciliation delegates to an idempotent provisioner without duplicating mappings', async () => {
  const mappings = new Set<string>()
  let inserts = 0
  const ensureOnce = async (mongoUserId: string) => {
    if (!mappings.has(mongoUserId)) {
      mappings.add(mongoUserId)
      inserts += 1
    }
    return `relational-${mongoUserId}`
  }
  assert.equal(await reconcileRelationalIdentity('mongo-user', configured, ensureOnce), 'ready')
  assert.equal(await reconcileRelationalIdentity('mongo-user', configured, ensureOnce), 'ready')
  assert.equal(inserts, 1)
  assert.equal(mappings.size, 1)
})
