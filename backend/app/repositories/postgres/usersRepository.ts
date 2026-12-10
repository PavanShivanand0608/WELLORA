import type { Pool, PoolClient } from 'pg'
import { getPostgresPool } from '../../database/postgres.js'
import { AppError } from '../../utils/AppError.js'

export interface RelationalIdentity {
  mongoUserId: string
  fullName: string
  email: string
}

function postgresUnavailable(): AppError {
  return new AppError(503, 'POSTGRESQL_UNAVAILABLE', 'Relational data is temporarily unavailable.')
}

export function requirePostgresPool(): Pool {
  try {
    return getPostgresPool()
  } catch {
    throw postgresUnavailable()
  }
}

async function acquireIdentityLock(client: PoolClient, mongoUserId: string): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wellora:mongo-user:${mongoUserId}`])
}

function relationalIdentityConflict(): AppError {
  return new AppError(409, 'RELATIONAL_IDENTITY_CONFLICT', 'This account cannot be linked to the existing relational identity.')
}

/**
 * Lazily establishes the one-to-one Mongo authentication identity mapping.
 * Mongo remains authoritative; the PostgreSQL row contains no password hash.
 */
export async function ensureRelationalUser(identity: RelationalIdentity): Promise<string> {
  const pool = requirePostgresPool()
  const client = await pool.connect()
  const email = identity.email.trim().toLowerCase()
  try {
    await client.query('BEGIN')
    await acquireIdentityLock(client, identity.mongoUserId)
    const existing = await client.query<{ user_id: string }>(
      'SELECT user_id FROM public.users WHERE mongo_user_id = $1 FOR UPDATE',
      [identity.mongoUserId],
    )
    if (existing.rows[0]) {
      // A retry confirms the mapping; it must not overwrite an existing
      // relational identity's name or email with MongoDB account fields.
      await client.query('COMMIT')
      return existing.rows[0].user_id
    }

    const emailOwner = await client.query<{ user_id: string; mongo_user_id: string | null }>(
      'SELECT user_id, mongo_user_id FROM public.users WHERE email = $1 FOR UPDATE',
      [email],
    )
    if (emailOwner.rows[0]) {
      throw relationalIdentityConflict()
    }

    const inserted = await client.query<{ user_id: string }>(
      `INSERT INTO public.users (full_name, email, password_hash, mongo_user_id)
       VALUES ($1, $2, NULL, $3)
       RETURNING user_id`,
      [identity.fullName.trim(), email, identity.mongoUserId],
    )
    await client.query('COMMIT')
    return inserted.rows[0]!.user_id
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve the original database error. */ }
    if (error instanceof AppError) throw error
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      throw relationalIdentityConflict()
    }
    throw error
  } finally {
    client.release()
  }
}

/**
 * First-admin setup may reclaim a PostgreSQL row only when its prior Mongo
 * identity no longer exists. The row ID and all related history remain intact.
 */
export async function ensureFirstAdminRelationalUser(
  identity: RelationalIdentity,
  isMongoIdentityPresent: (mongoUserId: string) => Promise<boolean>,
): Promise<string> {
  const pool = requirePostgresPool()
  const client = await pool.connect()
  const email = identity.email.trim().toLowerCase()

  try {
    await client.query('BEGIN')
    await acquireIdentityLock(client, identity.mongoUserId)
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wellora:email:${email}`])

    const existing = await client.query<{ user_id: string }>(
      'SELECT user_id FROM public.users WHERE mongo_user_id = $1 FOR UPDATE',
      [identity.mongoUserId],
    )
    if (existing.rows[0]) {
      await client.query('COMMIT')
      return existing.rows[0].user_id
    }

    const emailOwner = await client.query<{ user_id: string; mongo_user_id: string | null }>(
      'SELECT user_id, mongo_user_id FROM public.users WHERE email = $1 FOR UPDATE',
      [email],
    )
    if (emailOwner.rows[0]) {
      const previousMongoUserId = emailOwner.rows[0].mongo_user_id
      if (previousMongoUserId && await isMongoIdentityPresent(previousMongoUserId)) {
        throw relationalIdentityConflict()
      }

      const relinked = await client.query<{ user_id: string }>(
        `UPDATE public.users
         SET mongo_user_id = $2, password_hash = NULL
         WHERE user_id = $1 AND mongo_user_id IS NOT DISTINCT FROM $3
         RETURNING user_id`,
        [emailOwner.rows[0].user_id, identity.mongoUserId, previousMongoUserId],
      )
      if (!relinked.rows[0]) throw relationalIdentityConflict()
      await client.query('COMMIT')
      return relinked.rows[0].user_id
    }

    const inserted = await client.query<{ user_id: string }>(
      `INSERT INTO public.users (full_name, email, password_hash, mongo_user_id)
       VALUES ($1, $2, NULL, $3)
       RETURNING user_id`,
      [identity.fullName.trim(), email, identity.mongoUserId],
    )
    await client.query('COMMIT')
    return inserted.rows[0]!.user_id
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve the original database error. */ }
    if (error instanceof AppError) throw error
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      throw relationalIdentityConflict()
    }
    throw error
  } finally {
    client.release()
  }
}

