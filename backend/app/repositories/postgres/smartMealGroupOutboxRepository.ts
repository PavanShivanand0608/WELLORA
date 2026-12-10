import type { PoolClient } from 'pg'
import { requirePostgresPool } from './usersRepository.js'
import type { SmartMealSupplementPayload } from '../mongo/smartMealSupplementsRepository.js'

export interface ClaimedSmartMealGroupEvent {
  eventId: string
  userId: string
  groupId: string
  groupPublicId: string
  operation: 'UPSERT' | 'DELETE'
  revision: number
  payload: SmartMealSupplementPayload
  attemptCount: number
  claimedBy: string
}

interface EventRow {
  event_id: string; user_id: string; meal_group_id: string; group_public_id: string
  operation: 'UPSERT' | 'DELETE'; revision: number; payload: SmartMealSupplementPayload
  attempt_count: number; claimed_by: string
}

async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await requirePostgresPool().connect()
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result }
  catch (error) { try { await client.query('ROLLBACK') } catch { /* Preserve the original failure. */ } throw error }
  finally { client.release() }
}

const returned = `event.event_id, event.user_id, event.meal_group_id, event.group_public_id,
  event.operation, event.revision, event.payload, event.attempt_count, event.claimed_by`

export async function claimSmartMealGroupEvents(workerId: string, limit: number, leaseMs: number): Promise<ClaimedSmartMealGroupEvent[]> {
  return transaction(async (client) => {
    const result = await client.query<EventRow>(`
      WITH candidates AS (
        SELECT current.event_id FROM public.meal_group_sync_outbox current
        WHERE ((current.status = 'PENDING' AND current.available_at <= now())
          OR (current.status = 'PROCESSING' AND current.claimed_until <= now()))
          AND NOT EXISTS (
            SELECT 1 FROM public.meal_group_sync_outbox earlier
            -- A terminally failed revision must not block a newer edit/delete
            -- forever. Newer revisions supersede FAILED events; pending and
            -- in-flight events still preserve per-group ordering.
            WHERE earlier.group_public_id = current.group_public_id AND earlier.status IN ('PENDING', 'PROCESSING')
              AND (earlier.revision, earlier.created_at, earlier.event_id) < (current.revision, current.created_at, current.event_id)
          )
        ORDER BY current.available_at, current.created_at, current.event_id
        LIMIT $2 FOR UPDATE OF current SKIP LOCKED
      )
      UPDATE public.meal_group_sync_outbox event
      SET status = 'PROCESSING', claimed_by = $1,
          claimed_until = now() + ($3::text || ' milliseconds')::interval,
          attempt_count = event.attempt_count + 1
      FROM candidates WHERE event.event_id = candidates.event_id
      RETURNING ${returned}
    `, [workerId, limit, leaseMs])
    return result.rows.map((row) => ({
      eventId: row.event_id, userId: row.user_id, groupId: row.meal_group_id, groupPublicId: row.group_public_id,
      operation: row.operation, revision: row.revision, payload: row.payload, attemptCount: row.attempt_count, claimedBy: row.claimed_by,
    }))
  })
}

export async function completeSmartMealGroupEvent(event: ClaimedSmartMealGroupEvent): Promise<boolean> {
  return transaction(async (client) => {
    const result = await client.query(`UPDATE public.meal_group_sync_outbox
      SET status = 'COMPLETED', completed_at = now(), claimed_by = NULL, claimed_until = NULL, last_error_code = NULL
      WHERE event_id = $1 AND status = 'PROCESSING' AND claimed_by = $2`, [event.eventId, event.claimedBy])
    if (result.rowCount !== 1) return false
    const current = await client.query(`UPDATE public.meal_groups SET hybrid_sync_state = 'READY', updated_at = now()
      WHERE meal_group_id = $1 AND user_id = $2 AND public_id = $3 AND revision = $4 AND log_type = 'UNPLANNED'`,
    [event.groupId, event.userId, event.groupPublicId, event.revision])
    if (current.rowCount === 1) {
      await client.query(`UPDATE public.meal_logs SET hybrid_sync_state = 'READY'
        WHERE smart_group_id = $1 AND user_id = $2 AND log_type = 'UNPLANNED'`, [event.groupId, event.userId])
    }
    return true
  })
}

