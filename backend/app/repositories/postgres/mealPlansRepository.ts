import { AppError } from '../../utils/AppError.js'
import { requirePostgresPool } from './usersRepository.js'

export type MealPlanType = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'

export interface MealPlanInput {
  title: string
  mealType: MealPlanType
  plannedFor: string
  notes?: string | null
}

export interface MealPlanRecord {
  publicId: string
  title: string
  mealType: MealPlanType
  plannedFor: string
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface MealPlanFilters {
  startDate?: string
  endDate?: string
  mealType?: MealPlanType
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

interface DbMealPlan {
  public_id: string
  title: string
  meal_type: MealPlanType
  planned_for: Date
  notes: string | null
  created_at: Date
  updated_at: Date
}

const select = `SELECT public_id, title, meal_type, planned_for, notes, created_at, updated_at
  FROM public.meal_plan_entries`

function mapMealPlan(row: DbMealPlan): MealPlanRecord {
  return {
    publicId: row.public_id,
    title: row.title,
    mealType: row.meal_type,
    plannedFor: new Date(row.planned_for).toISOString(),
    notes: row.notes,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  }
}

export async function listMealPlans(userId: string, filters: MealPlanFilters) {
  const values: unknown[] = [userId]
  const conditions = ['user_id = $1']
  if (filters.startDate) {
    values.push(filters.startDate)
    conditions.push(`planned_for >= $${values.length}::timestamptz`)
    values.push(filters.endDate)
    conditions.push(`planned_for <= $${values.length}::timestamptz`)
  }
  if (filters.mealType) {
    values.push(filters.mealType)
    conditions.push(`meal_type = $${values.length}`)
  }
  const where = conditions.join(' AND ')
  const order = filters.sort === 'asc' ? 'ASC' : 'DESC'
  const pool = requirePostgresPool()
  const [aggregate, rows] = await Promise.all([
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM public.meal_plan_entries WHERE ${where}`, values),
    pool.query<DbMealPlan>(
      `${select} WHERE ${where} ORDER BY planned_for ${order}, planned_meal_id ${order}
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.limit, (filters.page - 1) * filters.limit],
    ),
  ])
  const total = Number(aggregate.rows[0]?.total ?? 0)
  return {
    mealPlans: rows.rows.map(mapMealPlan),
    pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
  }
}

export async function getMealPlan(userId: string, publicId: string): Promise<MealPlanRecord> {
  const result = await requirePostgresPool().query<DbMealPlan>(
    `${select} WHERE user_id = $1 AND public_id = $2::uuid`, [userId, publicId],
  )
  if (!result.rows[0]) throw new AppError(404, 'MEAL_PLAN_NOT_FOUND', 'Planned meal not found.')
  return mapMealPlan(result.rows[0])
}

export async function createMealPlan(userId: string, input: MealPlanInput): Promise<MealPlanRecord> {
  const result = await requirePostgresPool().query<DbMealPlan>(
    `INSERT INTO public.meal_plan_entries (user_id, title, meal_type, planned_for, notes)
     VALUES ($1, $2, $3, $4::timestamptz, $5)
     RETURNING public_id, title, meal_type, planned_for, notes, created_at, updated_at`,
    [userId, input.title, input.mealType, input.plannedFor, input.notes ?? null],
  )
  return mapMealPlan(result.rows[0]!)
}

export async function updateMealPlan(userId: string, publicId: string, input: Partial<MealPlanInput>): Promise<MealPlanRecord> {
  const result = await requirePostgresPool().query<DbMealPlan>(
    `UPDATE public.meal_plan_entries SET
       title = CASE WHEN $3::boolean THEN $4::text ELSE title END,
       meal_type = CASE WHEN $5::boolean THEN $6::text ELSE meal_type END,
       planned_for = CASE WHEN $7::boolean THEN $8::timestamptz ELSE planned_for END,
       notes = CASE WHEN $9::boolean THEN $10::text ELSE notes END,
       updated_at = now()
     WHERE user_id = $1 AND public_id = $2::uuid
     RETURNING public_id, title, meal_type, planned_for, notes, created_at, updated_at`,
    [userId, publicId, input.title !== undefined, input.title ?? null, input.mealType !== undefined, input.mealType ?? null,
      input.plannedFor !== undefined, input.plannedFor ?? null, input.notes !== undefined, input.notes ?? null],
  )
  if (!result.rows[0]) throw new AppError(404, 'MEAL_PLAN_NOT_FOUND', 'Planned meal not found.')
  return mapMealPlan(result.rows[0])
}

export async function deleteMealPlan(userId: string, publicId: string): Promise<void> {
  const result = await requirePostgresPool().query(
    'DELETE FROM public.meal_plan_entries WHERE user_id = $1 AND public_id = $2::uuid', [userId, publicId],
  )
  if (result.rowCount !== 1) throw new AppError(404, 'MEAL_PLAN_NOT_FOUND', 'Planned meal not found.')
}
