import { createHash } from 'node:crypto'
import type { PoolClient } from 'pg'
import type { AuthenticatedMongoIdentity } from '../../services/postgresIdentityService.js'
import { ensureRelationalUser } from './usersRepository.js'
import type { AnalyzeNutritionInput, SmartMealWriteInput } from '../../validators/smartMeal.js'
import { AppError } from '../../utils/AppError.js'
import { requirePostgresPool } from './usersRepository.js'
import { nullableNutrientColumns } from './nutrientFields.js'

export type NutritionValue = {
  caloriesKcal: number
  proteinG: number
  carbohydratesG: number
  totalFatG: number
  saturatedFatG: number | null
  monounsaturatedFatG: number | null
  polyunsaturatedFatG: number | null
  transFatG: number | null
  fiberG: number | null
  totalSugarsG: number | null
  addedSugarsG: number | null
  cholesterolMg: number | null
  sodiumMg: number | null
  potassiumMg: number | null
  calciumMg: number | null
  ironMg: number | null
  magnesiumMg: number | null
  zincMg: number | null
  vitaminA: number | null
  vitaminC: number | null
  vitaminD: number | null
  vitaminE: number | null
  vitaminB12: number | null
  folate: number | null
}

export type AnalysisResult = {
  analysisId: string
  foodName: string
  serving: AnalyzeNutritionInput['serving']
  nutrition: NutritionValue
  source: 'openrouter_llm_estimate'
  status: 'ESTIMATED'
  assumptions: string[]
  uncertaintyNote: string | null
  model: string
  analyzedAt: string
}

export type AnalysisReservation =
  | { state: 'NEW'; userId: string; analysisId: string }
  | { state: 'COMPLETED'; result: AnalysisResult }
  | { state: 'PROCESSING' | 'UNKNOWN' | 'FAILED'; safeErrorCode: string | null }

function smartSchemaUnavailable(error: unknown): AppError | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error && ['42P01', '42703'].includes(String(error.code))) {
    return new AppError(503, 'SMART_MEAL_MIGRATION_REQUIRED', 'Smart Meal Logger storage is not installed in this database. Apply migration 011 only after reviewing its isolated-database verification and database approval.')
  }
  return undefined
}

