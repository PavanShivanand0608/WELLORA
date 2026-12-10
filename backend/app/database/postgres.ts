import { Pool } from 'pg'
import type { PostgresConfig } from '../config/env.js'
import { logger } from '../config/logger.js'
import { pingPostgres } from '../repositories/postgres/healthRepository.js'
import { validatePostgresConnectionConfig } from './safety.js'

let sharedPool: Pool | undefined

export function createPostgresPool(config: PostgresConfig): Pool {
  const pool = new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    ssl: config.ssl ? { rejectUnauthorized: true } : false,
    max: config.poolMax,
    connectionTimeoutMillis: config.connectionTimeoutMillis,
    idleTimeoutMillis: config.idleTimeoutMillis,
    application_name: 'wellora-api',
  })

  pool.on('error', (error: NodeJS.ErrnoException) => {
    logger.error({ errorName: error.name, ...(error.code ? { code: error.code } : {}) }, 'Idle PostgreSQL connection failed')
  })
  return pool
}

export async function connectToPostgres(config: PostgresConfig): Promise<void> {
  validatePostgresConnectionConfig(config)
  if (!sharedPool) sharedPool = createPostgresPool(config)
  await pingPostgres(sharedPool)
}

export function getPostgresPool(): Pool {
  if (!sharedPool) throw new Error('PostgreSQL pool has not been initialized.')
  return sharedPool
}

export async function isPostgresReachable(): Promise<boolean> {
  if (!sharedPool) return false
  try {
    await pingPostgres(sharedPool)
    return true
  } catch {
    return false
  }
}

export async function closePostgresPool(): Promise<void> {
  const pool = sharedPool
  sharedPool = undefined
  if (pool) await pool.end()
}
