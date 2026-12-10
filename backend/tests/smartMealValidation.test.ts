import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseNutritionProviderContent } from '../app/services/nutritionEstimationService.js'
import { mapNutritionSnapshotValues } from '../app/repositories/postgres/smartMealsRepository.js'
import { analyzeNutritionSchema, smartMealListQuerySchema, smartMealWriteSchema } from '../app/validators/smartMeal.js'
import { AppError } from '../app/utils/AppError.js'

const nutrientKeys = [
  'saturatedFatG', 'monounsaturatedFatG', 'polyunsaturatedFatG', 'transFatG',
  'fiberG', 'totalSugarsG', 'addedSugarsG', 'cholesterolMg', 'sodiumMg',
  'potassiumMg', 'calciumMg', 'ironMg', 'magnesiumMg', 'zincMg', 'vitaminA',
  'vitaminC', 'vitaminD', 'vitaminE', 'vitaminB12', 'folate',
] as const

const validNutrition = () => ({
  caloriesKcal: 240,
  proteinG: 8,
  carbohydratesG: 30,
  totalFatG: 9,
  ...Object.fromEntries(nutrientKeys.map((key) => [key, null])),
})

const analysisInput = analyzeNutritionSchema.parse({
  foodName: 'Vegetable pulao',
  serving: { quantity: 200, unit: 'g' },
  preparationMethod: 'Cooked',
  ingredients: ['rice', 'vegetables'],
})

test('nutrition provider parser returns strict normalized nutrition and preserves unavailable nutrients as null', () => {
  const result = parseNutritionProviderContent(JSON.stringify({
    ...validNutrition(),
    assumptions: ['Recipe proportions were not provided.'],
    uncertainty_note: 'Preparation may vary.',
  }), analysisInput, '3ee02f78-7c97-4d87-8b70-7fd045ad9a43', 'provider/model')
  assert.equal(result.status, 'ESTIMATED')
  assert.equal(result.nutrition.caloriesKcal, 240)
  assert.equal(result.nutrition.vitaminA, null)
  assert.equal('assumptions' in result.nutrition, false)
  assert.deepEqual(result.assumptions, ['Recipe proportions were not provided.'])
  assert.equal(result.model, 'provider/model')
})

test('snake-case estimates for common meals retain all 24 fields through snapshot mapping', () => {
  const wireNutrition = {
    calories: 180, protein_g: 6, carbs_g: 28, fat_g: 5,
    saturated_fat_g: 0.5, monounsaturated_fat_g: 0.6, polyunsaturated_fat_g: 0.4, trans_fat_g: null,
    dietary_fiber_g: 2, total_sugars_g: 1, added_sugars_g: null, cholesterol_mg: 0,
    sodium_mg: 120, potassium_mg: 100, calcium_mg: 50, iron_mg: 1,
    magnesium_mg: 20, zinc_mg: 0.5, vitamin_a_ug: 10, vitamin_c_mg: 5,
    vitamin_d_ug: null, vitamin_e_mg: 0.5, vitamin_b12_ug: null, folate_ug: 20,
    assumptions: ['Synthetic fixture values; not a nutrition claim.'],
    uncertainty_note: 'Recipe proportions vary.',
  }
  const snapshotColumns = [
    ['calories', 'caloriesKcal'], ['protein_g', 'proteinG'], ['carbs_g', 'carbohydratesG'], ['fat_g', 'totalFatG'],
    ['saturated_fat_g', 'saturatedFatG'], ['monounsaturated_fat_g', 'monounsaturatedFatG'],
    ['polyunsaturated_fat_g', 'polyunsaturatedFatG'], ['trans_fat_g', 'transFatG'],
    ['fiber_g', 'fiberG'], ['sugar_g', 'totalSugarsG'], ['added_sugars_g', 'addedSugarsG'],
    ['cholesterol_mg', 'cholesterolMg'], ['sodium_mg', 'sodiumMg'], ['potassium_mg', 'potassiumMg'],
    ['calcium_mg', 'calciumMg'], ['iron_mg', 'ironMg'], ['magnesium_mg', 'magnesiumMg'], ['zinc_mg', 'zincMg'],
    ['vitamin_a_ug', 'vitaminA'], ['vitamin_c_mg', 'vitaminC'], ['vitamin_d_ug', 'vitaminD'],
    ['vitamin_e_mg', 'vitaminE'], ['vitamin_b12_ug', 'vitaminB12'], ['vitamin_b9_ug', 'folate'],
  ] as const
  const foods = ['Plain idli', 'Masala dosa', 'Rice and dal', 'Paneer curry', 'Chicken curry']

  for (const foodName of foods) {
    const input = analyzeNutritionSchema.parse({ foodName, serving: { quantity: 100, unit: 'g' } })
    const result = parseNutritionProviderContent(wireNutrition, input, '3ee02f78-7c97-4d87-8b70-7fd045ad9a43', 'provider/model')
    const mapped = mapNutritionSnapshotValues(
      { source: 'MANUAL', foodName, category: 'Test', quantity: 100, servingUnit: 'g' },
      { nutrition_data_status: 'UNKNOWN' },
      result.nutrition,
    )

    assert.equal(result.foodName, foodName)
    assert.equal(mapped.status, 'LLM_ESTIMATED')
    for (const [column, key] of snapshotColumns) {
      const sourceValue = result.nutrition[key]
      assert.equal(mapped.values[column], sourceValue === null ? null : sourceValue / 100, `${foodName}: ${column}`)
    }
  }
})