export function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export async function reserveNutritionAnalysis(
  userId: string,
  idempotencyKey: string,
  input: AnalyzeNutritionInput,
): Promise<AnalysisReservation> {
  const pool = requirePostgresPool()
  const client = await pool.connect()
  const canonical = {
    foodName: input.foodName.trim(),
    foodPublicId: null,
    serving: { quantity: input.serving.quantity, unit: input.serving.unit.trim() },
    preparationMethod: input.preparationMethod?.trim() ?? null,
    ingredients: input.ingredients?.map((value) => value.trim()) ?? [],
  }
  const requestFingerprint = fingerprint(canonical)
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wellora:nutrition:${userId}:${idempotencyKey}`])
    const prior = await client.query<{
      analysis_id: string; request_fingerprint: string; status: string; normalized_result: AnalysisResult | null; safe_error_code: string | null
    }>(`SELECT analysis_id, request_fingerprint, status, normalized_result, safe_error_code
        FROM public.meal_nutrition_analysis_requests
        WHERE user_id = $1 AND idempotency_key = $2 FOR UPDATE`, [userId, idempotencyKey])
    if (prior.rows[0]) {
      if (prior.rows[0].request_fingerprint !== requestFingerprint) {
        throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This analysis key was already used for different food or serving details.')
      }
      const row = prior.rows[0]
      await client.query('COMMIT')
      if (row.status === 'COMPLETED' && row.normalized_result) return { state: 'COMPLETED', result: row.normalized_result }
      if (row.status === 'PROCESSING' || row.status === 'UNKNOWN' || row.status === 'FAILED') {
        return { state: row.status, safeErrorCode: row.safe_error_code }
      }
    }
    const inserted = await client.query<{ analysis_id: string }>(
      `INSERT INTO public.meal_nutrition_analysis_requests
       (user_id, idempotency_key, request_fingerprint, normalized_request, status)
       VALUES ($1, $2, $3, $4::jsonb, 'PROCESSING') RETURNING analysis_id`,
      [userId, idempotencyKey, requestFingerprint, JSON.stringify(canonical)],
    )
    await client.query('COMMIT')
    return { state: 'NEW', userId, analysisId: inserted.rows[0]!.analysis_id }
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve original failure. */ }
    const migrationError = smartSchemaUnavailable(error)
    if (migrationError) throw migrationError
    throw error
  } finally { client.release() }
}

export async function completeNutritionAnalysis(userId: string, analysisId: string, result: AnalysisResult): Promise<void> {
  const updated = await requirePostgresPool().query(
    `UPDATE public.meal_nutrition_analysis_requests
     SET status = 'COMPLETED', normalized_result = $3::jsonb, safe_error_code = NULL, updated_at = now()
     WHERE analysis_id = $1 AND user_id = $2 AND status = 'PROCESSING'`,
    [analysisId, userId, JSON.stringify(result)],
  )
  if (updated.rowCount !== 1) throw new AppError(409, 'NUTRITION_ANALYSIS_STATE_CHANGED', 'The analysis could not be finalized. Start a new analysis attempt.')
}

export async function failNutritionAnalysis(userId: string, analysisId: string, state: 'FAILED' | 'UNKNOWN', code: string): Promise<void> {
  await requirePostgresPool().query(
    `UPDATE public.meal_nutrition_analysis_requests SET status = $3, safe_error_code = $4, updated_at = now()
     WHERE analysis_id = $1 AND user_id = $2 AND status = 'PROCESSING'`,
    [analysisId, userId, state, code],
  )
}

export async function getVisibleCatalogFood(userId: string, publicId: string, executor: Pick<PoolClient, 'query'> = requirePostgresPool()) {
  const uuid = publicId.slice('food_'.length)
  const result = await executor.query<Record<string, unknown>>(
    `SELECT food_id, public_id, owner_user_id, name, category, serving_label, serving_g,
       calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg,
       nutrition_data_status, nutrition_source_name, nutrition_source_url, nutrition_source_license, nutrition_source_checked_at,
       ${nullableNutrientColumns.map(([, column]) => column).join(', ')}
     FROM public.food_items WHERE public_id = $1::uuid AND (owner_user_id IS NULL OR owner_user_id = $2)`,
    [uuid, userId],
  )
  const row = result.rows[0]
  if (!row) throw new AppError(404, 'FOOD_ITEM_NOT_FOUND', 'That catalog food is no longer available.')
  return row
}

function normalizeFoodName(value: string): string { return value.trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ') }

function analysisNutrients(row: Record<string, unknown>, item: SmartMealWriteInput['items'][number]): NutritionValue | null {
  if (!item.analysisId) return null
  const result = row.normalized_result as AnalysisResult | null
  const request = row.normalized_request as AnalyzeNutritionInput | null
  if (row.status !== 'COMPLETED' || !result || !request) throw new AppError(409, 'NUTRITION_ANALYSIS_NOT_READY', 'Run or retry the nutrition analysis before saving this food.')
  const expectedName = item.source === 'MANUAL' ? item.foodName : result.foodName
  if (normalizeFoodName(result.foodName) !== normalizeFoodName(expectedName)
      || request.serving.quantity !== item.quantity
      || normalizeFoodName(request.serving.unit) !== normalizeFoodName(item.servingUnit)) {
    throw new AppError(409, 'NUTRITION_ANALYSIS_MISMATCH', 'The nutrition estimate no longer matches the confirmed food and serving. Analyze it again.')
  }
  return result.nutrition
}

function numeric(row: Record<string, unknown>, key: string): number | null {
  const value = row[key]
  return value == null ? null : Number(value)
}

function divide(value: number | null, by: number): number | null { return value === null ? null : value / by }

function analysisToPerUnit(value: NutritionValue, quantity: number): NutritionValue {
  return Object.fromEntries(Object.entries(value).map(([key, nutrient]) => [key, divide(nutrient as number | null, quantity)])) as NutritionValue
}

const estimateColumnMap: Array<[keyof NutritionValue, string]> = [
  ['saturatedFatG', 'saturated_fat_g'], ['monounsaturatedFatG', 'monounsaturated_fat_g'],
  ['polyunsaturatedFatG', 'polyunsaturated_fat_g'], ['transFatG', 'trans_fat_g'], ['addedSugarsG', 'added_sugars_g'],
]
const nutrientColumnMap: Array<[keyof NutritionValue, string]> = [
  ['vitaminA', 'vitamin_a_ug'], ['vitaminC', 'vitamin_c_mg'], ['vitaminD', 'vitamin_d_ug'],
  ['vitaminE', 'vitamin_e_mg'], ['vitaminB12', 'vitamin_b12_ug'], ['folate', 'vitamin_b9_ug'],
  ['potassiumMg', 'potassium_mg'], ['calciumMg', 'calcium_mg'], ['ironMg', 'iron_mg'],
  ['magnesiumMg', 'magnesium_mg'], ['zincMg', 'zinc_mg'], ['cholesterolMg', 'cholesterol_mg'],
]

export function mapNutritionSnapshotValues(item: SmartMealWriteInput['items'][number], food: Record<string, unknown>, estimate: NutritionValue | null) {
  const status = estimate ? 'LLM_ESTIMATED' : food.nutrition_data_status === 'VERIFIED_SOURCE' ? 'VERIFIED_SOURCE' : 'UNKNOWN'
  const perUnit = estimate
    ? analysisToPerUnit(estimate, item.quantity)
    : status === 'VERIFIED_SOURCE'
      ? {
          caloriesKcal: numeric(food, 'calories')!, proteinG: numeric(food, 'protein_g')!, carbohydratesG: numeric(food, 'carbs_g')!, totalFatG: numeric(food, 'fat_g')!,
          saturatedFatG: null, monounsaturatedFatG: null, polyunsaturatedFatG: null, transFatG: null,
          fiberG: numeric(food, 'fiber_g'), totalSugarsG: numeric(food, 'sugar_g'), addedSugarsG: null, cholesterolMg: numeric(food, 'cholesterol_mg'),
          sodiumMg: numeric(food, 'sodium_mg'), potassiumMg: numeric(food, 'potassium_mg'), calciumMg: numeric(food, 'calcium_mg'), ironMg: numeric(food, 'iron_mg'),
          magnesiumMg: numeric(food, 'magnesium_mg'), zincMg: numeric(food, 'zinc_mg'), vitaminA: numeric(food, 'vitamin_a_ug'), vitaminC: numeric(food, 'vitamin_c_mg'),
          vitaminD: numeric(food, 'vitamin_d_ug'), vitaminE: numeric(food, 'vitamin_e_mg'), vitaminB12: numeric(food, 'vitamin_b12_ug'), folate: numeric(food, 'vitamin_b9_ug'),
        } satisfies NutritionValue
      : null
  const values: Record<string, number | null> = {
    calories: perUnit?.caloriesKcal ?? null,
    protein_g: perUnit?.proteinG ?? null,
    carbs_g: perUnit?.carbohydratesG ?? null,
    fat_g: perUnit?.totalFatG ?? null,
    fiber_g: perUnit?.fiberG ?? null,
    sugar_g: perUnit?.totalSugarsG ?? null,
    sodium_mg: perUnit?.sodiumMg ?? null,
  }
  for (const [key, column] of estimateColumnMap) values[column] = perUnit?.[key] ?? null
  for (const [key, column] of nutrientColumnMap) values[column] = perUnit?.[key] ?? null
  for (const [key, column] of nullableNutrientColumns) if (!(column in values)) {
    const mapped = key === 'vitaminB1_mg' ? 'vitamin_b1_mg' : key === 'vitaminB2_mg' ? 'vitamin_b2_mg' : key === 'vitaminB3_mg' ? 'vitamin_b3_mg' : key === 'vitaminB5_mg' ? 'vitamin_b5_mg' : key === 'vitaminB6_mg' ? 'vitamin_b6_mg' : key === 'vitaminB7_ug' ? 'vitamin_b7_ug' : key === 'vitaminK_ug' ? 'vitamin_k_ug' : key === 'phosphorus_mg' ? 'phosphorus_mg' : key === 'selenium_ug' ? 'selenium_ug' : key === 'copper_mg' ? 'copper_mg' : key === 'manganese_mg' ? 'manganese_mg' : key === 'water_g' ? 'water_g' : column
    values[mapped] = estimate ? null : (status === 'VERIFIED_SOURCE' ? numeric(food, column) : null)
  }
  return { status, perUnit, values }
}

type SmartMealGroupRow = { meal_group_id: string; public_id: string; meal_type: string; log_type: string; logged_at: string; notes: string | null }

async function persistSmartMealItems(client: PoolClient, userId: string, group: SmartMealGroupRow, input: SmartMealWriteInput): Promise<void> {
  for (const item of input.items) {
    let food: Record<string, unknown>
    if (item.source === 'CATALOG') {
      food = await getVisibleCatalogFood(userId, item.foodPublicId, client)
      if (food.nutrition_data_status === 'VERIFIED_SOURCE' && item.analysisId) {
        throw new AppError(409, 'VERIFIED_CATALOG_PRECEDENCE', 'Verified catalog nutrition cannot be overwritten by an LLM estimate.')
      }
      if (food.nutrition_data_status === 'VERIFIED_SOURCE'
          && String(food.serving_label).trim().toLocaleLowerCase('en-US') !== item.servingUnit.trim().toLocaleLowerCase('en-US')
          && !(item.servingUnit.trim().toLocaleLowerCase('en-US') === 'g' && Number(food.serving_g) > 0)) {
        throw new AppError(400, 'SERVING_UNIT_MISMATCH', 'Use the catalog serving unit, or grams when the catalog serving weight is available.')
      }
    } else {
      const existing = await client.query<Record<string, unknown>>(
        `SELECT food_id, public_id, owner_user_id, name, category, serving_label, serving_g,
           calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, nutrition_data_status,
           ${nullableNutrientColumns.map(([, column]) => column).join(', ')}
         FROM public.food_items WHERE owner_user_id = $1 AND lower(name) = lower($2) AND lower(serving_label) = lower($3) LIMIT 1`,
        [userId, item.foodName.trim(), item.servingUnit.trim()],
      )
      if (existing.rows[0]) food = existing.rows[0]
      else {
        const inserted = await client.query<Record<string, unknown>>(
          `INSERT INTO public.food_items (owner_user_id, name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, nutrition_data_status)
           VALUES ($1, $2, $3, $4, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'UNKNOWN')
           RETURNING food_id, public_id, owner_user_id, name, category, serving_label, serving_g, calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, nutrition_data_status`,
          [userId, item.foodName.trim(), item.category.trim(), item.servingUnit.trim()],
        )
        food = inserted.rows[0]!
      }
    }
    const estimateRows = item.analysisId ? await client.query<Record<string, unknown>>(
      `SELECT analysis_id, status, normalized_request, normalized_result, consumed_group_public_id
       FROM public.meal_nutrition_analysis_requests WHERE analysis_id = $1 AND user_id = $2 FOR UPDATE`, [item.analysisId, userId],
    ) : undefined
    const estimateRow = estimateRows?.rows[0]
    if (estimateRow?.consumed_group_public_id && estimateRow.consumed_group_public_id !== group.public_id) {
      throw new AppError(409, 'NUTRITION_ANALYSIS_ALREADY_USED', 'This nutrition analysis is already attached to another saved meal.')
    }
    const estimate = estimateRow ? analysisNutrients(estimateRow, item) : null
    if (item.analysisId && !estimate) throw new AppError(409, 'NUTRITION_ANALYSIS_NOT_READY', 'The nutrition estimate is unavailable for this account.')
    if (item.analysisId) {
      const analyzedRequest = estimateRow!.normalized_request as AnalyzeNutritionInput & { foodPublicId?: string | null }
      const analyzedResult = estimateRow!.normalized_result as AnalysisResult
      if (analyzedRequest.foodPublicId && item.source === 'CATALOG' && analyzedRequest.foodPublicId !== item.foodPublicId) {
        throw new AppError(409, 'NUTRITION_ANALYSIS_MISMATCH', 'The estimate was created for a different catalog food. Analyze the selected food again.')
      }
      if (analyzedRequest.foodPublicId && item.source === 'MANUAL') {
        throw new AppError(409, 'NUTRITION_ANALYSIS_MISMATCH', 'The estimate belongs to a catalog selection, not this manual food entry.')
      }
      if (normalizeFoodName(analyzedResult.foodName) !== normalizeFoodName(String(food.name))) throw new AppError(409, 'NUTRITION_ANALYSIS_MISMATCH', 'The estimate does not match the selected food. Analyze the selected food again.')
    }
    if (!estimate && food.nutrition_data_status === 'VERIFIED_SOURCE'
        && ['calories', 'protein_g', 'carbs_g', 'fat_g'].some((column) => food[column] == null)) {
      throw new AppError(409, 'VERIFIED_NUTRITION_INCOMPLETE', 'This catalog entry is marked verified but does not have complete core nutrition values.')
    }
    const mapped = mapNutritionSnapshotValues(item, food, estimate)
    const mealQuantity = item.source === 'CATALOG' && mapped.status === 'VERIFIED_SOURCE'
      && item.servingUnit.trim().toLocaleLowerCase('en-US') === 'g'
      ? item.quantity / Number(food.serving_g)
      : item.quantity
    const mealResult = await client.query<{ meal_id: string; public_id: string }>(
      `INSERT INTO public.meal_logs (user_id, food_id, meal_type, log_type, quantity, logged_at, notes, smart_group_id, hybrid_sync_state)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9) RETURNING meal_id, public_id`,
      [userId, food.food_id, group.meal_type, group.log_type, mealQuantity, group.logged_at, group.notes, group.meal_group_id,
        group.log_type === 'UNPLANNED' ? 'PENDING' : 'NOT_APPLICABLE'],
    )
    const meal = mealResult.rows[0]!
    const snapColumns = ['meal_id', ...Object.keys(mapped.values), 'nutrition_data_status', 'nutrition_source_name', 'nutrition_source_url', 'nutrition_source_license', 'nutrition_source_checked_at', 'nutrition_estimate_id', 'nutrition_estimate_provider', 'nutrition_estimate_model', 'nutrition_estimate_assumptions', 'nutrition_estimate_uncertainty_note', 'nutrition_estimated_at']
    const estimateResult = estimateRow?.normalized_result as AnalysisResult | undefined
    const extraValues: unknown[] = [meal.meal_id, ...Object.values(mapped.values), mapped.status]
    if (estimate) extraValues.push(null, null, null, null, estimateRow!.analysis_id, 'OPENROUTER', estimateResult!.model, JSON.stringify(estimateResult!.assumptions), estimateResult!.uncertaintyNote, estimateResult!.analyzedAt)
    else extraValues.push(food.nutrition_source_name ?? null, food.nutrition_source_url ?? null, food.nutrition_source_license ?? null, food.nutrition_source_checked_at ?? null, null, null, null, null, null, null)
    const placeholders = snapColumns.map((column, index) => `$${index + 1}${column === 'nutrition_estimate_assumptions' ? '::jsonb' : ''}`).join(', ')
    await client.query(`INSERT INTO public.meal_nutrition_snapshots (${snapColumns.join(', ')}) VALUES (${placeholders})`, extraValues)
    await client.query(`INSERT INTO public.meal_group_items (meal_id, meal_group_id, item_source, serving_quantity, serving_unit, nutrition_analysis_id)
      VALUES ($1, $2, $3, $4, $5, $6)`, [meal.meal_id, group.meal_group_id, item.source, item.quantity, item.servingUnit, item.analysisId ?? null])
    if (item.analysisId) {
      const consumed = await client.query(`UPDATE public.meal_nutrition_analysis_requests
        SET consumed_group_public_id = $3, consumed_meal_public_id = $4, updated_at = now()
        WHERE analysis_id = $1 AND user_id = $2 AND (consumed_group_public_id IS NULL OR consumed_group_public_id = $3)`,
      [item.analysisId, userId, group.public_id, meal.public_id])
      if (consumed.rowCount !== 1) throw new AppError(409, 'NUTRITION_ANALYSIS_ALREADY_USED', 'This nutrition analysis was already used by another meal.')
    }
  }
}

function groupSyncPayload(group: Record<string, unknown>, userId: string, revision: number) {
  return {
    groupId: String(group.meal_group_id), groupPublicId: String(group.public_id), userId,
    cue: group.eating_cue ?? 'JUST_BECAUSE', cueDetail: group.eating_cue_detail ?? null,
    context: group.context ?? null, hungerLevel: group.hunger_level ?? null,
    moodBefore: group.mood_before ?? null, moodAfter: group.mood_after ?? null, revision,
  }
}

async function queueGroupSync(client: PoolClient, group: Record<string, unknown>, userId: string, operation: 'UPSERT' | 'DELETE', revision: number) {
  await client.query(`INSERT INTO public.meal_group_sync_outbox (user_id, meal_group_id, group_public_id, operation, revision, payload)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb) ON CONFLICT (group_public_id, revision, operation) DO NOTHING`,
  [userId, group.meal_group_id, group.public_id, operation, revision, JSON.stringify(groupSyncPayload(group, userId, revision))])
}

export async function saveSmartMeal(identity: AuthenticatedMongoIdentity, key: string, input: SmartMealWriteInput) {
  const pool = requirePostgresPool()
  const relationalUserId = await ensureRelationalUser({ mongoUserId: identity.id, fullName: identity.fullName, email: identity.email })
  const client = await pool.connect()
  const canonical = { ...input, loggedAt: new Date(input.loggedAt).toISOString(), notes: input.notes?.trim() ?? null }
  const requestFingerprint = fingerprint(canonical)
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wellora:smart-meal:${relationalUserId}:${key}`])
    const previous = await client.query<{ meal_group_id: string; public_id: string; request_fingerprint: string }>(
      `SELECT meal_group_id, public_id, request_fingerprint FROM public.meal_groups WHERE user_id = $1 AND idempotency_key = $2 FOR UPDATE`,
      [relationalUserId, key],
    )
    if (previous.rows[0]) {
      if (previous.rows[0].request_fingerprint !== requestFingerprint) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This meal key was already used for different meal details.')
      const response = await readSmartMeal(client, relationalUserId, previous.rows[0].meal_group_id)
      await client.query('COMMIT')
      return { ...response, replayed: true }
    }
    const groupResult = await client.query<SmartMealGroupRow & Record<string, unknown>>(
      `INSERT INTO public.meal_groups (user_id, meal_type, log_type, logged_at, notes, eating_cue, eating_cue_detail, context, hunger_level, mood_before, mood_after, hybrid_sync_state, idempotency_key, request_fingerprint)
       VALUES ($1, $2, $3, $4::timestamptz, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING meal_group_id, public_id, meal_type, log_type, logged_at, notes, eating_cue, eating_cue_detail, context, hunger_level, mood_before, mood_after, revision, hybrid_sync_state`,
      [relationalUserId, input.mealType, input.logType, canonical.loggedAt, canonical.notes,
        input.logType === 'UNPLANNED' ? input.eatingCue : null, input.logType === 'UNPLANNED' ? input.eatingCueDetail ?? null : null,
        input.logType === 'UNPLANNED' ? input.context ?? null : null, input.logType === 'UNPLANNED' ? input.hungerLevel ?? null : null,
        input.logType === 'UNPLANNED' ? input.moodBefore ?? null : null, input.logType === 'UNPLANNED' ? input.moodAfter ?? null : null,
        input.logType === 'UNPLANNED' ? 'PENDING' : 'NOT_APPLICABLE', key, requestFingerprint],
    )
    const group = groupResult.rows[0]!
    await persistSmartMealItems(client, relationalUserId, group, input)
    if (input.logType === 'UNPLANNED') await queueGroupSync(client, group, relationalUserId, 'UPSERT', 1)
    const response = await readSmartMeal(client, relationalUserId, group.meal_group_id)
    await client.query('COMMIT')
    return { ...response, replayed: false }
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve original failure. */ }
    const migrationError = smartSchemaUnavailable(error)
    if (migrationError) throw migrationError
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      throw new AppError(409, 'SMART_MEAL_CONFLICT', 'A food or meal with those details already exists. Refresh the page and retry.')
    }
    throw error
  } finally { client.release() }
}

