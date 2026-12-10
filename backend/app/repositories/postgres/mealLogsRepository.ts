import type { PoolClient } from 'pg'
import { AppError } from '../../utils/AppError.js'
import { ensureRelationalUser, requirePostgresPool } from './usersRepository.js'
import { mapNullableNutrients, mapNutritionSource, nullableNutrientColumns } from './nutrientFields.js'

export interface PostgresMealInput {
  foodId: string
  mealType: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'
  quantity: number
  loggedAt: string
  context?: string | null
  notes?: string | null
}

export interface PostgresMealFilters {
  date?: string
  startDate?: string
  endDate?: string
  mealType?: PostgresMealInput['mealType']
  search?: string
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

export interface PostgresMealRecord {
  id: string
  source: 'POSTGRESQL'
  foodId: string
  foodName: string
  mealType: PostgresMealInput['mealType']
  logType: 'REGULAR'
  quantity: number
  servingUnit: string
  loggedAt: string
  context?: string
  notes?: string
  nutrition: {
    calories: number | null
    proteinG: number | null
    carbsG: number | null
    fatG: number | null
    fiberG: number | null
    sugarG: number | null
    sodiumMg: number | null
    micronutrients: ReturnType<typeof mapNullableNutrients>
    nutritionSource: ReturnType<typeof mapNutritionSource>
  }
  createdAt: string
  updatedAt: string
}

interface DbMeal extends Record<string, unknown> {
  meal_id: string
  food_id: string
  food_name: string
  meal_type: PostgresMealInput['mealType']
  quantity: string
  serving_label: string
  logged_at: Date
  context: string | null
  notes: string | null
  calories: string | null
  protein_g: string | null
  carbs_g: string | null
  fat_g: string | null
  fiber_g: string | null
  sugar_g: string | null
  sodium_mg: string | null
  created_at: Date
  updated_at: Date
}

function mapMeal(row: DbMeal): PostgresMealRecord {
  const quantity = Number(row.quantity)
  const scaled = (value: string | null) => value === null ? null : Number(value) * quantity
  const micronutrients = mapNullableNutrients(row)
  return {
    id: row.meal_id,
    source: 'POSTGRESQL',
    foodId: row.food_id,
    foodName: row.food_name,
    mealType: row.meal_type,
    logType: 'REGULAR',
    quantity,
    servingUnit: row.serving_label,
    loggedAt: new Date(row.logged_at).toISOString(),
    ...(row.context ? { context: row.context } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
    nutrition: {
      calories: scaled(row.calories),
      proteinG: scaled(row.protein_g),
      carbsG: scaled(row.carbs_g),
      fatG: scaled(row.fat_g),
      fiberG: scaled(row.fiber_g),
      sugarG: scaled(row.sugar_g),
      sodiumMg: scaled(row.sodium_mg),
      micronutrients: Object.fromEntries(nullableNutrientColumns.map(([field]) => {
        const value = micronutrients[field]
        return [field, value === null ? null : value * quantity]
      })) as ReturnType<typeof mapNullableNutrients>,
      nutritionSource: mapNutritionSource(row),
    },
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  }
}

const mealSelect = `SELECT m.meal_id, m.food_id, f.name AS food_name, m.meal_type, m.quantity,
  f.serving_label, m.logged_at, m.context, m.notes,
  s.calories, s.protein_g, s.carbs_g, s.fat_g, s.fiber_g, s.sugar_g, s.sodium_mg,
  s.nutrition_data_status, s.nutrition_source_name, s.nutrition_source_url, s.nutrition_source_license, s.nutrition_source_checked_at,
  ${nullableNutrientColumns.map(([, column]) => `s.${column}`).join(', ')},
  m.created_at, m.updated_at
  FROM public.meal_logs AS m
  JOIN public.food_items AS f ON f.food_id = m.food_id
  JOIN public.meal_nutrition_snapshots AS s ON s.meal_id = m.meal_id`

async function ownedMeal(client: PoolClient, userId: string, mealId: string, lock = false) {
  const result = await client.query<{ meal_id: string }>(
    `SELECT meal_id FROM public.meal_logs WHERE meal_id = $1 AND user_id = $2 AND log_type = 'REGULAR'${lock ? ' FOR UPDATE' : ''}`,
    [mealId, userId],
  )
  if (!result.rows[0]) throw new AppError(404, 'MEAL_NOT_FOUND', 'Meal not found.')
}

async function assertFoodExists(client: PoolClient, foodId: string, ownerUserId: string): Promise<void> {
  const result = await client.query(
    'SELECT food_id FROM public.food_items WHERE food_id = $1 AND (owner_user_id IS NULL OR owner_user_id = $2)',
    [foodId, ownerUserId],
  )
  if (!result.rows[0]) throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'Food item not found.')
}

async function insertSnapshot(client: PoolClient, mealId: string, foodId: string): Promise<void> {
  await client.query(
    `INSERT INTO public.meal_nutrition_snapshots
      (meal_id, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg,
       nutrition_data_status, nutrition_source_name, nutrition_source_url, nutrition_source_license, nutrition_source_checked_at,
       ${nullableNutrientColumns.map(([, column]) => column).join(', ')})
     SELECT $1, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg,
       nutrition_data_status, nutrition_source_name, nutrition_source_url, nutrition_source_license, nutrition_source_checked_at,
       ${nullableNutrientColumns.map(([, column]) => column).join(', ')}
     FROM public.food_items WHERE food_id = $2`,
    [mealId, foodId],
  )
}

export async function createPostgresMeal(mongoUser: { id: string; fullName: string; email: string }, input: PostgresMealInput): Promise<PostgresMealRecord> {
  const relationalUserId = await ensureRelationalUser({
    mongoUserId: mongoUser.id,
    fullName: mongoUser.fullName,
    email: mongoUser.email,
  })
  const pool = requirePostgresPool()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await assertFoodExists(client, input.foodId, relationalUserId)
    const inserted = await client.query<{ meal_id: string }>(
      `INSERT INTO public.meal_logs (user_id, food_id, meal_type, log_type, quantity, logged_at, context, notes)
       VALUES ($1, $2, $3, 'REGULAR', $4, $5::timestamptz, $6, $7)
       RETURNING meal_id`,
      [relationalUserId, input.foodId, input.mealType, input.quantity, input.loggedAt, input.context ?? null, input.notes ?? null],
    )
    await insertSnapshot(client, inserted.rows[0]!.meal_id, input.foodId)
    const meal = await getMealWithClient(client, relationalUserId, inserted.rows[0]!.meal_id)
    await client.query('COMMIT')
    return meal
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve the original error. */ }
    throw error
  } finally {
    client.release()
  }
}

