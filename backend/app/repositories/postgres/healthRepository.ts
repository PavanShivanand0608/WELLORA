import type { Pool } from 'pg'
import { POSTGRES_PING_SQL } from '../../queries/postgres/health.js'

export async function pingPostgres(pool: Pick<Pool, 'query'>): Promise<void> {
  await pool.query(POSTGRES_PING_SQL)
}