async function getOwnedGroupForMutation(client: PoolClient, userId: string, publicId: string, includeDeleted = false) {
  const result = await client.query<Record<string, unknown>>(`SELECT * FROM public.meal_groups
    WHERE user_id = $1 AND public_id = $2::uuid AND ($3::boolean OR deleted_at IS NULL) FOR UPDATE`, [userId, publicId, includeDeleted])
  if (!result.rows[0]) throw new AppError(404, 'SMART_MEAL_NOT_FOUND', 'Meal not found.')
  return result.rows[0]
}

export async function updateSmartMeal(identity: AuthenticatedMongoIdentity, publicId: string, idempotencyKey: string, input: SmartMealWriteInput & { expectedRevision: number }) {
  const userId = await ensureRelationalUser({ mongoUserId: identity.id, fullName: identity.fullName, email: identity.email })
  const client = await requirePostgresPool().connect()
  const canonical = { ...input, loggedAt: new Date(input.loggedAt).toISOString(), notes: input.notes?.trim() ?? null }
  const requestFingerprint = fingerprint({ publicId, ...canonical })
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wellora:smart-meal-mutation:${userId}:${idempotencyKey}`])
    const replay = await client.query<{ request_fingerprint: string; group_public_id: string }>(`SELECT request_fingerprint, group_public_id
      FROM public.meal_group_mutation_requests WHERE user_id = $1 AND idempotency_key = $2`, [userId, idempotencyKey])
    if (replay.rows[0]) {
      if (replay.rows[0].request_fingerprint !== requestFingerprint || replay.rows[0].group_public_id !== publicId) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This update key was already used for different meal details.')
      const priorGroup = await client.query<{ meal_group_id: string }>('SELECT meal_group_id FROM public.meal_groups WHERE user_id = $1 AND public_id = $2::uuid', [userId, publicId])
      if (!priorGroup.rows[0]) throw new AppError(404, 'SMART_MEAL_NOT_FOUND', 'Meal not found.')
      const result = await readSmartMeal(client, userId, priorGroup.rows[0].meal_group_id, true)
      await client.query('COMMIT')
      return { ...result, replayed: true }
    }
    const existing = await getOwnedGroupForMutation(client, userId, publicId)
    if (Number(existing.revision) !== input.expectedRevision) throw new AppError(409, 'SMART_MEAL_REVISION_CONFLICT', 'This meal changed in another request. Reload it before editing.')
    const nextRevision = Number(existing.revision) + 1
    await client.query(`INSERT INTO public.meal_group_mutation_requests (user_id, idempotency_key, meal_group_id, group_public_id, operation, request_fingerprint)
      VALUES ($1, $2, $3, $4, 'UPDATE', $5)`, [userId, idempotencyKey, existing.meal_group_id, publicId, requestFingerprint])
    const updated = await client.query<Record<string, unknown>>(`UPDATE public.meal_groups SET meal_type = $3, log_type = $4,
      logged_at = $5::timestamptz, notes = $6, eating_cue = $7, eating_cue_detail = $8, context = $9,
      hunger_level = $10, mood_before = $11, mood_after = $12, revision = $13,
      hybrid_sync_state = $14, updated_at = now()
      WHERE user_id = $1 AND meal_group_id = $2
      RETURNING meal_group_id, public_id, meal_type, log_type, logged_at, notes, eating_cue, eating_cue_detail,
        context, hunger_level, mood_before, mood_after, revision, hybrid_sync_state`,
    [userId, existing.meal_group_id, input.mealType, input.logType, canonical.loggedAt, canonical.notes,
      input.logType === 'UNPLANNED' ? input.eatingCue : null, input.logType === 'UNPLANNED' ? input.eatingCueDetail ?? null : null,
      input.logType === 'UNPLANNED' ? input.context ?? null : null, input.logType === 'UNPLANNED' ? input.hungerLevel ?? null : null,
      input.logType === 'UNPLANNED' ? input.moodBefore ?? null : null, input.logType === 'UNPLANNED' ? input.moodAfter ?? null : null,
      nextRevision, input.logType === 'UNPLANNED' ? 'PENDING' : 'NOT_APPLICABLE'])
    await client.query('DELETE FROM public.meal_logs WHERE user_id = $1 AND smart_group_id = $2', [userId, existing.meal_group_id])
    await persistSmartMealItems(client, userId, updated.rows[0] as SmartMealGroupRow & Record<string, unknown>, input)
    if (existing.log_type === 'UNPLANNED' || input.logType === 'UNPLANNED') {
      const op = input.logType === 'UNPLANNED' ? 'UPSERT' : 'DELETE'
      await queueGroupSync(client, { ...existing, ...updated.rows[0] }, userId, op, nextRevision)
    }
    const result = await readSmartMeal(client, userId, String(existing.meal_group_id))
    await client.query('COMMIT')
    return { ...result, replayed: false }
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve original failure. */ }
    const migrationError = smartSchemaUnavailable(error)
    if (migrationError) throw migrationError
    throw error
  } finally { client.release() }
}

export async function deleteSmartMeal(identity: AuthenticatedMongoIdentity, publicId: string, idempotencyKey: string, expectedRevision: number) {
  const userId = await ensureRelationalUser({ mongoUserId: identity.id, fullName: identity.fullName, email: identity.email })
  const client = await requirePostgresPool().connect()
  const requestFingerprint = fingerprint({ publicId, expectedRevision, operation: 'DELETE' })
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wellora:smart-meal-mutation:${userId}:${idempotencyKey}`])
    const replay = await client.query<{ request_fingerprint: string; group_public_id: string }>(`SELECT request_fingerprint, group_public_id
      FROM public.meal_group_mutation_requests WHERE user_id = $1 AND idempotency_key = $2`, [userId, idempotencyKey])
    if (replay.rows[0]) {
      if (replay.rows[0].request_fingerprint !== requestFingerprint || replay.rows[0].group_public_id !== publicId) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'This delete key was already used for a different operation.')
      await client.query('COMMIT')
      return { publicId, deleted: true, replayed: true }
    }
    const existing = await getOwnedGroupForMutation(client, userId, publicId)
    if (Number(existing.revision) !== expectedRevision) throw new AppError(409, 'SMART_MEAL_REVISION_CONFLICT', 'This meal changed in another request. Reload it before deleting.')
    const nextRevision = Number(existing.revision) + 1
    await client.query(`INSERT INTO public.meal_group_mutation_requests (user_id, idempotency_key, meal_group_id, group_public_id, operation, request_fingerprint)
      VALUES ($1, $2, $3, $4, 'DELETE', $5)`, [userId, idempotencyKey, existing.meal_group_id, publicId, requestFingerprint])
    await client.query(`UPDATE public.meal_groups SET deleted_at = now(), revision = $3,
      hybrid_sync_state = CASE WHEN log_type = 'UNPLANNED' THEN 'PENDING' ELSE hybrid_sync_state END, updated_at = now()
      WHERE user_id = $1 AND meal_group_id = $2`, [userId, existing.meal_group_id, nextRevision])
    if (existing.log_type === 'UNPLANNED') {
      await client.query(`UPDATE public.meal_logs SET hybrid_sync_state = 'PENDING'
        WHERE user_id = $1 AND smart_group_id = $2`, [userId, existing.meal_group_id])
    }
    if (existing.log_type === 'UNPLANNED') await queueGroupSync(client, existing, userId, 'DELETE', nextRevision)
    await client.query('COMMIT')
    return { publicId, deleted: true, replayed: false }
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve original failure. */ }
    const migrationError = smartSchemaUnavailable(error)
    if (migrationError) throw migrationError
    throw error
  } finally { client.release() }
}

