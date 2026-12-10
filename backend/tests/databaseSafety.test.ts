import assert from 'node:assert/strict'
import test from 'node:test'
import {
  UnsafeDatabaseOperationError,
  assertIsolatedTestDatabaseName,
  assertSafeIsolatedTestTargets,
  dropIsolatedMongoDatabase,
  dropIsolatedPostgresDatabase,
  validateMongoConnectionConfig,
  validatePostgresConnectionConfig,
} from '../app/database/safety.js'

test('assertIsolatedTestDatabaseName rejects wellora, system databases, and non-_test names', () => {
  for (const unsafeName of ['wellora', 'WELLORA', 'wellora_prod', 'admin', 'local', 'postgres', '', '   ', 'wellora-test']) {
    assert.throws(
      () => assertIsolatedTestDatabaseName(unsafeName, 'MongoDB'),
      UnsafeDatabaseOperationError,
      `Expected rejection for "${unsafeName}"`,
    )
    assert.throws(
      () => assertIsolatedTestDatabaseName(unsafeName, 'PostgreSQL'),
      UnsafeDatabaseOperationError,
      `Expected PostgreSQL rejection for "${unsafeName}"`,
    )
  }

  assert.equal(assertIsolatedTestDatabaseName('wellora_phase4_test', 'MongoDB'), 'wellora_phase4_test')
  assert.equal(assertIsolatedTestDatabaseName('wellora_phase4_test', 'PostgreSQL'), 'wellora_phase4_test')
})

test('dropIsolatedMongoDatabase blocks dropDatabase on wellora and mismatched database targets', async () => {
  let dropped = 0
  const welloraConnection = {
    name: 'wellora',
    async dropDatabase() { dropped += 1 },
  }

  await assert.rejects(
    () => dropIsolatedMongoDatabase(welloraConnection),
    /protected database "wellora"/,
  )
  await assert.rejects(
    () => dropIsolatedMongoDatabase(welloraConnection, 'wellora_expected_test'),
    /protected database "wellora"/,
  )

  const wrongTestConnection = {
    db: {
      databaseName: 'wellora_other_test',
      async dropDatabase() { dropped += 1 },
    },
  }
  await assert.rejects(
    () => dropIsolatedMongoDatabase(wrongTestConnection, 'wellora_expected_test'),
    /does not match expected isolated target/,
  )
  assert.equal(dropped, 0, 'dropDatabase must never be called when validation fails')

  const validTestConnection = {
    db: {
      databaseName: 'wellora_expected_test',
      async dropDatabase() { dropped += 1 },
    },
  }
  const droppedName = await dropIsolatedMongoDatabase(validTestConnection, 'wellora_expected_test')
  assert.equal(droppedName, 'wellora_expected_test')
  assert.equal(dropped, 1)
})

test('dropIsolatedPostgresDatabase rejects wellora and non-maintenance pools', async () => {
  const executedSql: string[] = []
  const unsafePool = {
    async query(sql: string) {
      executedSql.push(sql)
      return { rows: [{ current_database: 'wellora' }] }
    },
  }

  await assert.rejects(
    () => dropIsolatedPostgresDatabase(unsafePool, 'wellora'),
    /protected database "wellora"/,
  )
  await assert.rejects(
    () => dropIsolatedPostgresDatabase(unsafePool, 'wellora_unit_test'),
    /maintenance pool must connect to "postgres"/,
  )
  assert.equal(executedSql.some((sql) => sql.includes('DROP DATABASE')), false)

  const maintenanceQueries: string[] = []
  const postgresAdminPool = {
    async query(sql: string) {
      maintenanceQueries.push(sql)
      if (sql.includes('current_database')) return { rows: [{ current_database: 'postgres' }] }
      return { rows: [] }
    },
  }
  const droppedDb = await dropIsolatedPostgresDatabase(postgresAdminPool, 'wellora_unit_test')
  assert.equal(droppedDb, 'wellora_unit_test')
  assert.ok(maintenanceQueries.some((sql) => sql.includes('DROP DATABASE IF EXISTS "wellora_unit_test"')))
})

test('MongoDB and PostgreSQL connection configurations validate independently', () => {
  const mongoOk = validateMongoConnectionConfig({
    mongoUri: 'mongodb://127.0.0.1:27017',
    mongoDatabase: 'wellora',
  })
  assert.deepEqual(mongoOk, { uriHost: '127.0.0.1:27017', database: 'wellora' })

  assert.throws(
    () => validateMongoConnectionConfig(
      { mongoUri: 'mongodb://127.0.0.1:27017', mongoDatabase: 'wellora' },
      { requireIsolatedTestDatabase: true },
    ),
    UnsafeDatabaseOperationError,
  )
  assert.throws(
    () => validateMongoConnectionConfig(
      { mongoUri: 'mongodb://db.example.com:27017', mongoDatabase: 'wellora_unit_test' },
      { requireIsolatedTestDatabase: true },
    ),
    /must target loopback/,
  )

  assert.deepEqual(validatePostgresConnectionConfig(undefined), { enabled: false })
  assert.throws(
    () => validatePostgresConnectionConfig(
      {
        host: '127.0.0.1',
        port: 5432,
        database: 'wellora',
        user: 'wellora',
        password: 'pw',
        ssl: false,
        poolMax: 2,
        connectionTimeoutMillis: 1000,
        idleTimeoutMillis: 1000,
      },
      { requireIsolatedTestDatabase: true },
    ),
    UnsafeDatabaseOperationError,
  )

  assert.throws(
    () => assertSafeIsolatedTestTargets({ mongoDatabase: 'wellora', postgresDatabase: 'wellora_ok_test' }),
    UnsafeDatabaseOperationError,
  )
})
