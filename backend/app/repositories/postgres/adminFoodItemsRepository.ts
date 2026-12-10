import { AppError } from '../../utils/AppError.js'
import { requirePostgresPool } from './usersRepository.js'
import type { FoodItemInput } from './foodItemsRepository.js'
import type { AdminFoodListQuery } from '../../validators/admin.js'

export interface AdminFoodItemRecord extends FoodItemInput {
  publicId: string
  catalogScope: 'shared' | 'user'
}

interface DbAdminFoodItem {
  public_id: string
  owner_user_id: string | null
  name: string
  category: string
  serving_label: string
  serving_g: string
  calories: string
  protein_g: string
  carbs_g: string
  fat_g: string
  fiber_g: string
  sugar_g: string
  sodium_mg: string
}

const columns = [
  ['name', 'name'], ['category', 'category'], ['servingLabel', 'serving_label'],
  ['servingG', 'serving_g'], ['calories', 'calories'], ['proteinG', 'protein_g'],
  ['carbsG', 'carbs_g'], ['fatG', 'fat_g'], ['fiberG', 'fiber_g'],
  ['sugarG', 'sugar_g'], ['sodiumMg', 'sodium_mg'],
] as const

function toPublicId(value: string): string {
  return `food_${value}`
}

function toUuid(publicId: string): string {
  const value = publicId.slice('food_'.length)
  if (!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(value)) {
    throw new AppError(400, 'INVALID_FOOD_ITEM_ID', 'Food item identifier is invalid.')
  }
  return value
}

function mapRow(row: DbAdminFoodItem): AdminFoodItemRecord {
  return {
    publicId: toPublicId(row.public_id),
    catalogScope: row.owner_user_id === null ? 'shared' : 'user',
    name: row.name,
    category: row.category,
    servingLabel: row.serving_label,
    servingG: Number(row.serving_g),
    calories: Number(row.calories),
    proteinG: Number(row.protein_g),
    carbsG: Number(row.carbs_g),
    fatG: Number(row.fat_g),
    fiberG: Number(row.fiber_g),
    sugarG: Number(row.sugar_g),
    sodiumMg: Number(row.sodium_mg),
  }
}

const selected = `public_id::text, owner_user_id::text, name, category, serving_label, serving_g,
  calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg`

function mapDatabaseError(error: unknown): never {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const databaseError = error as { code?: unknown; constraint?: unknown }
    if (databaseError.code === '23505') throw new AppError(409, 'FOOD_ITEM_ALREADY_EXISTS', 'A food item with this name and serving label already exists.')
    if (databaseError.code === '23514') throw new AppError(409, 'FOOD_ITEM_IN_USE', 'A food item already used by a meal cannot be changed. Create a new catalog item to preserve meal nutrition history.')
    if (databaseError.code === '23503' || databaseError.constraint === 'meal_logs_food_id_fkey') throw new AppError(409, 'FOOD_ITEM_IN_USE', 'A food item referenced by a meal cannot be deleted.')
  }
  throw error
}

export async function listAdminFoodItems(filters: AdminFoodListQuery) {
  const pool = requirePostgresPool()
  const clauses: string[] = []
  const values: unknown[] = []
  if (filters.search) {
    values.push(`%${filters.search}%`)
    clauses.push(`name ILIKE $${values.length}`)
  }
  if (filters.category) {
    values.push(filters.category)
    clauses.push(`category ILIKE $${values.length}`)
  }
  if (filters.scope === 'shared') clauses.push('owner_user_id IS NULL')
  if (filters.scope === 'user') clauses.push('owner_user_id IS NOT NULL')
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const [count, rows] = await Promise.all([
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM public.food_items ${where}`, values),
    pool.query<DbAdminFoodItem>(
      `SELECT ${selected} FROM public.food_items ${where}
       ORDER BY name ${filters.sort === 'asc' ? 'ASC' : 'DESC'}, food_id ASC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.limit, (filters.page - 1) * filters.limit],
    ),
  ])
  const total = Number(count.rows[0]?.total ?? 0)
  return { foodItems: rows.rows.map(mapRow), pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) } }
}

export async function createAdminFoodItem(input: FoodItemInput): Promise<AdminFoodItemRecord> {
  try {
    const result = await requirePostgresPool().query<DbAdminFoodItem>(
      `INSERT INTO public.food_items
       (owner_user_id, name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg)
       VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING ${selected}`,
      [input.name.trim(), input.category.trim(), input.servingLabel.trim(), input.servingG, input.calories, input.proteinG, input.carbsG, input.fatG, input.fiberG, input.sugarG, input.sodiumMg],
    )
    return mapRow(result.rows[0]!)
  } catch (error) { return mapDatabaseError(error) }
}

export async function getAdminFoodItem(publicId: string): Promise<AdminFoodItemRecord> {
  const uuid = toUuid(publicId)
  const result = await requirePostgresPool().query<DbAdminFoodItem>(
    `SELECT ${selected} FROM public.food_items WHERE public_id = $1`, [uuid],
  )
  if (!result.rows[0]) throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'Food item not found.')
  return mapRow(result.rows[0])
}

export async function updateAdminFoodItem(publicId: string, input: Partial<FoodItemInput>): Promise<AdminFoodItemRecord> {
  const uuid = toUuid(publicId)
  const entries = columns.filter(([field]) => input[field] !== undefined)
  if (entries.length === 0) throw new AppError(400, 'EMPTY_UPDATE', 'Provide at least one food item field.')
  const values: unknown[] = [uuid]
  const assignments = entries.map(([field, column]) => {
    const value = input[field]
    values.push(typeof value === 'string' ? value.trim() : value)
    return `${column} = $${values.length}`
  })
  try {
    const result = await requirePostgresPool().query<DbAdminFoodItem>(
      `UPDATE public.food_items SET ${assignments.join(', ')} WHERE public_id = $1
       RETURNING ${selected}`,
      values,
    )
    if (!result.rows[0]) throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'Food item not found.')
    return mapRow(result.rows[0])
  } catch (error) {
    if (error instanceof AppError) throw error
    return mapDatabaseError(error)
  }
}

export async function deleteAdminFoodItem(publicId: string): Promise<void> {
  const uuid = toUuid(publicId)
  try {
    const result = await requirePostgresPool().query('DELETE FROM public.food_items WHERE public_id = $1', [uuid])
    if (result.rowCount === 0) throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'Food item not found.')
  } catch (error) {
    if (error instanceof AppError) throw error
    return mapDatabaseError(error)
  }
}

