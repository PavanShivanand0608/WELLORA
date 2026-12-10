import type { PoolClient } from 'pg'
import { requirePostgresPool } from './usersRepository.js'
import type { UnplannedSupplementPayload } from './unplannedMealsRepository.js'

export type OutboxStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED'
export type OutboxOperation = 'UPSERT' | 'DELETE'

export interface ClaimedOutboxEvent {
  eventId: string
  userId: string
  mealId: string
  mealPublicId: string
  operation: OutboxOperation
  revision: number
  payload: UnplannedSupplementPayload
  attemptCount: number
  claimedBy: string
}

interface OutboxRow {
  event_id: string
  user_id: string
  meal_id: string
  meal_public_id: string
  operation: OutboxOperation
  revision: number
  payload: UnplannedSupplementPayload
  attempt_count: number
  claimed_by: string
}

function mapOutbox(row: OutboxRow): ClaimedOutboxEvent {
  return {
    eventId: row.event_id,
    userId: row.user_id,
    mealId: row.meal_id,
    mealPublicId: row.meal_public_id,
    operation: row.operation,
    revision: row.revision,
    payload: row.payload,
    attemptCount: row.attempt_count,
    claimedBy: row.claimed_by,
  }
}

async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await requirePostgresPool().connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Keep the operation error. */ }
    throw error
  } finally {
    client.release()
  }
}

const returnedColumns = `event.event_id, event.user_id, event.meal_id, event.meal_public_id, event.operation,
  event.revision, event.payload, event.attempt_count, event.claimed_by`

export async function claimPendingMealSyncEvents(workerId: string, limit: number, leaseMilliseconds: number, eventId?: string): Promise<ClaimedOutboxEvent[]> {
  return transaction(async (client) => {
    const result = await client.query<OutboxRow>(`
      WITH candidates AS (
        SELECT current.event_id
        FROM public.meal_sync_outbox AS current
        WHERE (
          (current.status = 'PENDING' AND current.available_at <= now())
          OR (current.status = 'PROCESSING' AND current.claimed_until <= now())
        )
          AND ($4::uuid IS NULL OR current.event_id = $4::uuid)
          AND NOT EXISTS (
            SELECT 1 FROM public.meal_sync_outbox AS earlier
            WHERE earlier.meal_public_id = current.meal_public_id
              AND earlier.status <> 'COMPLETED'
              AND (earlier.revision, earlier.created_at, earlier.event_id)
                  < (current.revision, current.created_at, current.event_id)
          )
        ORDER BY current.available_at, current.created_at, current.event_id
        LIMIT $2
        FOR UPDATE OF current SKIP LOCKED
      )
      UPDATE public.meal_sync_outbox AS event
      SET status = 'PROCESSING', claimed_by = $1,
          claimed_until = now() + ($3::text || ' milliseconds')::interval,
          attempt_count = event.attempt_count + 1
      FROM candidates
      WHERE event.event_id = candidates.event_id
      RETURNING ${returnedColumns}
    `, [workerId, limit, leaseMilliseconds, eventId ?? null])
    return result.rows.map(mapOutbox)
  })
}

export async function completeMealSyncEvent(event: ClaimedOutboxEvent): Promise<boolean> {
  return transaction(async (client) => {
    const updated = await client.query(`
      UPDATE public.meal_sync_outbox
      SET status = 'COMPLETED', completed_at = now(), claimed_by = NULL, claimed_until = NULL, last_error_code = NULL
      WHERE event_id = $1 AND status = 'PROCESSING' AND claimed_by = $2
    `, [event.eventId, event.claimedBy])
    if (updated.rowCount !== 1) return false

    if (event.operation === 'UPSERT') {
      await client.query(`
        UPDATE public.meal_logs
        SET hybrid_sync_state = 'READY'
        WHERE user_id = $1 AND meal_id = $2 AND public_id = $3 AND log_type = 'UNPLANNED' AND revision = $4
      `, [event.userId, event.mealId, event.mealPublicId, event.revision])
      await client.query(`
        UPDATE public.meal_write_requests SET state = 'READY'
        WHERE user_id = $1 AND meal_public_id = $2 AND state = 'SYNC_PENDING'
      `, [event.userId, event.mealPublicId])
    } else {
      await client.query(`
        UPDATE public.meal_write_requests SET state = 'DELETED', expires_at = now() + interval '30 days'
        WHERE user_id = $1 AND meal_public_id = $2
      `, [event.userId, event.mealPublicId])
    }
    return true
  })
}

