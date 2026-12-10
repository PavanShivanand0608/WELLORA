import { z } from 'zod'

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}, 'Must be a valid YYYY-MM-DD date.')
const nutritionValue = z.number().finite().min(0)
const foodText = (max: number) => z.string().trim().min(1).max(max)
const optionalNutrientValue = z.number().finite().min(0).max(100_000).nullable().optional()
const micronutrientsSchema = z.strictObject({
  vitaminA_ug: optionalNutrientValue,
  vitaminB1_mg: optionalNutrientValue,
  vitaminB2_mg: optionalNutrientValue,
  vitaminB3_mg: optionalNutrientValue,
  vitaminB5_mg: optionalNutrientValue,
  vitaminB6_mg: optionalNutrientValue,
  vitaminB7_ug: optionalNutrientValue,
  vitaminB9_ug: optionalNutrientValue,
  vitaminB12_ug: optionalNutrientValue,
  vitaminC_mg: optionalNutrientValue,
  vitaminD_ug: optionalNutrientValue,
  vitaminE_mg: optionalNutrientValue,
  vitaminK_ug: optionalNutrientValue,
  calcium_mg: optionalNutrientValue,
  iron_mg: optionalNutrientValue,
  magnesium_mg: optionalNutrientValue,
  potassium_mg: optionalNutrientValue,
  zinc_mg: optionalNutrientValue,
  phosphorus_mg: optionalNutrientValue,
  selenium_ug: optionalNutrientValue,
  copper_mg: optionalNutrientValue,
  manganese_mg: optionalNutrientValue,
  cholesterol_mg: optionalNutrientValue,
  water_g: optionalNutrientValue,
}).partial()

