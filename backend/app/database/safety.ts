import type { Pool } from 'pg'
import type { AppConfig, PostgresConfig } from '../config/env.js'

const PROTECTED_DATABASES = new Set([
  'wellora',
  'admin',
  'local',
  'config',
  'postgres',
  'template0',
  'template1',
])

const ISOLATED_TEST_DB_PATTERN = /^[a-z0-9][a-z0-9_]*_test$/i

export class UnsafeDatabaseOperationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnsafeDatabaseOperationError'
  }
}

export function assertIsolatedTestDatabaseName(
  databaseName: string | undefined | null,
  kind: 'MongoDB' | 'PostgreSQL',
): string {
  const trimmed = typeof databaseName === 'string' ? databaseName.trim() : ''
  if (!trimmed) {
    throw new UnsafeDatabaseOperationError(`Refusing destructive ${kind} operation: database name is missing.`)
  }
  const normalized = trimmed.toLowerCase()
  if (PROTECTED_DATABASES.has(normalized)) {
    throw new UnsafeDatabaseOperationError(`Refusing destructive ${kind} operation on protected database "${trimmed}".`)
  }
  if (!ISOLATED_TEST_DB_PATTERN.test(trimmed)) {
    throw new UnsafeDatabaseOperationError(
      `Refusing destructive ${kind} operation on "${trimmed}": test databases must match <prefix>_test.`,
    )
  }
  return trimmed
}

export function assertSafeIsolatedTestTargets(targets: {
  mongoDatabase?: string
  postgresDatabase?: string
}): void {
  if (targets.mongoDatabase === undefined && targets.postgresDatabase === undefined) {
    throw new UnsafeDatabaseOperationError('At least one test database target must be provided.')
  }
  if (targets.mongoDatabase !== undefined) {
    assertIsolatedTestDatabaseName(targets.mongoDatabase, 'MongoDB')
  }
  if (targets.postgresDatabase !== undefined) {
    assertIsolatedTestDatabaseName(targets.postgresDatabase, 'PostgreSQL')
  }
}

export type DropMongoTarget = {
  name?: string
  databaseName?: string
  db?: {
    databaseName?: string
    dropDatabase: () => Promise<unknown>
  }
  dropDatabase?: () => Promise<unknown>
}

export async function dropIsolatedMongoDatabase(
  target: DropMongoTarget | undefined | null,
  expectedDatabase?: string,
): Promise<string> {
  if (!target) {
    throw new UnsafeDatabaseOperationError('Refusing MongoDB dropDatabase: no connection or database handle provided.')
  }
  const actualName = target.db?.databaseName ?? target.databaseName ?? target.name
  const validatedActual = assertIsolatedTestDatabaseName(actualName, 'MongoDB')
  if (expectedDatabase !== undefined) {
    const validatedExpected = assertIsolatedTestDatabaseName(expectedDatabase, 'MongoDB')
    if (validatedActual !== validatedExpected) {
      throw new UnsafeDatabaseOperationError(
        `Refusing MongoDB dropDatabase: active database "${validatedActual}" does not match expected isolated target "${validatedExpected}".`,
      )
    }
  }
  if (target.db) {
    await target.db.dropDatabase()
    return validatedActual
  }
  if (target.dropDatabase) {
    await target.dropDatabase()
    return validatedActual
  }
  throw new UnsafeDatabaseOperationError('Refusing MongoDB dropDatabase: database handle has no dropDatabase method.')
}

export async function dropIsolatedPostgresDatabase(adminPool: Pick<Pool, 'query'>, databaseName: string): Promise<string> {
  const safeDatabase = assertIsolatedTestDatabaseName(databaseName, 'PostgreSQL')
  const current = await adminPool.query<{ current_database: string }>('SELECT current_database()')
  const maintenanceDb = current.rows[0]?.current_database
  if (maintenanceDb !== 'postgres') {
    throw new UnsafeDatabaseOperationError(
      `Refusing PostgreSQL DROP DATABASE from "${maintenanceDb ?? 'unknown'}": maintenance pool must connect to "postgres".`,
    )
  }
  await adminPool.query(
    'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
    [safeDatabase],
  )
  await adminPool.query(`DROP DATABASE IF EXISTS "${safeDatabase}"`)
  return safeDatabase
}

export function validateMongoConnectionConfig(
  config: Pick<AppConfig, 'mongoUri' | 'mongoDatabase'>,
  options: { requireIsolatedTestDatabase?: boolean } = {},
): { uriHost: string; database: string } {
  let parsed: URL
  try {
    parsed = new URL(config.mongoUri)
  } catch {
    throw new UnsafeDatabaseOperationError('MongoDB connection URI is invalid.')
  }
  if (parsed.protocol !== 'mongodb:' && parsed.protocol !== 'mongodb+srv:') {
    throw new UnsafeDatabaseOperationError('MongoDB connection URI must use mongodb:// or mongodb+srv://.')
  }
  const database = config.mongoDatabase.trim()
  if (!database) {
    throw new UnsafeDatabaseOperationError('MongoDB database name must be configured.')
  }
  if (options.requireIsolatedTestDatabase) {
    assertIsolatedTestDatabaseName(database, 'MongoDB')
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) {
      throw new UnsafeDatabaseOperationError('Isolated MongoDB test configuration must target loopback.')
    }
  }
  return { uriHost: parsed.host, database }
}

export function validatePostgresConnectionConfig(
  postgres: PostgresConfig | undefined,
  options: { requireIsolatedTestDatabase?: boolean } = {},
): { enabled: false } | { enabled: true; host: string; port: number; database: string } {
  if (!postgres) {
    return { enabled: false }
  }
  const host = postgres.host.trim()
  const database = postgres.database.trim()
  if (!host || !database || !postgres.user.trim()) {
    throw new UnsafeDatabaseOperationError('PostgreSQL connection settings are incomplete.')
  }
  if (options.requireIsolatedTestDatabase) {
    assertIsolatedTestDatabaseName(database, 'PostgreSQL')
    if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
      throw new UnsafeDatabaseOperationError('Isolated PostgreSQL test configuration must target loopback.')
    }
  }
  return { enabled: true, host, port: postgres.port, database }
}
