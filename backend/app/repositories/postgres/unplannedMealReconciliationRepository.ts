import type { PoolClient } from 'pg'
import { requirePostgresPool } from './usersRepository.js'
import type { UnplannedSupplementPayload } from './unplannedMealsRepository.js'

export interface ReconcileMealRow {
  mealId: string
  publicId: string
  userId: string
  revision: number
  syncState: string
  outboxPayload: UnplannedSupplementPayload | null
}

export interface UnplannedMealOperationalCounts {
  pending: number
  stale_pending: number
  stale_processing: number
  failed: number
  ready_meals: number
  eligible_expired_keys: number
}

export async function getUnplannedMealOperationalCounts(): Promise<UnplannedMealOperationalCounts> {
  const result = await requirePostgresPool().query<{
    pending: string
    stale_pending: string
    stale_processing: string
    failed: string
    ready_meals: string
    eligible_expired_keys: string
  }>(`
    SELECT
      (SELECT count(*) FROM public.meal_sync_outbox WHERE status = 'PENDING')::text AS pending,
      (SELECT count(*) FROM public.meal_sync_outbox WHERE status = 'PENDING' AND created_at < now() - interval '5 minutes')::text AS stale_pending,
      (SELECT count(*) FROM public.meal_sync_outbox WHERE status = 'PROCESSING' AND claimed_until < now())::text AS stale_processing,
      (SELECT count(*) FROM public.meal_sync_outbox WHERE status = 'FAILED')::text AS failed,
      (SELECT count(*) FROM public.meal_logs WHERE log_type = 'UNPLANNED' AND smart_group_id IS NULL AND hybrid_sync_state = 'READY')::text AS ready_meals,
      (SELECT count(*) FROM public.meal_write_requests AS request
       WHERE request.expires_at <= now()
         AND NOT EXISTS (
           SELECT 1 FROM public.meal_sync_outbox AS event
           WHERE event.meal_public_id = request.meal_public_id AND event.status IN ('PENDING', 'PROCESSING', 'FAILED')
         ))::text AS eligible_expired_keys
  `)
  const row = result.rows[0]!
  return {
    pending: Number(row.pending),
    stale_pending: Number(row.stale_pending),
    stale_processing: Number(row.stale_processing),
    failed: Number(row.failed),
    ready_meals: Number(row.ready_meals),
    eligible_expired_keys: Number(row.eligible_expired_keys),
  }
}

export async function listHybridUnplannedMealsAfter(mealId: string, limit: number): Promise<ReconcileMealRow[]> {
  const result = await requirePostgresPool().query<{
    meal_id: string
    public_id: string
    user_id: string
    revision: number
    hybrid_sync_state: string
    outbox_payload: UnplannedSupplementPayload | null
  }>(`
    SELECT m.meal_id, m.public_id, m.user_id, m.revision, m.hybrid_sync_state,
      latest.payload AS outbox_payload
    FROM public.meal_logs AS m
    LEFT JOIN LATERAL (
      SELECT payload FROM public.meal_sync_outbox
      WHERE meal_public_id = m.public_id AND operation = 'UPSERT'
      ORDER BY revision DESC, created_at DESC LIMIT 1
    ) AS latest ON true
    WHERE m.log_type = 'UNPLANNED' AND m.smart_group_id IS NULL
      AND m.hybrid_sync_state IN ('PENDING', 'READY', 'FAILED')
      AND m.meal_id > $1::bigint
    ORDER BY m.meal_id ASC
    LIMIT $2
  `, [mealId, limit])
  return result.rows.map((row) => ({
    mealId: row.meal_id,
    publicId: row.public_id,
    userId: row.user_id,
    revision: row.revision,
    syncState: row.hybrid_sync_state,
    outboxPayload: row.outbox_payload,
  }))
}

export async function listRelationalMealLinks(ids: string[]): Promise<Array<{ mealId: string; publicId: string; userId: string; logType: string; syncState: string }>> {
  if (!ids.length) return []
  const result = await requirePostgresPool().query<{
    meal_id: string
    public_id: string
    user_id: string
    log_type: string
    hybrid_sync_state: string
  }>(`
    SELECT meal_id, public_id, user_id, log_type, hybrid_sync_state
    FROM public.meal_logs WHERE meal_id = ANY($1::bigint[])
  `, [ids])
  return result.rows.map((row) => ({ mealId: row.meal_id, publicId: row.public_id, userId: row.user_id, logType: row.log_type, syncState: row.hybrid_sync_state }))
}

export async function requeueMissingUnplannedSupplement(meal: ReconcileMealRow): Promise<boolean> {
  const payload: UnplannedSupplementPayload = meal.outboxPayload?.revision === meal.revision
    ? meal.outboxPayload
    : await buildStructuredSupplementPayload(meal)
  return withReconciliationTransaction(async (client) => {
    const result = await client.query(`
      INSERT INTO public.meal_sync_outbox
        (user_id, meal_id, meal_public_id, operation, revision, payload, status)
      VALUES ($1, $2, $3, 'UPSERT', $4, $5::jsonb, 'PENDING')
      ON CONFLICT (meal_public_id, revision, operation) DO UPDATE
        SET status = 'PENDING', attempt_count = 0, available_at = now(),
            claimed_by = NULL, claimed_until = NULL, completed_at = NULL, last_error_code = NULL
        WHERE public.meal_sync_outbox.status IN ('COMPLETED', 'FAILED')
    `, [meal.userId, meal.mealId, meal.publicId, meal.revision, JSON.stringify(payload)])
    if ((result.rowCount ?? 0) === 0) return false
    await client.query(`
      UPDATE public.meal_logs SET hybrid_sync_state = 'PENDING'
      WHERE user_id = $1 AND meal_id = $2 AND public_id = $3 AND log_type = 'UNPLANNED'
    `, [meal.userId, meal.mealId, meal.publicId])
    await client.query(`
      UPDATE public.meal_write_requests SET state = 'SYNC_PENDING'
      WHERE user_id = $1 AND meal_public_id = $2 AND state <> 'DELETED'
    `, [meal.userId, meal.publicId])
    return true
  })
}

async function buildStructuredSupplementPayload(meal: ReconcileMealRow): Promise<UnplannedSupplementPayload> {
  const result = await requirePostgresPool().query<{
    eating_cue: UnplannedSupplementPayload['cue']
    context: string | null
  }>(`SELECT eating_cue, context FROM public.meal_logs WHERE meal_id = $1 AND user_id = $2 AND log_type = 'UNPLANNED'`, [meal.mealId, meal.userId])
  const row = result.rows[0]
  if (!row?.eating_cue) throw new Error('Hybrid meal is missing its required canonical cue.')
  return {
    mealId: meal.mealId,
    mealPublicId: meal.publicId,
    userId: meal.userId,
    cue: row.eating_cue,
    cueDetail: null,
    context: row.context,
    hungerLevel: null,
    moodBefore: null,
    moodAfter: null,
    revision: meal.revision,
  }
}

export async function cleanupExpiredMealWriteRequests(): Promise<number> {
  const result = await requirePostgresPool().query(`
    DELETE FROM public.meal_write_requests AS request
    WHERE request.expires_at <= now()
      AND NOT EXISTS (
        SELECT 1 FROM public.meal_sync_outbox AS event
        WHERE event.meal_public_id = request.meal_public_id AND event.status IN ('PENDING', 'PROCESSING', 'FAILED')
      )
  `)
  return result.rowCount ?? 0
}

export async function withReconciliationTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await requirePostgresPool().connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Keep the original failure. */ }
    throw error
  } finally {
    client.release()
  }
}
