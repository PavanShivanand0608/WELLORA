import { AppError } from '../../utils/AppError.js'
import { requirePostgresPool } from './usersRepository.js'

export interface WaterIntakeInput {
  amountMl: number
  loggedAt: string
  notes?: string | null
}

export interface WaterIntakeRecord extends WaterIntakeInput {
  publicId: string
  notes: string | null
  loggedAt: string
  createdAt: string
  updatedAt: string
}

export interface WaterIntakeFilters {
  startDate?: string
  endDate?: string
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

interface DbWaterIntake {
  public_id: string
  amount_ml: string
  logged_at: Date
  notes: string | null
  created_at: Date
  updated_at: Date
}

const select = `SELECT public_id, amount_ml, logged_at, notes, created_at, updated_at
  FROM public.water_intake_logs`

function mapWaterIntake(row: DbWaterIntake): WaterIntakeRecord {
  return {
    publicId: row.public_id,
    amountMl: Number(row.amount_ml),
    loggedAt: new Date(row.logged_at).toISOString(),
    notes: row.notes,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  }
}

export async function listWaterIntake(userId: string, filters: WaterIntakeFilters) {
  const values: unknown[] = [userId]
  const conditions = ['user_id = $1']
  if (filters.startDate) {
    values.push(filters.startDate)
    conditions.push(`logged_at >= $${values.length}::timestamptz`)
    values.push(filters.endDate)
    conditions.push(`logged_at <= $${values.length}::timestamptz`)
  }
  const where = conditions.join(' AND ')
  const order = filters.sort === 'asc' ? 'ASC' : 'DESC'
  const pool = requirePostgresPool()
  const [aggregate, rows] = await Promise.all([
    pool.query<{ total: string; total_amount_ml: string }>(
      `SELECT COUNT(*)::text AS total, COALESCE(SUM(amount_ml), 0)::text AS total_amount_ml
       FROM public.water_intake_logs WHERE ${where}`,
      values,
    ),
    pool.query<DbWaterIntake>(
      `${select} WHERE ${where} ORDER BY logged_at ${order}, water_log_id ${order}
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.limit, (filters.page - 1) * filters.limit],
    ),
  ])
  const total = Number(aggregate.rows[0]?.total ?? 0)
  return {
    waterLogs: rows.rows.map(mapWaterIntake),
    totalAmountMl: Number(aggregate.rows[0]?.total_amount_ml ?? 0),
    pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
  }
}

export async function getWaterIntake(userId: string, publicId: string): Promise<WaterIntakeRecord> {
  const result = await requirePostgresPool().query<DbWaterIntake>(
    `${select} WHERE user_id = $1 AND public_id = $2::uuid`, [userId, publicId],
  )
  if (!result.rows[0]) throw new AppError(404, 'WATER_LOG_NOT_FOUND', 'Water-intake record not found.')
  return mapWaterIntake(result.rows[0])
}

export async function createWaterIntake(userId: string, input: WaterIntakeInput): Promise<WaterIntakeRecord> {
  const result = await requirePostgresPool().query<DbWaterIntake>(
    `INSERT INTO public.water_intake_logs (user_id, amount_ml, logged_at, notes)
     VALUES ($1, $2, $3::timestamptz, $4)
     RETURNING public_id, amount_ml, logged_at, notes, created_at, updated_at`,
    [userId, input.amountMl, input.loggedAt, input.notes ?? null],
  )
  return mapWaterIntake(result.rows[0]!)
}

export async function updateWaterIntake(userId: string, publicId: string, input: Partial<WaterIntakeInput>): Promise<WaterIntakeRecord> {
  const result = await requirePostgresPool().query<DbWaterIntake>(
    `UPDATE public.water_intake_logs SET
       amount_ml = CASE WHEN $3::boolean THEN $4::numeric ELSE amount_ml END,
       logged_at = CASE WHEN $5::boolean THEN $6::timestamptz ELSE logged_at END,
       notes = CASE WHEN $7::boolean THEN $8::text ELSE notes END,
       updated_at = now()
     WHERE user_id = $1 AND public_id = $2::uuid
     RETURNING public_id, amount_ml, logged_at, notes, created_at, updated_at`,
    [userId, publicId, input.amountMl !== undefined, input.amountMl ?? null,
      input.loggedAt !== undefined, input.loggedAt ?? null,
      input.notes !== undefined, input.notes ?? null],
  )
  if (!result.rows[0]) throw new AppError(404, 'WATER_LOG_NOT_FOUND', 'Water-intake record not found.')
  return mapWaterIntake(result.rows[0])
}

export async function deleteWaterIntake(userId: string, publicId: string): Promise<void> {
  const result = await requirePostgresPool().query(
    'DELETE FROM public.water_intake_logs WHERE user_id = $1 AND public_id = $2::uuid', [userId, publicId],
  )
  if (!result.rowCount) throw new AppError(404, 'WATER_LOG_NOT_FOUND', 'Water-intake record not found.')
}
