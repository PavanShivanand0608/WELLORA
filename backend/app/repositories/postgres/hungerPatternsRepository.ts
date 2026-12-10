import { AppError } from '../../utils/AppError.js'
import { requirePostgresPool } from './usersRepository.js'

export interface HungerPatternInput {
  weekStart: string
  patternType: string
  description: string
  evidenceCount: number
  confidence: number
  keyNutrientGap?: string | null
}

export interface HungerPatternRecord extends HungerPatternInput {
  patternId: string
  createdAt: string
}

export interface HungerPatternFilters {
  startDate?: string
  endDate?: string
  patternType?: string
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

interface DbHungerPattern {
  pattern_id: string
  week_start: string
  pattern_type: string
  description: string
  evidence_count: number
  confidence: string
  key_nutrient_gap: string | null
  created_at: Date
}

const select = `SELECT pattern_id, week_start::text AS week_start, pattern_type, description, evidence_count, confidence, key_nutrient_gap, created_at
  FROM public.hunger_patterns`
const mapPattern = (row: DbHungerPattern): HungerPatternRecord => ({
  patternId: row.pattern_id,
  weekStart: row.week_start,
  patternType: row.pattern_type,
  description: row.description,
  evidenceCount: row.evidence_count,
  confidence: Number(row.confidence),
  keyNutrientGap: row.key_nutrient_gap,
  createdAt: new Date(row.created_at).toISOString(),
})

export async function listHungerPatterns(userId: string, filters: HungerPatternFilters) {
  const values: unknown[] = [userId]
  const conditions = ['user_id = $1']
  if (filters.startDate) {
    values.push(filters.startDate)
    conditions.push(`week_start >= $${values.length}::date`)
    values.push(filters.endDate)
    conditions.push(`week_start <= $${values.length}::date`)
  }
  if (filters.patternType) {
    values.push(`%${filters.patternType}%`)
    conditions.push(`pattern_type ILIKE $${values.length}`)
  }
  const where = conditions.join(' AND ')
  const pool = requirePostgresPool()
  const [count, rows] = await Promise.all([
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM public.hunger_patterns WHERE ${where}`, values),
    pool.query<DbHungerPattern>(`${select} WHERE ${where} ORDER BY week_start ${filters.sort === 'asc' ? 'ASC' : 'DESC'}, pattern_id ${filters.sort === 'asc' ? 'ASC' : 'DESC'} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.limit, (filters.page - 1) * filters.limit]),
  ])
  const total = Number(count.rows[0]?.total ?? 0)
  return { patterns: rows.rows.map(mapPattern), pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) } }
}

export async function getHungerPattern(userId: string, patternId: string): Promise<HungerPatternRecord> {
  const result = await requirePostgresPool().query<DbHungerPattern>(`${select} WHERE user_id = $1 AND pattern_id = $2`, [userId, patternId])
  if (!result.rows[0]) throw new AppError(404, 'HUNGER_PATTERN_NOT_FOUND', 'Hunger pattern record not found.')
  return mapPattern(result.rows[0])
}

export async function createHungerPattern(userId: string, input: HungerPatternInput): Promise<HungerPatternRecord> {
  const result = await requirePostgresPool().query<DbHungerPattern>(
    `INSERT INTO public.hunger_patterns (user_id, week_start, pattern_type, description, evidence_count, confidence, key_nutrient_gap)
     VALUES ($1, $2::date, $3, $4, $5, $6, $7)
     RETURNING pattern_id, week_start::text AS week_start, pattern_type, description, evidence_count, confidence, key_nutrient_gap, created_at`,
    [userId, input.weekStart, input.patternType, input.description, input.evidenceCount, input.confidence, input.keyNutrientGap ?? null],
  )
  return mapPattern(result.rows[0]!)
}

export async function updateHungerPattern(userId: string, patternId: string, input: Partial<HungerPatternInput>): Promise<HungerPatternRecord> {
  const result = await requirePostgresPool().query<DbHungerPattern>(
    `UPDATE public.hunger_patterns SET
       week_start = CASE WHEN $3::boolean THEN $4::date ELSE week_start END,
       pattern_type = CASE WHEN $5::boolean THEN $6::text ELSE pattern_type END,
       description = CASE WHEN $7::boolean THEN $8::text ELSE description END,
       evidence_count = CASE WHEN $9::boolean THEN $10::integer ELSE evidence_count END,
       confidence = CASE WHEN $11::boolean THEN $12::numeric ELSE confidence END,
       key_nutrient_gap = CASE WHEN $13::boolean THEN $14::text ELSE key_nutrient_gap END
     WHERE user_id = $1 AND pattern_id = $2
     RETURNING pattern_id, week_start::text AS week_start, pattern_type, description, evidence_count, confidence, key_nutrient_gap, created_at`,
    [userId, patternId, input.weekStart !== undefined, input.weekStart ?? null,
      input.patternType !== undefined, input.patternType ?? null,
      input.description !== undefined, input.description ?? null,
      input.evidenceCount !== undefined, input.evidenceCount ?? null,
      input.confidence !== undefined, input.confidence ?? null,
      input.keyNutrientGap !== undefined, input.keyNutrientGap ?? null],
  )
  if (!result.rows[0]) throw new AppError(404, 'HUNGER_PATTERN_NOT_FOUND', 'Hunger pattern record not found.')
  return mapPattern(result.rows[0])
}

export async function deleteHungerPattern(userId: string, patternId: string): Promise<void> {
  const result = await requirePostgresPool().query('DELETE FROM public.hunger_patterns WHERE user_id = $1 AND pattern_id = $2', [userId, patternId])
  if (!result.rowCount) throw new AppError(404, 'HUNGER_PATTERN_NOT_FOUND', 'Hunger pattern record not found.')
}