export const healthGoalPatchSchema = z.strictObject({
  goalType: z.enum(['LOSE', 'MAINTAIN', 'GAIN']).optional(),
  dailyCalories: z.number().finite().min(1).max(100_000).nullable().optional(),
  proteinG: nutritionValue.max(10_000).nullable().optional(),
  carbsG: nutritionValue.max(10_000).nullable().optional(),
  fatG: nutritionValue.max(10_000).nullable().optional(),
  fiberG: nutritionValue.max(10_000).nullable().optional(),
  startDate: dateKey.optional(),
  endDate: dateKey.nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one health-goal field.')

const foodItemShape = {
  name: foodText(180),
  category: foodText(80),
  servingLabel: foodText(80),
  servingG: z.number().finite().positive().max(100_000),
  calories: nutritionValue.max(1_000_000),
  proteinG: nutritionValue.max(100_000),
  carbsG: nutritionValue.max(100_000),
  fatG: nutritionValue.max(100_000),
  fiberG: nutritionValue.max(100_000),
  sugarG: nutritionValue.max(100_000),
  sodiumMg: nutritionValue.max(1_000_000),
  micronutrients: micronutrientsSchema.optional(),
}

export const createFoodItemSchema = z.strictObject(foodItemShape)
export const updateFoodItemSchema = z.strictObject(foodItemShape).partial()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one food-item field.')

export const foodItemQuerySchema = z.strictObject({
  search: z.string().trim().max(180).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  sort: z.enum(['asc', 'desc']).default('asc'),
})

const mealWriteShape = {
  foodId: z.string().regex(/^[1-9]\d*$/, 'Food item ID must be a positive integer.'),
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']),
  quantity: z.number().finite().positive().max(100_000),
  loggedAt: z.string().datetime({ offset: true }),
  context: z.string().trim().max(1_000).nullable().optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
}

export const createPostgresMealSchema = z.strictObject(mealWriteShape)
export const replacePostgresMealSchema = z.strictObject(mealWriteShape)

export const postgresMealQuerySchema = z.strictObject({
  date: dateKey.optional(),
  startDate: z.string().datetime({ offset: true }).optional(),
  endDate: z.string().datetime({ offset: true }).optional(),
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']).optional(),
  search: z.string().trim().max(180).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  sort: z.enum(['asc', 'desc']).default('desc'),
}).superRefine((query, context) => {
  if (query.date && (query.startDate || query.endDate)) {
    context.addIssue({ code: 'custom', path: ['date'], message: 'Use either date or a date range, not both.' })
  }
  if ((query.startDate && !query.endDate) || (!query.startDate && query.endDate)) {
    context.addIssue({ code: 'custom', path: ['startDate'], message: 'Provide both startDate and endDate.' })
  }
  if (query.startDate && query.endDate && Date.parse(query.startDate) > Date.parse(query.endDate)) {
    context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
  }
})

export const nutritionDetailsQuerySchema = z.strictObject({
  startDate: z.string().datetime({ offset: true }),
  endDate: z.string().datetime({ offset: true }),
  timezone: z.string().trim().min(1).max(80).refine((value) => {
    try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true } catch { return false }
  }, 'Enter a valid IANA time zone.'),
}).superRefine((query, context) => {
  const start = Date.parse(query.startDate)
  const end = Date.parse(query.endDate)
  if (start > end) context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
  if (end - start > 184 * 86_400_000) context.addIssue({ code: 'custom', path: ['endDate'], message: 'A nutrition-detail range may not exceed 184 days.' })
})

export type HealthGoalPatchInput = z.infer<typeof healthGoalPatchSchema>
export type CreateFoodItemInput = z.infer<typeof createFoodItemSchema>
export type UpdateFoodItemInput = z.infer<typeof updateFoodItemSchema>
export type FoodItemQuery = z.infer<typeof foodItemQuerySchema>
export type CreatePostgresMealInput = z.infer<typeof createPostgresMealSchema>
export type PostgresMealQuery = z.infer<typeof postgresMealQuerySchema>
export type NutritionDetailsQuery = z.infer<typeof nutritionDetailsQuerySchema>

const instantRange = z.strictObject({
  startDate: z.string().datetime({ offset: true }).optional(),
  endDate: z.string().datetime({ offset: true }).optional(),
}).superRefine((query, context) => {
  if ((query.startDate && !query.endDate) || (!query.startDate && query.endDate)) {
    context.addIssue({ code: 'custom', path: ['startDate'], message: 'Provide both startDate and endDate.' })
  }
  if (query.startDate && query.endDate && Date.parse(query.startDate) > Date.parse(query.endDate)) {
    context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
  }
})

const pageQuery = { page: z.coerce.number().int().min(1).max(1_000_000).default(1), limit: z.coerce.number().int().min(1).max(100).default(50), sort: z.enum(['asc', 'desc']).default('desc') }
const id = z.string().regex(/^[1-9]\d*$/, 'ID must be a positive integer.')
const loggedAt = z.string().datetime({ offset: true })

export const exerciseLogWriteSchema = z.strictObject({
  activityType: foodText(80),
  durationMin: z.number().finite().positive().max(1440),
  caloriesBurned: z.number().finite().min(0).max(100_000),
  loggedAt,
})
export const exerciseLogPatchSchema = exerciseLogWriteSchema.partial().refine((value) => Object.keys(value).length > 0, 'Provide at least one exercise field.')
export const exerciseLogQuerySchema = z.strictObject({
  ...instantRange.shape,
  activityType: z.string().trim().min(1).max(80).optional(),
  ...pageQuery,
}).superRefine((query, context) => {
  if ((query.startDate && !query.endDate) || (!query.startDate && query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'Provide both startDate and endDate.' })
  if (query.startDate && query.endDate && Date.parse(query.startDate) > Date.parse(query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
})

export const bodyMetricWriteSchema = z.strictObject({
  weightKg: z.number().finite().positive().max(1000),
  heightCm: z.number().finite().min(50).max(250).nullable().optional(),
  bodyFatPct: z.number().finite().min(0).max(100).nullable().optional(),
  waistCm: z.number().finite().positive().max(1000).nullable().optional(),
  recordedAt: loggedAt,
})
export const bodyMetricPatchSchema = bodyMetricWriteSchema.partial().refine((value) => Object.keys(value).length > 0, 'Provide at least one body-measurement field.')
export const bodyMetricQuerySchema = z.strictObject({ ...instantRange.shape, ...pageQuery }).superRefine((query, context) => {
  if ((query.startDate && !query.endDate) || (!query.startDate && query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'Provide both startDate and endDate.' })
  if (query.startDate && query.endDate && Date.parse(query.startDate) > Date.parse(query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
})

const waterIntakeFields = {
  amountMl: z.number().finite().positive().max(100_000),
  loggedAt,
  notes: z.string().trim().max(500).nullable().optional(),
}
export const waterIntakeWriteSchema = z.strictObject(waterIntakeFields)
export const waterIntakePatchSchema = z.strictObject({
  amountMl: waterIntakeFields.amountMl.optional(),
  loggedAt: waterIntakeFields.loggedAt.optional(),
  notes: waterIntakeFields.notes,
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one water-intake field.')
export const waterIntakeQuerySchema = z.strictObject({ ...instantRange.shape, ...pageQuery }).superRefine((query, context) => {
  if ((query.startDate && !query.endDate) || (!query.startDate && query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'Provide both startDate and endDate.' })
  if (query.startDate && query.endDate && Date.parse(query.startDate) > Date.parse(query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
})

const mealPlanFields = {
  title: foodText(180),
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']),
  plannedFor: loggedAt,
  notes: z.string().trim().max(1000).nullable().optional(),
}
export const mealPlanWriteSchema = z.strictObject(mealPlanFields)
export const mealPlanPatchSchema = z.strictObject({
  title: mealPlanFields.title.optional(),
  mealType: mealPlanFields.mealType.optional(),
  plannedFor: mealPlanFields.plannedFor.optional(),
  notes: mealPlanFields.notes,
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one meal-plan field.')
export const mealPlanQuerySchema = z.strictObject({
  ...instantRange.shape,
  mealType: mealPlanFields.mealType.optional(),
  ...pageQuery,
}).superRefine((query, context) => {
  if ((query.startDate && !query.endDate) || (!query.startDate && query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'Provide both startDate and endDate.' })
  if (query.startDate && query.endDate && Date.parse(query.startDate) > Date.parse(query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
  if (query.startDate && query.endDate && Date.parse(query.endDate) - Date.parse(query.startDate) > 93 * 86_400_000) context.addIssue({ code: 'custom', path: ['endDate'], message: 'A meal-plan range may not exceed 93 days.' })
})

export const nutrientAlertQuerySchema = z.strictObject({
  nutrient: z.enum(['CALORIES', 'PROTEIN', 'CARBS', 'FAT', 'FIBER']).optional(),
  status: z.enum(['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED']).optional(),
  ...instantRange.shape,
  ...pageQuery,
}).superRefine((query, context) => {
  if ((query.startDate && !query.endDate) || (!query.startDate && query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'Provide both startDate and endDate.' })
  if (query.startDate && query.endDate && Date.parse(query.startDate) > Date.parse(query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
})
export const nutrientAlertStatusSchema = z.strictObject({ status: z.enum(['ACKNOWLEDGED', 'RESOLVED']) })

const patternFields = {
  weekStart: dateKey,
  patternType: foodText(120),
  description: foodText(2000),
  evidenceCount: z.number().int().min(1).max(1_000_000),
  confidence: z.number().finite().min(0).max(1),
  keyNutrientGap: z.string().trim().max(180).nullable().optional(),
}
export const hungerPatternWriteSchema = z.strictObject(patternFields)
export const hungerPatternPatchSchema = z.strictObject({
  weekStart: patternFields.weekStart.optional(),
  patternType: patternFields.patternType.optional(),
  description: patternFields.description.optional(),
  evidenceCount: patternFields.evidenceCount.optional(),
  confidence: patternFields.confidence.optional(),
  keyNutrientGap: patternFields.keyNutrientGap,
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one hunger-pattern field.')
export const hungerPatternQuerySchema = z.strictObject({
  startDate: dateKey.optional(),
  endDate: dateKey.optional(),
  patternType: z.string().trim().min(1).max(120).optional(),
  ...pageQuery,
}).superRefine((query, context) => {
  if ((query.startDate && !query.endDate) || (!query.startDate && query.endDate)) context.addIssue({ code: 'custom', path: ['startDate'], message: 'Provide both startDate and endDate.' })
  if (query.startDate && query.endDate && query.startDate > query.endDate) context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
})

export type ExerciseLogWriteInput = z.infer<typeof exerciseLogWriteSchema>
export type ExerciseLogPatchInput = z.infer<typeof exerciseLogPatchSchema>
export type ExerciseLogQuery = z.infer<typeof exerciseLogQuerySchema>
export type BodyMetricWriteInput = z.infer<typeof bodyMetricWriteSchema>
export type BodyMetricPatchInput = z.infer<typeof bodyMetricPatchSchema>
export type BodyMetricQuery = z.infer<typeof bodyMetricQuerySchema>
export type WaterIntakeWriteInput = z.infer<typeof waterIntakeWriteSchema>
export type WaterIntakePatchInput = z.infer<typeof waterIntakePatchSchema>
export type WaterIntakeQuery = z.infer<typeof waterIntakeQuerySchema>
export type MealPlanWriteInput = z.infer<typeof mealPlanWriteSchema>
export type MealPlanPatchInput = z.infer<typeof mealPlanPatchSchema>
export type MealPlanQuery = z.infer<typeof mealPlanQuerySchema>
export type NutrientAlertQuery = z.infer<typeof nutrientAlertQuerySchema>
export type HungerPatternWriteInput = z.infer<typeof hungerPatternWriteSchema>
export type HungerPatternPatchInput = z.infer<typeof hungerPatternPatchSchema>
export type HungerPatternQuery = z.infer<typeof hungerPatternQuerySchema>