export async function getRelationalUserIdByMongoIdentity(mongoUserId: string, email: string): Promise<string | undefined> {
  const result = await requirePostgresPool().query<{ user_id: string; mongo_user_id: string | null }>(
    'SELECT user_id, mongo_user_id FROM public.users WHERE mongo_user_id = $1 OR email = $2',
    [mongoUserId, email.trim().toLowerCase()],
  )
  if (result.rows.some((row) => row.mongo_user_id !== mongoUserId)) {
    throw new AppError(409, 'RELATIONAL_IDENTITY_CONFLICT', 'A relational account with this email is not linked to the authenticated MongoDB user; resolve the identity mapping before deletion.')
  }
  return result.rows.find((row) => row.mongo_user_id === mongoUserId)?.user_id
}

export async function deleteRelationalUserByMongoIdentity(mongoUserId: string, email: string): Promise<void> {
  const pool = requirePostgresPool()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const user = await client.query<{ user_id: string; mongo_user_id: string | null }>(
      'SELECT user_id, mongo_user_id FROM public.users WHERE mongo_user_id = $1 OR email = $2 FOR UPDATE',
      [mongoUserId, email.trim().toLowerCase()],
    )
    if (user.rows.some((row) => row.mongo_user_id !== mongoUserId)) {
      throw new AppError(409, 'RELATIONAL_IDENTITY_CONFLICT', 'A relational account with this email is not linked to the authenticated MongoDB user; resolve the identity mapping before deletion.')
    }
    const identity = user.rows.find((row) => row.mongo_user_id === mongoUserId)
    if (!identity) {
      await client.query('COMMIT')
      return
    }
    const userId = identity.user_id
    const outbox = await client.query<{ status: string }>(
      'SELECT status FROM public.meal_sync_outbox WHERE user_id = $1 FOR UPDATE', [userId],
    )
    if (outbox.rows.some((row) => row.status === 'PENDING' || row.status === 'PROCESSING')) {
      throw new AppError(409, 'USER_HAS_PENDING_MEAL_SYNC', 'Wait for pending meal synchronization to finish, then retry this account deletion.')
    }
    await client.query('DELETE FROM public.meal_sync_outbox WHERE user_id = $1', [userId])
    await client.query('DELETE FROM public.meal_write_requests WHERE user_id = $1', [userId])
    await client.query('DELETE FROM public.meal_logs WHERE user_id = $1', [userId])
    await client.query('DELETE FROM public.food_items WHERE owner_user_id = $1', [userId])
    await client.query('DELETE FROM public.users WHERE user_id = $1', [userId])
    await client.query('COMMIT')
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve the original failure. */ }
    throw error
  } finally {
    client.release()
  }
}