async function getMealWithClient(client: PoolClient, userId: string, mealId: string): Promise<PostgresMealRecord> {
  const result = await client.query<DbMeal>(`${mealSelect} WHERE m.user_id = $1 AND m.meal_id = $2 AND m.log_type = 'REGULAR'`, [userId, mealId])
  if (!result.rows[0]) throw new AppError(404, 'MEAL_NOT_FOUND', 'Meal not found.')
  return mapMeal(result.rows[0])
}

export async function getPostgresMeal(mongoUser: { id: string; fullName: string; email: string }, mealId: string): Promise<PostgresMealRecord> {
  const userId = await ensureRelationalUser({ mongoUserId: mongoUser.id, fullName: mongoUser.fullName, email: mongoUser.email })
  const result = await requirePostgresPool().query<DbMeal>(`${mealSelect} WHERE m.user_id = $1 AND m.meal_id = $2 AND m.log_type = 'REGULAR'`, [userId, mealId])
  if (!result.rows[0]) throw new AppError(404, 'MEAL_NOT_FOUND', 'Meal not found.')
  return mapMeal(result.rows[0])
}

export async function listPostgresMeals(mongoUser: { id: string; fullName: string; email: string }, filters: PostgresMealFilters) {
  const userId = await ensureRelationalUser({ mongoUserId: mongoUser.id, fullName: mongoUser.fullName, email: mongoUser.email })
  const clauses = ["m.user_id = $1", "m.log_type = 'REGULAR'"]
  const values: unknown[] = [userId]
  const add = (value: unknown, clause: (parameter: string) => string) => {
    values.push(value)
    clauses.push(clause(`$${values.length}`))
  }
  if (filters.date) {
    add(filters.date, (p) => `(m.logged_at AT TIME ZONE 'UTC')::date = ${p}::date`)
  } else {
    if (filters.startDate) add(filters.startDate, (p) => `m.logged_at >= ${p}::timestamptz`)
    if (filters.endDate) add(filters.endDate, (p) => `m.logged_at <= ${p}::timestamptz`)
  }
  if (filters.mealType) add(filters.mealType, (p) => `m.meal_type = ${p}`)
  if (filters.search) add(`%${filters.search}%`, (p) => `f.name ILIKE ${p}`)
  const pool = requirePostgresPool()
  const queryPage = async (excludeSmartGroups: boolean) => {
    const where = [...clauses, ...(excludeSmartGroups ? ['m.smart_group_id IS NULL'] : [])].join(' AND ')
    return Promise.all([
      pool.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM public.meal_logs AS m JOIN public.food_items AS f ON f.food_id = m.food_id WHERE ${where}`,
        values,
      ),
      pool.query<DbMeal>(
        `${mealSelect} WHERE ${where}
         ORDER BY m.logged_at ${filters.sort === 'asc' ? 'ASC' : 'DESC'}, m.meal_id ${filters.sort === 'asc' ? 'ASC' : 'DESC'}
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, filters.limit, (filters.page - 1) * filters.limit],
      ),
    ])
  }
  let countAndRows: Awaited<ReturnType<typeof queryPage>>
  try {
    countAndRows = await queryPage(true)
  } catch (error) {
    // Keep the existing API compatible before migration 011 is installed.
    if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== '42703') throw error
    countAndRows = await queryPage(false)
  }
  const [count, rows] = countAndRows
  const total = Number(count.rows[0]?.total ?? 0)
  return {
    meals: rows.rows.map(mapMeal),
    pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
  }
}