test('nutrition provider parser accepts a validated structured object and rejects non-object structures', () => {
  const id = '3ee02f78-7c97-4d87-8b70-7fd045ad9a43'
  const result = parseNutritionProviderContent({
    ...validNutrition(),
    assumptions: [],
    uncertainty_note: null,
  }, analysisInput, id, 'provider/model')
  assert.equal(result.nutrition.caloriesKcal, 240)
  for (const invalid of [null, ['not', 'an', 'object'], 3, { ...validNutrition(), extra: true }]) {
    assert.throws(() => parseNutritionProviderContent(invalid, analysisInput, id, 'provider/model'),
      (error: unknown) => error instanceof AppError && error.code === 'NUTRITION_PROVIDER_INVALID_RESPONSE')
  }
})

test('nutrition provider parser rejects malformed, missing-core, extra-key, negative and non-finite results', () => {
  const id = '3ee02f78-7c97-4d87-8b70-7fd045ad9a43'
  const cases = [
    'not-json',
    JSON.stringify({ ...validNutrition(), caloriesKcal: undefined }),
    JSON.stringify({ ...validNutrition(), unexpected: 'value' }),
    JSON.stringify({ ...validNutrition(), sodiumMg: -1 }),
    JSON.stringify({ ...validNutrition(), proteinG: Number.POSITIVE_INFINITY }),
  ]
  for (const value of cases) {
    assert.throws(() => parseNutritionProviderContent(value, analysisInput, id, 'provider/model'), (error: unknown) =>
      error instanceof AppError && error.code === 'NUTRITION_PROVIDER_INVALID_RESPONSE')
  }
  assert.throws(() => parseNutritionProviderContent('x'.repeat(24_001), analysisInput, id, 'provider/model'), AppError)
})

test('nutrition provider parser rejects inconsistent fat subtypes and added-sugar totals', () => {
  const id = '3ee02f78-7c97-4d87-8b70-7fd045ad9a43'
  for (const invalid of [
    { ...validNutrition(), totalFatG: 4, saturatedFatG: 2, monounsaturatedFatG: 2, polyunsaturatedFatG: 1 },
    { ...validNutrition(), totalSugarsG: 2, addedSugarsG: 3 },
  ]) {
    assert.throws(() => parseNutritionProviderContent(JSON.stringify({ ...invalid, assumptions: [], uncertainty_note: null }), analysisInput, id, 'provider/model'),
      (error: unknown) => error instanceof AppError && error.code === 'NUTRITION_PROVIDER_INVALID_RESPONSE')
  }
})

test('nutrition request validation rejects invalid serving and unknown client fields', () => {
  assert.equal(analyzeNutritionSchema.safeParse(analysisInput).success, true)
  assert.equal(analyzeNutritionSchema.safeParse({ ...analysisInput, foodPublicId: 'food_3ee02f78-7c97-4d87-8b70-7fd045ad9a43' }).success, false)
  assert.equal(analyzeNutritionSchema.safeParse({ ...analysisInput, serving: { quantity: -1, unit: 'g' } }).success, false)
  assert.equal(analyzeNutritionSchema.safeParse({ ...analysisInput, caloriesKcal: 1 }).success, false)
  assert.equal(analyzeNutritionSchema.safeParse({ ...analysisInput, serving: { quantity: 1, unit: 'handful' } }).success, false)
})