async function readSmartMeal(client: PoolClient, userId: string, groupId: string, includeDeleted = false) {
  const group = await client.query<Record<string, unknown>>(
    `SELECT meal_group_id, public_id, meal_type, log_type, logged_at, notes, created_at, revision, deleted_at,
       eating_cue, eating_cue_detail, context, hunger_level, mood_before, mood_after, hybrid_sync_state
     FROM public.meal_groups WHERE user_id = $1 AND meal_group_id = $2 AND ($3::boolean OR deleted_at IS NULL)`, [userId, groupId, includeDeleted],
  )
  if (!group.rows[0]) throw new AppError(404, 'SMART_MEAL_NOT_FOUND', 'Meal not found.')
  const rows = await client.query<Record<string, unknown>>(
    `SELECT m.public_id AS meal_public_id, f.public_id AS food_public_id, f.name AS food_name, f.category AS food_category,
       f.serving_label AS catalog_serving_label, f.serving_g AS catalog_serving_g,
       m.quantity AS nutrition_multiplier, gi.serving_quantity, gi.serving_unit, gi.item_source,
       gi.nutrition_analysis_id AS analysis_id, s.*
     FROM public.meal_logs m JOIN public.food_items f ON f.food_id = m.food_id
     JOIN public.meal_group_items gi ON gi.meal_id = m.meal_id
     JOIN public.meal_nutrition_snapshots s ON s.meal_id = m.meal_id
     WHERE m.user_id = $1 AND m.smart_group_id = $2 ORDER BY m.meal_id`, [userId, groupId],
  )
  const parent = group.rows[0]!
  const nutritionFields: ReadonlyArray<readonly [string, keyof NutritionValue]> = [
    ['calories', 'caloriesKcal'], ['protein_g', 'proteinG'], ['carbs_g', 'carbohydratesG'], ['fat_g', 'totalFatG'],
    ['fiber_g', 'fiberG'], ['sugar_g', 'totalSugarsG'], ['sodium_mg', 'sodiumMg'],
    ['saturated_fat_g', 'saturatedFatG'], ['monounsaturated_fat_g', 'monounsaturatedFatG'], ['polyunsaturated_fat_g', 'polyunsaturatedFatG'],
    ['trans_fat_g', 'transFatG'], ['added_sugars_g', 'addedSugarsG'], ['cholesterol_mg', 'cholesterolMg'], ['potassium_mg', 'potassiumMg'],
    ['calcium_mg', 'calciumMg'], ['iron_mg', 'ironMg'], ['magnesium_mg', 'magnesiumMg'], ['zinc_mg', 'zincMg'],
    ['vitamin_a_ug', 'vitaminA'], ['vitamin_c_mg', 'vitaminC'], ['vitamin_d_ug', 'vitaminD'], ['vitamin_e_mg', 'vitaminE'],
    ['vitamin_b12_ug', 'vitaminB12'], ['vitamin_b9_ug', 'folate'],
  ]
  return {
    source: 'POSTGRESQL', publicId: parent.public_id, mealType: parent.meal_type, logType: parent.log_type,
    loggedAt: new Date(parent.logged_at as string | Date).toISOString(), notes: parent.notes ?? null,
    revision: Number(parent.revision ?? 1), deletedAt: parent.deleted_at == null ? null : new Date(parent.deleted_at as string | Date).toISOString(),
    syncStatus: parent.hybrid_sync_state ?? 'NOT_APPLICABLE', eatingCue: parent.eating_cue ?? null,
    eatingCueDetail: parent.eating_cue_detail ?? null, context: parent.context ?? null, hungerLevel: parent.hunger_level ?? null,
    moodBefore: parent.mood_before ?? null, moodAfter: parent.mood_after ?? null,
    items: rows.rows.map((row) => ({
      mealPublicId: row.meal_public_id, foodPublicId: `food_${row.food_public_id}`, foodName: row.food_name,
      category: row.food_category ?? 'Other',
      catalogServingLabel: row.catalog_serving_label ?? null,
      catalogServingG: row.catalog_serving_g == null ? null : Number(row.catalog_serving_g),
      source: row.item_source, quantity: Number(row.serving_quantity), servingUnit: row.serving_unit,
      analysisId: row.analysis_id ?? null,
      nutrition: nutritionFields.reduce<Partial<Record<keyof NutritionValue, number | null>>>((nutrition, [column, name]) => {
        nutrition[name] = row[column] == null ? null : Number(row[column]) * Number(row.nutrition_multiplier)
        return nutrition
      }, {}),
      nutritionStatus: row.nutrition_data_status,
      nutritionSource: row.nutrition_data_status === 'VERIFIED_SOURCE' ? {
        name: row.nutrition_source_name ?? null,
        url: row.nutrition_source_url ?? null,
        license: row.nutrition_source_license ?? null,
        checkedAt: row.nutrition_source_checked_at == null ? null : new Date(row.nutrition_source_checked_at as string | Date).toISOString(),
      } : null,
      estimate: row.nutrition_data_status === 'LLM_ESTIMATED' ? {
        provider: row.nutrition_estimate_provider, model: row.nutrition_estimate_model,
        assumptions: row.nutrition_estimate_assumptions, uncertaintyNote: row.nutrition_estimate_uncertainty_note,
        analyzedAt: row.nutrition_estimated_at,
      } : null,
    })),
  }
}