export async function replacePostgresMeal(mongoUser: { id: string; fullName: string; email: string }, mealId: string, input: PostgresMealInput): Promise<PostgresMealRecord> {
  const userId = await ensureRelationalUser({ mongoUserId: mongoUser.id, fullName: mongoUser.fullName, email: mongoUser.email })
  const client = await requirePostgresPool().connect()
  try {
    await client.query('BEGIN')
    await ownedMeal(client, userId, mealId, true)
    await assertFoodExists(client, input.foodId, userId)
    await client.query(
      `UPDATE public.meal_logs
       SET food_id = $3, meal_type = $4, quantity = $5, logged_at = $6::timestamptz,
           context = $7, notes = $8, updated_at = now()
       WHERE user_id = $1 AND meal_id = $2`,
      [userId, mealId, input.foodId, input.mealType, input.quantity, input.loggedAt, input.context ?? null, input.notes ?? null],
    )
    await client.query('DELETE FROM public.meal_nutrition_snapshots WHERE meal_id = $1', [mealId])
    await insertSnapshot(client, mealId, input.foodId)
    const meal = await getMealWithClient(client, userId, mealId)
    await client.query('COMMIT')
    return meal
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve the original error. */ }
    throw error
  } finally {
    client.release()
  }
}

export async function deletePostgresMeal(mongoUser: { id: string; fullName: string; email: string }, mealId: string): Promise<void> {
  const userId = await ensureRelationalUser({ mongoUserId: mongoUser.id, fullName: mongoUser.fullName, email: mongoUser.email })
  const result = await requirePostgresPool().query(
    "DELETE FROM public.meal_logs WHERE meal_id = $1 AND user_id = $2 AND log_type = 'REGULAR'",
    [mealId, userId],
  )
  if (result.rowCount === 0) throw new AppError(404, 'MEAL_NOT_FOUND', 'Meal not found.')
}