test('smart meal validation accepts catalog/manual items while rejecting client nutrition and reused analysis IDs', () => {
  const meal = {
    mealType: 'LUNCH',
    loggedAt: '2026-12-09T12:30:00.000Z',
    items: [
      { source: 'CATALOG', foodPublicId: 'food_3ee02f78-7c97-4d87-8b70-7fd045ad9a43', quantity: 1, servingUnit: '1 bowl' },
      { source: 'MANUAL', foodName: 'Homemade upma', category: 'Breakfast', quantity: 200, servingUnit: 'g' },
    ],
  }
  assert.equal(smartMealWriteSchema.safeParse(meal).success, true)
  assert.equal(smartMealWriteSchema.safeParse({ ...meal, logType: 'UNPLANNED' }).success, false)
  assert.equal(smartMealWriteSchema.safeParse({ ...meal, logType: 'UNPLANNED', eatingCue: 'HUNGRY', eatingCueDetail: 'CRAVINGS' }).success, false)
  assert.equal(smartMealWriteSchema.safeParse({ ...meal, items: [{ ...meal.items[0], calories: 12 }] }).success, false)
  const analysisId = '3ee02f78-7c97-4d87-8b70-7fd045ad9a43'
  assert.equal(smartMealWriteSchema.safeParse({
    ...meal,
    items: [
      { ...meal.items[0], analysisId },
      { source: 'MANUAL', foodName: 'Other', category: 'Snack', quantity: 1, servingUnit: 'cup', analysisId },
    ],
  }).success, false)
})

test('nutrition provider parser handles fenced JSON and rejects empty or incomplete text responses', () => {
  const id = '3ee02f78-7c97-4d87-8b70-7fd045ad9a43'
  const fenced = `\`\`\`json\n${JSON.stringify({ ...validNutrition(), assumptions: [], uncertainty_note: null })}\n\`\`\``
  const parsed = parseNutritionProviderContent(fenced, analysisInput, id, 'nvidia/nemotron-3.5-super-vl:free')
  assert.equal(parsed.nutrition.caloriesKcal, 240)
  assert.equal(parsed.model, 'nvidia/nemotron-3.5-super-vl:free')

  for (const emptyOrBad of ['', '   ', '```json\n```', JSON.stringify({ ...validNutrition(), caloriesKcal: null })]) {
    assert.throws(() => parseNutritionProviderContent(emptyOrBad, analysisInput, id, 'provider/model'),
      (error: unknown) => error instanceof AppError && error.code === 'NUTRITION_PROVIDER_INVALID_RESPONSE')
  }
})

test('Smart meal date-range validation rejects reversed and malformed boundaries', () => {
  const valid = { startDate: '2026-12-09T00:00:00.000Z', endDate: '2026-12-10T00:00:00.000Z' }
  assert.equal(smartMealListQuerySchema.safeParse(valid).success, true)
  assert.equal(smartMealListQuerySchema.safeParse({ ...valid, startDate: '2026-12-11T00:00:00.000Z' }).success, false)
  assert.equal(smartMealListQuerySchema.safeParse({ ...valid, endDate: 'invalid' }).success, false)
})

test('meal type and time validation enforces breakfast, lunch, dinner, and snack windows', () => {
  const baseItems = [{ source: 'MANUAL' as const, foodName: 'Idli', category: 'Meal', quantity: 1, servingUnit: 'serving' }]
  assert.equal(smartMealWriteSchema.safeParse({ mealType: 'BREAKFAST', loggedAt: '2026-12-10T07:00:00.000Z', timezone: 'UTC', items: baseItems }).success, true)
  assert.equal(smartMealWriteSchema.safeParse({ mealType: 'BREAKFAST', loggedAt: '2026-12-10T13:00:00.000Z', timezone: 'UTC', items: baseItems }).success, false)
  assert.equal(smartMealWriteSchema.safeParse({ mealType: 'LUNCH', loggedAt: '2026-12-10T13:00:00.000Z', timezone: 'UTC', items: baseItems }).success, true)
  assert.equal(smartMealWriteSchema.safeParse({ mealType: 'LUNCH', loggedAt: '2026-12-10T08:00:00.000Z', timezone: 'UTC', items: baseItems }).success, false)
  assert.equal(smartMealWriteSchema.safeParse({ mealType: 'DINNER', loggedAt: '2026-12-10T20:00:00.000Z', timezone: 'UTC', items: baseItems }).success, true)
  assert.equal(smartMealWriteSchema.safeParse({ mealType: 'DINNER', loggedAt: '2026-12-10T14:00:00.000Z', timezone: 'UTC', items: baseItems }).success, false)
  assert.equal(smartMealWriteSchema.safeParse({ mealType: 'SNACK', loggedAt: '2026-12-10T02:00:00.000Z', timezone: 'UTC', items: baseItems }).success, true)
  assert.equal(smartMealWriteSchema.safeParse({ mealType: 'BREAKFAST', loggedAt: '2026-12-10T02:30:00.000Z', timezone: 'Asia/Kolkata', items: baseItems }).success, true)
})

