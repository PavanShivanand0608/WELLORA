import { createHash } from 'node:crypto'
import type { PoolClient } from 'pg'
import type { AuthenticatedMongoIdentity } from '../../services/postgresIdentityService.js'
import { AppError } from '../../utils/AppError.js'
import { ensureRelationalUser, requirePostgresPool } from './usersRepository.js'

export type HybridCue = 'HUNGRY' | 'CRAVING' | 'OVERATE' | 'JUST_BECAUSE'
export type HybridCueDetail = 'PHYSICAL_HUNGER' | 'CRAVINGS' | 'STRESS' | 'BOREDOM' | 'EMOTIONAL_EATING' | 'SOCIAL_OCCASION' | 'CONVENIENCE' | 'OTHER'

export interface UnplannedMealInput {
  foodId: string
  mealType: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'
  quantity: number
  loggedAt: string
  eatingCue: HybridCue
  eatingCueDetail?: HybridCueDetail
  hungerLevel?: number
  moodBefore?: string
  moodAfter?: string
  context?: string
  notes?: string
}

export interface HybridUnplannedMealListFilters {
  startDate: string
  endDate: string
  mealType?: UnplannedMealInput['mealType']
  search?: string
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

export interface UnplannedSupplementPayload {
  mealId: string
  mealPublicId: string
  userId: string
  cue: HybridCue
  cueDetail: HybridCueDetail | null
  context: string | null
  hungerLevel: number | null
  moodBefore: string | null
  moodAfter: string | null
  revision: number
}

export interface HybridMealResponse {
  eventId: string
  source: 'HYBRID'
  logType: 'UNPLANNED'
  foodId: string
  foodName: string
  mealType: UnplannedMealInput['mealType']
  quantity: number
  servingUnit: string
  loggedAt: string
  eatingCue: HybridCue
  eatingCueDetail?: HybridCueDetail
  hungerLevel?: number
  moodBefore?: string
  moodAfter?: string
  context?: string
  notes?: string
  nutrition: {
    calories: number
    proteinG: number
    carbsG: number
    fatG: number
    fiberG: number
    sugarG: number
    sodiumMg: number
  }
  syncStatus: 'PENDING' | 'READY' | 'FAILED'
  revision: number
  createdAt: string
  updatedAt: string
}

export interface UnplannedCreateResult {
  meal: HybridMealResponse
  outboxEventId: string
  replayed: boolean
  relationalUserId: string
}

interface FoodRow {
  food_id: string
  public_id: string
  name: string
  serving_label: string
  nutrition_data_status: 'UNKNOWN' | 'USER_ENTERED' | 'VERIFIED_SOURCE'
  calories: string
  protein_g: string
  carbs_g: string
  fat_g: string
  fiber_g: string
  sugar_g: string
  sodium_mg: string
}

interface MealRow {
  meal_id: string
  public_id: string
  food_public_id: string
  food_name: string
  meal_type: UnplannedMealInput['mealType']
  quantity: string
  serving_label: string
  logged_at: Date | string
  eating_cue: HybridCue
  context: string | null
  notes: string | null
  calories: string
  protein_g: string
  carbs_g: string
  fat_g: string
  fiber_g: string
  sugar_g: string
  sodium_mg: string
  hybrid_sync_state: HybridMealResponse['syncStatus'] | 'LEGACY_UNLINKED' | 'NOT_APPLICABLE'
  revision: number
  created_at: Date | string
  updated_at: Date | string
}

function appErrorFromDatabaseFailure(error: unknown): AppError | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const code = String(error.code)
  if (code.startsWith('08') || ['57P01', '57P02', '57P03', '53300'].includes(code)) {
    return new AppError(503, 'DATABASE_UNAVAILABLE', 'Relational meal persistence is temporarily unavailable.')
  }
  return undefined
}

function parseFoodPublicId(foodId: string): string {
  const value = foodId.startsWith('food_') ? foodId.slice('food_'.length) : foodId
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'Food item not found.')
  }
  return value.toLowerCase()
}