export async function failSmartMealGroupEvent(event: ClaimedSmartMealGroupEvent, code: string, retryable: boolean, maxAttempts: number): Promise<void> {
  await transaction(async (client) => {
    const terminal = !retryable || event.attemptCount >= maxAttempts
    const delay = Math.min(1_000 * (2 ** Math.max(0, event.attemptCount - 1)), 15 * 60 * 1_000)
    const result = await client.query(`UPDATE public.meal_group_sync_outbox
      SET status = $3, available_at = CASE WHEN $3 = 'PENDING' THEN now() + ($4::text || ' milliseconds')::interval ELSE available_at END,
          claimed_by = NULL, claimed_until = NULL, last_error_code = $5, completed_at = NULL
      WHERE event_id = $1 AND status = 'PROCESSING' AND claimed_by = $2`,
    [event.eventId, event.claimedBy, terminal ? 'FAILED' : 'PENDING', delay, code])
    if (result.rowCount && terminal) {
      const current = await client.query(`UPDATE public.meal_groups SET hybrid_sync_state = 'FAILED', updated_at = now()
        WHERE meal_group_id = $1 AND user_id = $2 AND public_id = $3 AND revision = $4 AND log_type = 'UNPLANNED'`,
      [event.groupId, event.userId, event.groupPublicId, event.revision])
      if (current.rowCount === 1) {
        await client.query(`UPDATE public.meal_logs SET hybrid_sync_state = 'FAILED'
          WHERE smart_group_id = $1 AND user_id = $2 AND log_type = 'UNPLANNED'`, [event.groupId, event.userId])
      }
    }
  })
}

export async function retrySmartMealGroupSync(userId: string, publicId: string): Promise<boolean> {
  return transaction(async (client) => {
    const group = await client.query<{ meal_group_id: string; revision: number; deleted_at: Date | null }>(`SELECT meal_group_id, revision, deleted_at FROM public.meal_groups
      WHERE user_id = $1 AND public_id = $2::uuid AND log_type = 'UNPLANNED' AND hybrid_sync_state = 'FAILED' FOR UPDATE`, [userId, publicId])
    const row = group.rows[0]
    if (!row) return false
    const operation = row.deleted_at ? 'DELETE' : 'UPSERT'
    const event = await client.query(`UPDATE public.meal_group_sync_outbox SET status = 'PENDING', attempt_count = 0,
      available_at = now(), claimed_by = NULL, claimed_until = NULL, completed_at = NULL, last_error_code = NULL
      WHERE group_public_id = $1 AND revision = $2 AND operation = $3 AND status = 'FAILED'`, [publicId, row.revision, operation])
    if (!event.rowCount) return false
    await client.query(`UPDATE public.meal_groups SET hybrid_sync_state = 'PENDING', updated_at = now()
      WHERE meal_group_id = $1 AND user_id = $2`, [row.meal_group_id, userId])
    if (!row.deleted_at) await client.query(`UPDATE public.meal_logs SET hybrid_sync_state = 'PENDING'
      WHERE smart_group_id = $1 AND user_id = $2 AND log_type = 'UNPLANNED'`, [row.meal_group_id, userId])
    return true
  })
}

export async function listSmartMealGroupSyncFailures(userId: string) {
  const result = await requirePostgresPool().query<{
    public_id: string; deleted_at: Date | null; revision: number; operation: 'UPSERT' | 'DELETE'
    last_error_code: string | null; attempt_count: number; created_at: Date
  }>(`SELECT g.public_id, g.deleted_at, g.revision, event.operation, event.last_error_code,
      event.attempt_count, event.created_at
    FROM public.meal_groups g
    JOIN public.meal_group_sync_outbox event ON event.group_public_id = g.public_id AND event.revision = g.revision
    WHERE g.user_id = $1 AND g.log_type = 'UNPLANNED' AND g.hybrid_sync_state = 'FAILED' AND event.status = 'FAILED'
    ORDER BY event.created_at DESC LIMIT 100`, [userId])
  return result.rows.map((row) => ({
    publicId: row.public_id,
    deleted: row.deleted_at !== null,
    revision: Number(row.revision),
    operation: row.operation,
    errorCode: row.last_error_code,
    attempts: Number(row.attempt_count),
    failedAt: new Date(row.created_at).toISOString(),
  }))
}
