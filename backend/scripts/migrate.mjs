import 'dotenv/config'
import { resolve } from 'node:path'
import { loadConfig } from '../dist/config/env.js'
import { applyPendingMigrations, getMigrationStatus, rollbackLastMigration } from '../dist/database/migrations.js'
import { createPostgresPool } from '../dist/database/postgres.js'

function safeError(error) {
  if (error && typeof error === 'object') {
    const name = 'name' in error && typeof error.name === 'string' ? error.name : 'Error'
    const code = 'code' in error && typeof error.code === 'string' ? `, code ${error.code}` : ''
    return `${name}${code}`
  }
  return 'UnknownError'
}

const command = process.argv[2] ?? 'status'
if (!['up', 'status', 'down'].includes(command)) {
  console.error('Usage: npm run db:migrate[:status|:down]')
  process.exitCode = 2
} else {
  let pool
  try {
    const config = loadConfig()
    if (!config.postgres) throw new Error('PostgreSQL is not configured. Set all required POSTGRES_* variables first.')
    pool = createPostgresPool(config.postgres)
    const migrationsDirectory = resolve(process.cwd(), '../database/migrations')

    if (command === 'up') {
      const applied = await applyPendingMigrations(pool, migrationsDirectory)
      console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.')
    } else if (command === 'down') {
      const rolledBack = await rollbackLastMigration(pool, migrationsDirectory)
      console.log(rolledBack ? `Rolled back: ${rolledBack}` : 'No applied migration to roll back.')
    } else {
      const status = await getMigrationStatus(pool, migrationsDirectory)
      for (const migration of status.migrations) console.log(`${migration.state.padEnd(8)} ${migration.name}`)
      for (const unknown of status.unknownApplied) console.log(`unknown  ${unknown}`)
      if (status.migrations.length === 0) console.log('No migration files found.')
      if (status.unknownApplied.length || status.migrations.some((migration) => migration.state === 'changed')) process.exitCode = 1
    }
  } catch (error) {
    console.error(`Migration command failed (${safeError(error)}). No credentials or SQL text were logged.`)
    process.exitCode = 1
  } finally {
    if (pool) {
      try { await pool.end() } catch (error) { console.error(`PostgreSQL pool shutdown failed (${safeError(error)}).`); process.exitCode = 1 }
    }
  }
}
