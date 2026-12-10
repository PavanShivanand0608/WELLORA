import { AppError } from '../../utils/AppError.js'
import { requirePostgresPool } from './usersRepository.js'
import { mapNullableNutrients, mapNutritionSource, nullableNutrientColumns, type NullableNutrients } from './nutrientFields.js'

export interface FoodItemInput {
  name: string
  category: string
  servingLabel: string
  servingG: number
  calories: number
  proteinG: number
  carbsG: number
  fatG: number
  fiberG: number
  sugarG: number
  sodiumMg: number
  micronutrients?: NullableNutrients
}

export interface FoodItemRecord extends Omit<FoodItemInput, 'servingG' | 'calories' | 'proteinG' | 'carbsG' | 'fatG' | 'fiberG' | 'sugarG' | 'sodiumMg'> {
  foodId: string
  publicId: string
  servingG: number | null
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

export interface FoodItemListFilters {
  search?: string
  category?: string
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

interface DbFoodItem extends Record<string, unknown> {
  food_id: string
  public_id: string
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
  ['name', 'name'],
  ['category', 'category'],
  ['servingLabel', 'serving_label'],
  ['servingG', 'serving_g'],
  ['calories', 'calories'],
  ['proteinG', 'protein_g'],
  ['carbsG', 'carbs_g'],
  ['fatG', 'fat_g'],
  ['fiberG', 'fiber_g'],
  ['sugarG', 'sugar_g'],
  ['sodiumMg', 'sodium_mg'],
] as const

const nutrientSqlColumns = nullableNutrientColumns.map(([, column]) => column)
const selectedColumns = `food_id, public_id, name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, nutrition_data_status, nutrition_source_name, nutrition_source_url, nutrition_source_license, nutrition_source_checked_at, ${nutrientSqlColumns.join(', ')}`

function mapFoodItem(row: DbFoodItem): FoodItemRecord {
  const nullableNumber = (value: unknown) => value == null ? null : Number(value)
  return {
    foodId: row.food_id,
    publicId: `food_${row.public_id}`,
    name: row.name,
    category: row.category,
    servingLabel: row.serving_label,
    servingG: nullableNumber(row.serving_g),
    calories: nullableNumber(row.calories),
    proteinG: nullableNumber(row.protein_g),
    carbsG: nullableNumber(row.carbs_g),
    fatG: nullableNumber(row.fat_g),
    fiberG: nullableNumber(row.fiber_g),
    sugarG: nullableNumber(row.sugar_g),
    sodiumMg: nullableNumber(row.sodium_mg),
    micronutrients: mapNullableNutrients(row),
    nutritionSource: mapNutritionSource(row),
  }
}

function duplicateFoodError(): AppError {
  return new AppError(409, 'FOOD_ITEM_ALREADY_EXISTS', 'A food item with this name and serving label already exists.')
}

export async function listFoodItems(ownerUserId: string, filters: FoodItemListFilters) {
  const pool = requirePostgresPool()
  const clauses: string[] = ['(owner_user_id IS NULL OR owner_user_id = $1)']
  const values: unknown[] = [ownerUserId]
  if (filters.search) {
    values.push(`%${filters.search}%`)
    clauses.push(`name ILIKE $${values.length}`)
  }
  if (filters.category) {
    values.push(filters.category)
    clauses.push(`category ILIKE $${values.length}`)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const [count, rows] = await Promise.all([
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM public.food_items ${where}`, values),
    pool.query<DbFoodItem>(
      `SELECT ${selectedColumns}
       FROM public.food_items ${where}
       ORDER BY name ${filters.sort === 'asc' ? 'ASC' : 'DESC'}, food_id ASC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.limit, (filters.page - 1) * filters.limit],
    ),
  ])
  const total = Number(count.rows[0]?.total ?? 0)
  return {
    foodItems: rows.rows.map(mapFoodItem),
    pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
  }
}

export async function getFoodItem(foodId: string, ownerUserId: string): Promise<FoodItemRecord> {
  const result = await requirePostgresPool().query<DbFoodItem>(
    `SELECT ${selectedColumns}
     FROM public.food_items WHERE food_id = $1 AND (owner_user_id IS NULL OR owner_user_id = $2)`,
    [foodId, ownerUserId],
  )
  if (!result.rows[0]) throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'Food item not found.')
  return mapFoodItem(result.rows[0])
}

