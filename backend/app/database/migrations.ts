import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Pool, PoolClient } from 'pg'

const migrationTable = 'public.wellora_schema_migrations'
const migrationLockId = '731904812734'

type MigrationFile = {
  name: string
  checksum: string
  upSql: string
  downSql: string
}

type AppliedMigration = {
  migration_name: string
  checksum: string
  applied_at: Date
}

export type MigrationEntryStatus = {
  name: string
  state: 'pending' | 'applied' | 'changed'
  appliedAt?: string
}

export type MigrationStatus = {
  migrations: MigrationEntryStatus[]
  unknownApplied: string[]
}

async function readMigrationFiles(directory: string): Promise<MigrationFile[]> {
  const fileNames = (await readdir(directory)).filter((name) => name.endsWith('.up.sql')).sort()
  const migrations: MigrationFile[] = []
  const names = new Set<string>()

  for (const upFile of fileNames) {
    const name = upFile.slice(0, -'.up.sql'.length)
    if (!/^\d{3,}_[a-z0-9_]+$/.test(name) || names.has(name)) {
      throw new Error(`Invalid or duplicate migration filename: ${upFile}`)
    }
    names.add(name)
    const upSql = (await readFile(join(directory, upFile), 'utf8')).trim()
    const downSql = (await readFile(join(directory, `${name}.down.sql`), 'utf8')).trim()
    if (!upSql || !downSql) throw new Error(`Migration ${name} must have non-empty up and down SQL files.`)
    migrations.push({
      name,
      checksum: createHash('sha256').update(upSql).digest('hex'),
      upSql,
      downSql,
    })
  }

  return migrations
}

async function migrationTableExists(client: Pick<Pool | PoolClient, 'query'>): Promise<boolean> {
  const result = await client.query<{ table_name: string | null }>(
    "SELECT to_regclass('public.wellora_schema_migrations')::text AS table_name",
  )
  return result.rows[0]?.table_name !== null && result.rows[0]?.table_name !== undefined
}

async function ensureMigrationTable(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS ${migrationTable} (
      migration_name TEXT PRIMARY KEY,
      checksum TEXT NOT NULL CHECK (checksum ~ '^[a-f0-9]{64}$'),
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `)
}

async function loadApplied(client: Pick<Pool | PoolClient, 'query'>, tableExists: boolean): Promise<AppliedMigration[]> {
  if (!tableExists) return []
  const result = await client.query<AppliedMigration>(
    `SELECT migration_name, checksum, applied_at FROM ${migrationTable} ORDER BY migration_name`,
  )
  return result.rows
}

function assertNoUnknownOrChangedMigrations(migrations: MigrationFile[], applied: AppliedMigration[]): void {
  const byName = new Map(migrations.map((migration) => [migration.name, migration]))
  const unknown = applied.find((record) => !byName.has(record.migration_name))
  if (unknown) throw new Error(`Database records unknown migration ${unknown.migration_name}; refusing to change the schema.`)

  const changed = applied.find((record) => byName.get(record.migration_name)?.checksum !== record.checksum)
  if (changed) throw new Error(`Applied migration ${changed.migration_name} has changed; add a new migration instead of editing it.`)
}

async function acquireMigrationLock(client: PoolClient): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [migrationLockId])
}

export async function getMigrationStatus(pool: Pool, directory: string): Promise<MigrationStatus> {
  const migrations = await readMigrationFiles(directory)
  const tableResult = await pool.query<{ table_name: string | null }>(
    "SELECT to_regclass('public.wellora_schema_migrations')::text AS table_name",
  )
  const tableExists = tableResult.rows[0]?.table_name !== null && tableResult.rows[0]?.table_name !== undefined
  const applied = await loadApplied(pool, tableExists)
  const appliedByName = new Map(applied.map((record) => [record.migration_name, record]))
  const knownNames = new Set(migrations.map((migration) => migration.name))

  return {
    migrations: migrations.map((migration) => {
      const record = appliedByName.get(migration.name)
      if (!record) return { name: migration.name, state: 'pending' }
      return {
        name: migration.name,
        state: record.checksum === migration.checksum ? 'applied' : 'changed',
        appliedAt: record.applied_at instanceof Date ? record.applied_at.toISOString() : String(record.applied_at),
      }
    }),
    unknownApplied: applied.filter((record) => !knownNames.has(record.migration_name)).map((record) => record.migration_name),
  }
}

export async function applyPendingMigrations(pool: Pool, directory: string): Promise<string[]> {
  const migrations = await readMigrationFiles(directory)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await acquireMigrationLock(client)
    await ensureMigrationTable(client)
    const applied = await loadApplied(client, true)
    assertNoUnknownOrChangedMigrations(migrations, applied)
    const appliedNames = new Set(applied.map((record) => record.migration_name))
    const pending = migrations.filter((migration) => !appliedNames.has(migration.name))

    for (const migration of pending) {
      await client.query(migration.upSql)
      await client.query(
        `INSERT INTO ${migrationTable} (migration_name, checksum) VALUES ($1, $2)`,
        [migration.name, migration.checksum],
      )
    }
    await client.query('COMMIT')
    return pending.map((migration) => migration.name)
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Keep the original migration error. */ }
    throw error
  } finally {
    client.release()
  }
}

export async function rollbackLastMigration(pool: Pool, directory: string): Promise<string | undefined> {
  const migrations = await readMigrationFiles(directory)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await acquireMigrationLock(client)
    if (!(await migrationTableExists(client))) {
      await client.query('ROLLBACK')
      return undefined
    }

    const result = await client.query<AppliedMigration>(
      `SELECT migration_name, checksum, applied_at FROM ${migrationTable} ORDER BY applied_at DESC, migration_name DESC LIMIT 1`,
    )
    const applied = result.rows[0]
    if (!applied) {
      await client.query('ROLLBACK')
      return undefined
    }
    const migration = migrations.find((item) => item.name === applied.migration_name)
    if (!migration) throw new Error(`Database records unknown migration ${applied.migration_name}; refusing rollback.`)
    if (migration.checksum !== applied.checksum) throw new Error(`Applied migration ${migration.name} has changed; refusing rollback.`)

    await client.query(migration.downSql)
    await client.query(`DELETE FROM ${migrationTable} WHERE migration_name = $1`, [migration.name])
    await client.query('COMMIT')
    return migration.name
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Keep the original migration error. */ }
    throw error
  } finally {
    client.release()
  }
}