function requestFingerprint(input: UnplannedMealInput): string {
  const canonical = {
    foodId: input.foodId,
    mealType: input.mealType,
    quantity: input.quantity,
    loggedAt: new Date(input.loggedAt).toISOString(),
    eatingCue: input.eatingCue,
    eatingCueDetail: input.eatingCueDetail ?? null,
    hungerLevel: input.hungerLevel ?? null,
    moodBefore: input.moodBefore?.trim() ?? null,
    moodAfter: input.moodAfter?.trim() ?? null,
    context: input.context?.trim() ?? null,
    notes: input.notes?.trim() ?? null,
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

function mapMeal(row: MealRow): HybridMealResponse {
  const quantity = Number(row.quantity)
  return {
    eventId: row.public_id,
    source: 'HYBRID',
    logType: 'UNPLANNED',
    foodId: `food_${row.food_public_id}`,
    foodName: row.food_name,
    mealType: row.meal_type,
    quantity,
    servingUnit: row.serving_label,
    loggedAt: new Date(row.logged_at).toISOString(),
    eatingCue: row.eating_cue,
    nutrition: {
      calories: Number(row.calories) * quantity,
      proteinG: Number(row.protein_g) * quantity,
      carbsG: Number(row.carbs_g) * quantity,
      fatG: Number(row.fat_g) * quantity,
      fiberG: Number(row.fiber_g) * quantity,
      sugarG: Number(row.sugar_g) * quantity,
      sodiumMg: Number(row.sodium_mg) * quantity,
    },
    syncStatus: row.hybrid_sync_state === 'READY' || row.hybrid_sync_state === 'FAILED' ? row.hybrid_sync_state : 'PENDING',
    revision: row.revision,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    ...(row.context ? { context: row.context } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
  }
}

const mealSelect = `SELECT m.meal_id, m.public_id, f.public_id AS food_public_id, f.name AS food_name,
  m.meal_type, m.quantity, f.serving_label, m.logged_at, m.eating_cue, m.context, m.notes,
  s.calories, s.protein_g, s.carbs_g, s.fat_g, s.fiber_g, s.sugar_g, s.sodium_mg,
  m.hybrid_sync_state, m.revision, m.created_at, m.updated_at
  FROM public.meal_logs AS m
  JOIN public.food_items AS f ON f.food_id = m.food_id
  JOIN public.meal_nutrition_snapshots AS s ON s.meal_id = m.meal_id`

async function readHybridMeal(client: Pick<PoolClient, 'query'>, userId: string, publicId: string): Promise<HybridMealResponse | undefined> {
  const result = await client.query<MealRow>(
    `${mealSelect} WHERE m.user_id = $1 AND m.public_id = $2 AND m.log_type = 'UNPLANNED'`,
    [userId, publicId],
  )
  return result.rows[0] ? mapMeal(result.rows[0]) : undefined
}

export async function createUnplannedMeal(
  identity: AuthenticatedMongoIdentity,
  idempotencyKey: string,
  input: UnplannedMealInput,
): Promise<UnplannedCreateResult> {
  const userId = await ensureRelationalUser({ mongoUserId: identity.id, fullName: identity.fullName, email: identity.email })
  const fingerprint = requestFingerprint(input)
  const foodPublicId = parseFoodPublicId(input.foodId)
  const client = await requirePostgresPool().connect()

  try {
    await client.query('BEGIN')
    await client.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [`wellora:unplanned:${userId}:${idempotencyKey}`],
    )

    // An expired key becomes reusable only after its prior outbox work is
    // terminal. This preserves a tombstone while delivery is still uncertain.
    await client.query(`
      DELETE FROM public.meal_write_requests AS request
      WHERE request.user_id = $1 AND request.idempotency_key = $2 AND request.expires_at <= now()
        AND NOT EXISTS (
          SELECT 1 FROM public.meal_sync_outbox AS event
          WHERE event.meal_public_id = request.meal_public_id
            AND event.status IN ('PENDING', 'PROCESSING', 'FAILED')
        )
    `, [userId, idempotencyKey])

    const prior = await client.query<{ request_fingerprint: string; meal_public_id: string; state: string; event_id: string | null }>(`
      SELECT r.request_fingerprint, r.meal_public_id, r.state, o.event_id
      FROM public.meal_write_requests AS r
      LEFT JOIN LATERAL (
        SELECT event_id FROM public.meal_sync_outbox
        WHERE meal_public_id = r.meal_public_id AND operation = 'UPSERT'
        ORDER BY revision DESC, created_at DESC LIMIT 1
      ) AS o ON true
      WHERE r.user_id = $1 AND r.idempotency_key = $2
      FOR UPDATE OF r
    `, [userId, idempotencyKey])

    if (prior.rows[0]) {
      if (prior.rows[0].request_fingerprint !== fingerprint) {
        throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used for a different meal request.')
      }
      const meal = await readHybridMeal(client, userId, prior.rows[0].meal_public_id)
      if (!meal || prior.rows[0].state === 'DELETED') {
        throw new AppError(410, 'IDEMPOTENT_MEAL_DELETED', 'The meal created by this idempotency key has since been deleted.')
      }
      await client.query('COMMIT')
      return { meal, outboxEventId: prior.rows[0].event_id ?? '', replayed: true, relationalUserId: userId }
    }

    const foodResult = await client.query<FoodRow>(`
      SELECT food_id, public_id, name, serving_label, nutrition_data_status, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg
      FROM public.food_items
      WHERE public_id = $1 AND (owner_user_id IS NULL OR owner_user_id = $2)
      FOR SHARE
    `, [foodPublicId, userId])
    const food = foodResult.rows[0]
    if (!food) throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'Food item not found.')
    if (food.nutrition_data_status !== 'VERIFIED_SOURCE') {
      throw new AppError(422, 'FOOD_NUTRITION_UNVERIFIED', 'Quick Log requires nutrition values from a verified source. Choose a catalog food with verified nutrition.')
    }
    const nutrientValues = [food.calories, food.protein_g, food.carbs_g, food.fat_g, food.fiber_g, food.sugar_g, food.sodium_mg]
    if (nutrientValues.some((value) => !Number.isFinite(Number(value)) || Number(value) < 0)) {
      throw new AppError(422, 'FOOD_NUTRITION_UNAVAILABLE', 'This catalog food does not have complete verified nutrition values.')
    }

    const inserted = await client.query<{ meal_id: string; public_id: string; revision: number; created_at: Date; updated_at: Date }>(`
      INSERT INTO public.meal_logs
        (user_id, food_id, meal_type, log_type, quantity, logged_at, eating_cue, context, notes, hybrid_sync_state)
      VALUES ($1, $2, $3, 'UNPLANNED', $4, $5::timestamptz, $6, $7, $8, 'PENDING')
      RETURNING meal_id, public_id, revision, created_at, updated_at
    `, [userId, food.food_id, input.mealType, input.quantity, input.loggedAt, input.eatingCue, input.context?.trim() || null, input.notes?.trim() || null])
    const mealRow = inserted.rows[0]!

    await client.query(`
      INSERT INTO public.meal_nutrition_snapshots
        (meal_id, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `, [mealRow.meal_id, ...nutrientValues])

    const payload: UnplannedSupplementPayload = {
      mealId: mealRow.meal_id,
      mealPublicId: mealRow.public_id,
      userId,
      cue: input.eatingCue,
      cueDetail: input.eatingCueDetail ?? null,
      context: input.context?.trim() || null,
      hungerLevel: input.hungerLevel ?? null,
      moodBefore: input.moodBefore?.trim() || null,
      moodAfter: input.moodAfter?.trim() || null,
      revision: mealRow.revision,
    }

    await client.query(`
      INSERT INTO public.meal_write_requests
        (user_id, idempotency_key, request_fingerprint, meal_public_id)
      VALUES ($1, $2, $3, $4)
    `, [userId, idempotencyKey, fingerprint, mealRow.public_id])

    const event = await client.query<{ event_id: string }>(`
      INSERT INTO public.meal_sync_outbox (user_id, meal_id, meal_public_id, operation, revision, payload)
      VALUES ($1, $2, $3, 'UPSERT', $4, $5::jsonb)
      RETURNING event_id
    `, [userId, mealRow.meal_id, mealRow.public_id, mealRow.revision, JSON.stringify(payload)])

    const meal = await readHybridMeal(client, userId, mealRow.public_id)
    if (!meal) throw new Error('Created hybrid meal could not be read inside its transaction.')
    await client.query('COMMIT')
    return { meal, outboxEventId: event.rows[0]!.event_id, replayed: false, relationalUserId: userId }
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Keep the original failure. */ }
    if (error instanceof AppError) throw error
    const safe = appErrorFromDatabaseFailure(error)
    if (safe) throw safe
    throw error
  } finally {
    client.release()
  }
}