const valuesFromInput = (input: FoodItemInput) => [
  input.name.trim(), input.category.trim(), input.servingLabel.trim(), input.servingG,
  input.calories, input.proteinG, input.carbsG, input.fatG, input.fiberG, input.sugarG, input.sodiumMg,
]

export async function createFoodItem(input: FoodItemInput, ownerUserId: string): Promise<FoodItemRecord> {
  try {
    const nutrientValues = nullableNutrientColumns.map(([field]) => input.micronutrients?.[field] ?? null)
    const nutrientColumns = nutrientSqlColumns.join(', ')
    const nutrientPlaceholders = nutrientValues.map((_, index) => `$${index + 13}`).join(', ')
    const result = await requirePostgresPool().query<DbFoodItem>(
      `INSERT INTO public.food_items
        (owner_user_id, name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, nutrition_data_status, ${nutrientColumns})
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'USER_ENTERED', ${nutrientPlaceholders})
       RETURNING ${selectedColumns}`,
      [ownerUserId, ...valuesFromInput(input), ...nutrientValues],
    )
    return mapFoodItem(result.rows[0]!)
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') throw duplicateFoodError()
    throw error
  }
}

export async function updateFoodItem(foodId: string, ownerUserId: string, input: Partial<FoodItemInput>): Promise<FoodItemRecord> {
  const entries = columns.filter(([field]) => input[field] !== undefined)
  const nutrientEntries = nullableNutrientColumns.filter(([field]) => input.micronutrients?.[field] !== undefined)
  if (entries.length === 0 && nutrientEntries.length === 0) return getFoodItem(foodId, ownerUserId)
  const values: unknown[] = [foodId, ownerUserId]
  const assignments = entries.map(([field, column]) => {
    values.push(typeof input[field] === 'string' ? (input[field] as string).trim() : input[field])
    return `${column} = $${values.length}`
  })
  for (const [field, column] of nutrientEntries) {
    values.push(input.micronutrients?.[field] ?? null)
    assignments.push(`${column} = $${values.length}`)
  }
  const changedNutrition = entries.some(([field]) => ['servingG', 'calories', 'proteinG', 'carbsG', 'fatG', 'fiberG', 'sugarG', 'sodiumMg'].includes(field)) || nutrientEntries.length > 0
  if (changedNutrition) assignments.push("nutrition_data_status = 'USER_ENTERED'")
  try {
    const result = await requirePostgresPool().query<DbFoodItem>(
      `UPDATE public.food_items SET ${assignments.join(', ')} WHERE food_id = $1 AND owner_user_id = $2
       RETURNING ${selectedColumns}`,
      values,
    )
    if (!result.rows[0]) throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'Food item not found.')
    return mapFoodItem(result.rows[0])
  } catch (error) {
    if (error instanceof AppError) throw error
    if (typeof error === 'object' && error !== null && 'code' in error) {
      if (error.code === '23505') throw duplicateFoodError()
      if (error.code === '23514') throw new AppError(409, 'FOOD_ITEM_IN_USE', 'A food item already used by a meal cannot be changed. Create a new catalog item to preserve meal nutrition history.')
    }
    throw error
  }
}

export async function deleteFoodItem(foodId: string, ownerUserId: string): Promise<void> {
  try {
    const result = await requirePostgresPool().query('DELETE FROM public.food_items WHERE food_id = $1 AND owner_user_id = $2', [foodId, ownerUserId])
    if (result.rowCount === 0) throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'Food item not found.')
  } catch (error) {
    if (error instanceof AppError) throw error
    if (typeof error === 'object' && error !== null) {
      const databaseError = error as { code?: unknown; constraint?: unknown; message?: unknown }
      const restrictedByMeal = databaseError.code === '23503'
        || databaseError.constraint === 'meal_logs_food_id_fkey'
        || (typeof databaseError.message === 'string' && databaseError.message.includes('meal_logs_food_id_fkey'))
      if (restrictedByMeal) {
      throw new AppError(409, 'FOOD_ITEM_IN_USE', 'A food item referenced by a meal cannot be deleted.')
      }
    }
    throw error
  }
}