export async function listSmartMeals(userId: string, filters: { startDate: string; endDate: string; mealType?: string; search?: string; page: number; limit: number }) {
  try {
  const values: unknown[] = [userId, filters.startDate, filters.endDate]
  const clauses = ['user_id = $1', 'deleted_at IS NULL', 'logged_at >= $2::timestamptz', 'logged_at <= $3::timestamptz']
  if (filters.mealType) { values.push(filters.mealType); clauses.push(`meal_type = $${values.length}`) }
  if (filters.search) {
    values.push(`%${filters.search}%`)
    clauses.push(`EXISTS (SELECT 1 FROM public.meal_logs AS item JOIN public.food_items AS food ON food.food_id = item.food_id WHERE item.smart_group_id = meal_groups.meal_group_id AND item.user_id = meal_groups.user_id AND food.name ILIKE $${values.length})`)
  }
  const count = await requirePostgresPool().query<{ total: string }>(`SELECT count(*)::text AS total FROM public.meal_groups WHERE ${clauses.join(' AND ')}`, values)
  values.push(filters.limit, (filters.page - 1) * filters.limit)
  const groups = await requirePostgresPool().query<{ meal_group_id: string }>(
    `SELECT meal_group_id FROM public.meal_groups WHERE ${clauses.join(' AND ')} ORDER BY logged_at DESC, meal_group_id DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  )
  const client = await requirePostgresPool().connect()
  try {
    const meals = []
    for (const row of groups.rows) meals.push(await readSmartMeal(client, userId, row.meal_group_id))
    const total = Number(count.rows[0]?.total ?? 0)
    return { meals, pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) } }
  } finally { client.release() }
  } catch (error) {
    const migrationError = smartSchemaUnavailable(error)
    if (migrationError) throw migrationError
    throw error
  }
}

export async function getSmartMeal(userId: string, publicId: string) {
  try {
    const group = await requirePostgresPool().query<{ meal_group_id: string }>(`SELECT meal_group_id FROM public.meal_groups
      WHERE user_id = $1 AND public_id = $2::uuid AND deleted_at IS NULL`, [userId, publicId])
    if (!group.rows[0]) throw new AppError(404, 'SMART_MEAL_NOT_FOUND', 'Meal not found.')
    const client = await requirePostgresPool().connect()
    try { return await readSmartMeal(client, userId, group.rows[0].meal_group_id) }
    finally { client.release() }
  } catch (error) {
    const migrationError = smartSchemaUnavailable(error)
    if (migrationError) throw migrationError
    throw error
  }
}

function nutritionMetric(total: unknown, count: unknown, itemCount: number) {
  const recorded = Number(count ?? 0)
  return { total: recorded > 0 ? Number(total) : null, recordedCount: recorded, complete: itemCount > 0 && recorded === itemCount }
}

const smartAnalyticsColumns = `
  count(DISTINCT g.meal_group_id)::int AS meal_count, count(m.meal_id)::int AS item_count,
  count(s.calories)::int AS calories_count, sum(s.calories * m.quantity) AS calories_total,
  count(s.protein_g)::int AS protein_count, sum(s.protein_g * m.quantity) AS protein_total,
  count(s.carbs_g)::int AS carbs_count, sum(s.carbs_g * m.quantity) AS carbs_total,
  count(s.fat_g)::int AS fat_count, sum(s.fat_g * m.quantity) AS fat_total,
  count(*) FILTER (WHERE s.nutrition_data_status = 'VERIFIED_SOURCE')::int AS verified_count,
  count(*) FILTER (WHERE s.nutrition_data_status = 'LLM_ESTIMATED')::int AS estimated_count,
  count(*) FILTER (WHERE s.nutrition_data_status IN ('UNKNOWN', 'USER_ENTERED'))::int AS unknown_count
`

const smartAnalyticsQuery = `
  SELECT ${smartAnalyticsColumns}
  FROM public.meal_groups g
  LEFT JOIN public.meal_logs m ON m.smart_group_id = g.meal_group_id AND m.user_id = g.user_id
  LEFT JOIN public.meal_nutrition_snapshots s ON s.meal_id = m.meal_id
  WHERE g.user_id = $1 AND g.deleted_at IS NULL AND g.logged_at >= $2::timestamptz AND g.logged_at <= $3::timestamptz
`

export async function getSmartMealAnalytics(userId: string, range: { startDate: string; endDate: string; timezone: string }) {
  try {
    const pool = requirePostgresPool()
    const [totals, daily, byMealType] = await Promise.all([
      pool.query<Record<string, unknown>>(smartAnalyticsQuery, [userId, range.startDate, range.endDate]),
      pool.query<Record<string, unknown>>(`SELECT to_char(g.logged_at AT TIME ZONE $4, 'YYYY-MM-DD') AS date,
        ${smartAnalyticsColumns}
        FROM public.meal_groups g LEFT JOIN public.meal_logs m ON m.smart_group_id = g.meal_group_id AND m.user_id = g.user_id
        LEFT JOIN public.meal_nutrition_snapshots s ON s.meal_id = m.meal_id
        WHERE g.user_id = $1 AND g.deleted_at IS NULL AND g.logged_at >= $2::timestamptz AND g.logged_at <= $3::timestamptz
        GROUP BY 1 ORDER BY 1`, [userId, range.startDate, range.endDate, range.timezone]),
      pool.query<Record<string, unknown>>(`SELECT g.meal_type, ${smartAnalyticsColumns}
        FROM public.meal_groups g LEFT JOIN public.meal_logs m ON m.smart_group_id = g.meal_group_id AND m.user_id = g.user_id
        LEFT JOIN public.meal_nutrition_snapshots s ON s.meal_id = m.meal_id
        WHERE g.user_id = $1 AND g.deleted_at IS NULL AND g.logged_at >= $2::timestamptz AND g.logged_at <= $3::timestamptz
        GROUP BY g.meal_type ORDER BY g.meal_type`, [userId, range.startDate, range.endDate]),
    ])
    const mapRow = (row: Record<string, unknown>) => {
      const itemCount = Number(row.item_count ?? 0)
      return {
        mealCount: Number(row.meal_count ?? 0), itemCount,
        caloriesKcal: nutritionMetric(row.calories_total, row.calories_count, itemCount),
        proteinG: nutritionMetric(row.protein_total, row.protein_count, itemCount),
        carbohydratesG: nutritionMetric(row.carbs_total, row.carbs_count, itemCount),
        fatG: nutritionMetric(row.fat_total, row.fat_count, itemCount),
        provenance: {
          verifiedCount: Number(row.verified_count ?? 0),
          estimatedCount: Number(row.estimated_count ?? 0),
          unknownCount: Number(row.unknown_count ?? 0),
        },
      }
    }
    const totalRow = totals.rows[0] ?? {}
    const dailyRows = daily.rows.map((row) => ({ date: row.date, ...mapRow(row) }))
    const breakdown = byMealType.rows.map((row) => ({ mealType: row.meal_type, ...mapRow(row) }))
    return { source: 'POSTGRESQL_SMART_MEAL_GROUPS', timezone: range.timezone, period: { startDate: range.startDate, endDate: range.endDate }, summary: mapRow(totalRow), daily: dailyRows, mealTypeBreakdown: breakdown }
  } catch (error) {
    const migrationError = smartSchemaUnavailable(error)
    if (migrationError) throw migrationError
    throw error
  }
}
