import { AppError } from '../../utils/AppError.js'
import { requirePostgresPool } from './usersRepository.js'

export interface BodyMetricInput {
  weightKg: number
  heightCm?: number | null
  bodyFatPct?: number | null
  waistCm?: number | null
  recordedAt: string
}

export interface BodyMetricRecord extends BodyMetricInput {
  metricId: string
}

export interface BodyMetricFilters {
  startDate?: string
  endDate?: string
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

interface DbBodyMetric {
  metric_id: string
  weight_kg: string
  height_cm: string | null
  body_fat_pct: string | null
  waist_cm: string | null
  recorded_at: Date
}

const select = `SELECT metric_id, weight_kg, height_cm, body_fat_pct, waist_cm, recorded_at FROM public.body_metrics`
const mapMetric = (row: DbBodyMetric): BodyMetricRecord => ({
  metricId: row.metric_id,
  weightKg: Number(row.weight_kg),
  heightCm: row.height_cm === null ? null : Number(row.height_cm),
  bodyFatPct: row.body_fat_pct === null ? null : Number(row.body_fat_pct),
  waistCm: row.waist_cm === null ? null : Number(row.waist_cm),
  recordedAt: new Date(row.recorded_at).toISOString(),
})

export async function listBodyMetrics(userId: string, filters: BodyMetricFilters) {
  const values: unknown[] = [userId]
  const conditions = ['user_id = $1']
  if (filters.startDate) {
    values.push(filters.startDate)
    conditions.push(`recorded_at >= $${values.length}::timestamptz`)
    values.push(filters.endDate)
    conditions.push(`recorded_at <= $${values.length}::timestamptz`)
  }
  const where = conditions.join(' AND ')
  const pool = requirePostgresPool()
  const [count, rows] = await Promise.all([
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM public.body_metrics WHERE ${where}`, values),
    pool.query<DbBodyMetric>(`${select} WHERE ${where} ORDER BY recorded_at ${filters.sort === 'asc' ? 'ASC' : 'DESC'}, metric_id ${filters.sort === 'asc' ? 'ASC' : 'DESC'} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.limit, (filters.page - 1) * filters.limit]),
  ])
  const total = Number(count.rows[0]?.total ?? 0)
  return { bodyMetrics: rows.rows.map(mapMetric), pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) } }
}

export async function getBodyMetric(userId: string, metricId: string): Promise<BodyMetricRecord> {
  const result = await requirePostgresPool().query<DbBodyMetric>(`${select} WHERE user_id = $1 AND metric_id = $2`, [userId, metricId])
  if (!result.rows[0]) throw new AppError(404, 'BODY_METRIC_NOT_FOUND', 'Body measurement not found.')
  return mapMetric(result.rows[0])
}

export async function createBodyMetric(userId: string, input: BodyMetricInput): Promise<BodyMetricRecord> {
  const result = await requirePostgresPool().query<DbBodyMetric>(
    `INSERT INTO public.body_metrics (user_id, weight_kg, height_cm, body_fat_pct, waist_cm, recorded_at)
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
     RETURNING metric_id, weight_kg, height_cm, body_fat_pct, waist_cm, recorded_at`,
    [userId, input.weightKg, input.heightCm ?? null, input.bodyFatPct ?? null, input.waistCm ?? null, input.recordedAt],
  )
  return mapMetric(result.rows[0]!)
}

export async function updateBodyMetric(userId: string, metricId: string, input: Partial<BodyMetricInput>): Promise<BodyMetricRecord> {
  const result = await requirePostgresPool().query<DbBodyMetric>(
    `UPDATE public.body_metrics SET
       weight_kg = CASE WHEN $3::boolean THEN $4::numeric ELSE weight_kg END,
       height_cm = CASE WHEN $5::boolean THEN $6::numeric ELSE height_cm END,
       body_fat_pct = CASE WHEN $7::boolean THEN $8::numeric ELSE body_fat_pct END,
       waist_cm = CASE WHEN $9::boolean THEN $10::numeric ELSE waist_cm END,
       recorded_at = CASE WHEN $11::boolean THEN $12::timestamptz ELSE recorded_at END
     WHERE user_id = $1 AND metric_id = $2
     RETURNING metric_id, weight_kg, height_cm, body_fat_pct, waist_cm, recorded_at`,
    [userId, metricId, input.weightKg !== undefined, input.weightKg ?? null,
      input.heightCm !== undefined, input.heightCm ?? null,
      input.bodyFatPct !== undefined, input.bodyFatPct ?? null, input.waistCm !== undefined,
      input.waistCm ?? null, input.recordedAt !== undefined, input.recordedAt ?? null],
  )
  if (!result.rows[0]) throw new AppError(404, 'BODY_METRIC_NOT_FOUND', 'Body measurement not found.')
  return mapMetric(result.rows[0])
}

export async function deleteBodyMetric(userId: string, metricId: string): Promise<void> {
  const result = await requirePostgresPool().query('DELETE FROM public.body_metrics WHERE user_id = $1 AND metric_id = $2', [userId, metricId])
  if (!result.rowCount) throw new AppError(404, 'BODY_METRIC_NOT_FOUND', 'Body measurement not found.')
}