export async function failMealSyncEvent(event: ClaimedOutboxEvent, errorCode: string, retryable: boolean, maxAttempts: number): Promise<'retry' | 'failed' | 'lost-claim'> {
  return transaction(async (client) => {
    const terminal = !retryable || event.attemptCount >= maxAttempts
    const backoffMs = Math.min(1_000 * (2 ** Math.max(0, event.attemptCount - 1)), 15 * 60 * 1_000)
    const result = await client.query(`
      UPDATE public.meal_sync_outbox
      SET status = $3,
          available_at = CASE WHEN $3 = 'PENDING' THEN now() + ($4::text || ' milliseconds')::interval ELSE available_at END,
          claimed_by = NULL,
          claimed_until = NULL,
          last_error_code = $5,
          completed_at = NULL
      WHERE event_id = $1 AND status = 'PROCESSING' AND claimed_by = $2
    `, [event.eventId, event.claimedBy, terminal ? 'FAILED' : 'PENDING', backoffMs, errorCode])
    if (result.rowCount !== 1) return 'lost-claim'
    if (terminal && event.operation === 'UPSERT') {
      await client.query(`
        UPDATE public.meal_logs SET hybrid_sync_state = 'FAILED'
        WHERE user_id = $1 AND meal_id = $2 AND public_id = $3 AND log_type = 'UNPLANNED' AND revision = $4
      `, [event.userId, event.mealId, event.mealPublicId, event.revision])
      await client.query(`
        UPDATE public.meal_write_requests SET state = 'FAILED'
        WHERE user_id = $1 AND meal_public_id = $2 AND state = 'SYNC_PENDING'
      `, [event.userId, event.mealPublicId])
    }
    return terminal ? 'failed' : 'retry'
  })
}

export async function getMealSyncState(userId: string, mealPublicId: string): Promise<'SYNC_PENDING' | 'READY' | 'FAILED' | undefined> {
  const result = await requirePostgresPool().query<{ state: 'SYNC_PENDING' | 'READY' | 'FAILED' }>(
    'SELECT state FROM public.meal_write_requests WHERE user_id = $1 AND meal_public_id = $2',
    [userId, mealPublicId],
  )
  return result.rows[0]?.state
}

export async function retryFailedMealSyncEvent(eventId: string): Promise<boolean> {
  return transaction(async (client) => {
    const result = await client.query<{ user_id: string; meal_id: string; meal_public_id: string; revision: number; operation: OutboxOperation }>(`
      UPDATE public.meal_sync_outbox
      SET status = 'PENDING', attempt_count = 0, available_at = now(), claimed_by = NULL,
          claimed_until = NULL, completed_at = NULL, last_error_code = NULL
      WHERE event_id = $1 AND status = 'FAILED'
      RETURNING user_id, meal_id, meal_public_id, revision, operation
    `, [eventId])
    const event = result.rows[0]
    if (!event) return false
    if (event.operation === 'UPSERT') {
      await client.query(`
        UPDATE public.meal_logs SET hybrid_sync_state = 'PENDING'
        WHERE user_id = $1 AND meal_id = $2 AND public_id = $3 AND log_type = 'UNPLANNED' AND revision = $4
      `, [event.user_id, event.meal_id, event.meal_public_id, event.revision])
      await client.query(`
        UPDATE public.meal_write_requests SET state = 'SYNC_PENDING'
        WHERE user_id = $1 AND meal_public_id = $2 AND state = 'FAILED'
      `, [event.user_id, event.meal_public_id])
    }
    return true
  })
}