export async function readUnplannedMealByPublicId(userId: string, publicId: string): Promise<HybridMealResponse | undefined> {
  const result = await requirePostgresPool().query<MealRow>(
    `${mealSelect} WHERE m.user_id = $1 AND m.public_id = $2 AND m.log_type = 'UNPLANNED'`,
    [userId, publicId],
  )
  return result.rows[0] ? mapMeal(result.rows[0]) : undefined
}

export async function listHybridUnplannedMeals(userId: string, filters: HybridUnplannedMealListFilters) {
  const pool = requirePostgresPool()
  const values: unknown[] = [userId, filters.startDate, filters.endDate]
  const clauses = [
    'm.user_id = $1',
    "m.log_type = 'UNPLANNED'",
    "m.hybrid_sync_state IN ('PENDING', 'READY', 'FAILED')",
    'm.logged_at >= $2::timestamptz',
    'm.logged_at <= $3::timestamptz',
  ]
  if (filters.mealType) {
    values.push(filters.mealType)
    clauses.push(`m.meal_type = $${values.length}`)
  }
  if (filters.search) {
    values.push(`%${filters.search}%`)
    clauses.push(`f.name ILIKE $${values.length}`)
  }
  const where = clauses.join(' AND ')
  const [count, rows] = await Promise.all([
    pool.query<{ total: string }>(`
      SELECT count(*)::text AS total
      FROM public.meal_logs AS m
      JOIN public.food_items AS f ON f.food_id = m.food_id
      WHERE ${where}
    `, values),
    pool.query<MealRow>(`
      ${mealSelect}
      WHERE ${where}
      ORDER BY m.logged_at ${filters.sort === 'asc' ? 'ASC' : 'DESC'}, m.meal_id ${filters.sort === 'asc' ? 'ASC' : 'DESC'}
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}
    `, [...values, filters.limit, (filters.page - 1) * filters.limit]),
  ])
  const total = Number(count.rows[0]?.total ?? 0)
  return {
    meals: rows.rows.map(mapMeal),
    pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
  }
}

export async function getOutboxEventStatus(eventId: string): Promise<{ status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED'; attemptCount: number } | undefined> {
  const result = await requirePostgresPool().query<{ status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED'; attempt_count: number }>(
    'SELECT status, attempt_count FROM public.meal_sync_outbox WHERE event_id = $1', [eventId],
  )
  const row = result.rows[0]
  return row ? { status: row.status, attemptCount: row.attempt_count } : undefined
}
