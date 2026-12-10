import { z } from 'zod'
import { validateMealTimeForType } from '../utils/mealTimeRules.js'

const foodName = z.string().trim().min(1).max(180)
const unit = z.string().trim().min(1).max(60).refine((value) =>
  /(^|[^a-z])(g|grams?|ml|millilit(?:er|re)s?|pieces?|cups?|tbsp|tsp|slices?|bowls?|plates?|servings?)([^a-z]|$)/i.test(value),
  'Choose a supported unit such as g, ml, piece, cup, slice, bowl, or serving.',
)
const positiveQuantity = z.number().finite().positive().max(100_000)
const nonNegative = z.number().finite().min(0).max(1_000_000).nullable()

export const nutritionEstimateSchema = z.strictObject({
  caloriesKcal: z.number().finite().min(0).max(1_000_000),
  proteinG: z.number().finite().min(0).max(100_000),
  carbohydratesG: z.number().finite().min(0).max(100_000),
  totalFatG: z.number().finite().min(0).max(100_000),
  saturatedFatG: nonNegative,
  monounsaturatedFatG: nonNegative,
  polyunsaturatedFatG: nonNegative,
  transFatG: nonNegative,
  fiberG: nonNegative,
  totalSugarsG: nonNegative,
  addedSugarsG: nonNegative,
  cholesterolMg: nonNegative,
  sodiumMg: nonNegative,
  potassiumMg: nonNegative,
  calciumMg: nonNegative,
  ironMg: nonNegative,
  magnesiumMg: nonNegative,
  zincMg: nonNegative,
  vitaminA: nonNegative,
  vitaminC: nonNegative,
  vitaminD: nonNegative,
  vitaminE: nonNegative,
  vitaminB12: nonNegative,
  folate: nonNegative,
}).superRefine((nutrition, context) => {
  const fatParts = [nutrition.saturatedFatG, nutrition.monounsaturatedFatG, nutrition.polyunsaturatedFatG, nutrition.transFatG]
    .filter((value): value is number => value !== null)
  if (fatParts.length > 0 && fatParts.reduce((sum, value) => sum + value, 0) > nutrition.totalFatG + 0.05) {
    context.addIssue({ code: 'custom', path: ['totalFatG'], message: 'Fat subtypes cannot exceed total fat.' })
  }
  if (nutrition.addedSugarsG !== null && nutrition.totalSugarsG !== null && nutrition.addedSugarsG > nutrition.totalSugarsG + 0.05) {
    context.addIssue({ code: 'custom', path: ['addedSugarsG'], message: 'Added sugars cannot exceed total sugars.' })
  }
})

export const analyzeNutritionSchema = z.strictObject({
  foodName,
  serving: z.strictObject({ quantity: positiveQuantity, unit }),
  preparationMethod: z.string().trim().max(180).optional(),
  ingredients: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
})

const catalogItem = z.strictObject({
  source: z.literal('CATALOG'),
  foodPublicId: z.string().regex(/^food_[0-9a-f-]{36}$/i),
  quantity: positiveQuantity,
  servingUnit: unit,
  analysisId: z.string().uuid().optional(),
})
const manualItem = z.strictObject({
  source: z.literal('MANUAL'),
  foodName,
  category: z.string().trim().min(1).max(80),
  quantity: positiveQuantity,
  servingUnit: unit,
  analysisId: z.string().uuid().optional(),
})

export const smartMealWriteSchema = z.strictObject({
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']),
  logType: z.enum(['REGULAR', 'UNPLANNED']).default('REGULAR'),
  loggedAt: z.string().datetime({ offset: true }),
  timezone: z.string().trim().min(1).max(80).refine((value) => {
    try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false }
  }, 'Use a valid IANA timezone.').optional(),
  notes: z.string().trim().max(2_000).optional(),
  eatingCue: z.enum(['HUNGRY', 'CRAVING', 'OVERATE', 'JUST_BECAUSE']).optional(),
  eatingCueDetail: z.enum(['PHYSICAL_HUNGER', 'CRAVINGS', 'STRESS', 'BOREDOM', 'EMOTIONAL_EATING', 'SOCIAL_OCCASION', 'CONVENIENCE', 'OTHER']).optional(),
  context: z.string().trim().max(1_000).optional(),
  hungerLevel: z.number().int().min(1).max(5).optional(),
  moodBefore: z.string().trim().max(80).optional(),
  moodAfter: z.string().trim().max(80).optional(),
  items: z.array(z.discriminatedUnion('source', [catalogItem, manualItem])).min(1).max(20),
}).superRefine((input, context) => {
  const used = input.items.flatMap((item) => item.analysisId ? [item.analysisId] : [])
  if (new Set(used).size !== used.length) context.addIssue({ code: 'custom', path: ['items'], message: 'Each nutrition analysis can be used for one food item only.' })
  if (input.logType === 'UNPLANNED' && !input.eatingCue) context.addIssue({ code: 'custom', path: ['eatingCue'], message: 'Select an eating cue for an unplanned meal.' })
  if (input.logType === 'REGULAR' && (input.eatingCue || input.eatingCueDetail || input.context || input.hungerLevel || input.moodBefore || input.moodAfter)) {
    context.addIssue({ code: 'custom', path: ['logType'], message: 'Eating cue and context fields are only valid for unplanned meals.' })
  }
  const detailToCue: Record<string, string> = {
    PHYSICAL_HUNGER: 'HUNGRY', CRAVINGS: 'CRAVING', STRESS: 'JUST_BECAUSE', BOREDOM: 'JUST_BECAUSE',
    EMOTIONAL_EATING: 'JUST_BECAUSE', SOCIAL_OCCASION: 'JUST_BECAUSE', CONVENIENCE: 'JUST_BECAUSE', OTHER: 'JUST_BECAUSE',
  }
  if (input.eatingCueDetail && detailToCue[input.eatingCueDetail] !== input.eatingCue) context.addIssue({ code: 'custom', path: ['eatingCueDetail'], message: 'The detailed cue must match the selected cue category.' })
  if (input.eatingCue === 'OVERATE' && input.eatingCueDetail) context.addIssue({ code: 'custom', path: ['eatingCueDetail'], message: 'This cue does not use a detailed cue value.' })
  const mealTimeError = validateMealTimeForType(input.mealType, input.loggedAt, input.timezone)
  if (mealTimeError) context.addIssue({ code: 'custom', path: ['loggedAt'], message: mealTimeError })
})

export const smartMealUpdateSchema = z.strictObject({
  expectedRevision: z.number().int().positive(),
  ...smartMealWriteSchema.shape,
}).superRefine((input, context) => {
  if (input.logType === 'UNPLANNED' && !input.eatingCue) context.addIssue({ code: 'custom', path: ['eatingCue'], message: 'Select an eating cue for an unplanned meal.' })
  if (input.logType === 'REGULAR' && (input.eatingCue || input.eatingCueDetail || input.context || input.hungerLevel || input.moodBefore || input.moodAfter)) context.addIssue({ code: 'custom', path: ['logType'], message: 'Eating cue and context fields are only valid for unplanned meals.' })
  const detailToCue: Record<string, string> = { PHYSICAL_HUNGER: 'HUNGRY', CRAVINGS: 'CRAVING', STRESS: 'JUST_BECAUSE', BOREDOM: 'JUST_BECAUSE', EMOTIONAL_EATING: 'JUST_BECAUSE', SOCIAL_OCCASION: 'JUST_BECAUSE', CONVENIENCE: 'JUST_BECAUSE', OTHER: 'JUST_BECAUSE' }
  if (input.eatingCueDetail && detailToCue[input.eatingCueDetail] !== input.eatingCue) context.addIssue({ code: 'custom', path: ['eatingCueDetail'], message: 'The detailed cue must match the selected cue category.' })
  if (input.eatingCue === 'OVERATE' && input.eatingCueDetail) context.addIssue({ code: 'custom', path: ['eatingCueDetail'], message: 'This cue does not use a detailed cue value.' })
  const used = input.items.flatMap((item) => item.analysisId ? [item.analysisId] : [])
  if (new Set(used).size !== used.length) context.addIssue({ code: 'custom', path: ['items'], message: 'Each nutrition analysis can be used for one food item only.' })
  const mealTimeError = validateMealTimeForType(input.mealType, input.loggedAt, input.timezone)
  if (mealTimeError) context.addIssue({ code: 'custom', path: ['loggedAt'], message: mealTimeError })
})

export const smartMealListQuerySchema = z.strictObject({
  startDate: z.string().datetime({ offset: true }),
  endDate: z.string().datetime({ offset: true }),
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']).optional(),
  search: z.string().trim().max(180).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}).refine((input) => Date.parse(input.startDate) <= Date.parse(input.endDate), {
  path: ['startDate'], message: 'startDate must be before or equal to endDate.',
})

export const smartMealMutationBodySchema = z.strictObject({ expectedRevision: z.number().int().positive() })

export const smartMealAnalyticsQuerySchema = z.strictObject({
  startDate: z.string().datetime({ offset: true }),
  endDate: z.string().datetime({ offset: true }),
  timezone: z.string().trim().min(1).max(80).refine((value) => {
    try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false }
  }, 'Use a valid IANA timezone.'),
}).refine((input) => Date.parse(input.startDate) <= Date.parse(input.endDate), {
  path: ['startDate'], message: 'startDate must be before or equal to endDate.',
})

export type AnalyzeNutritionInput = z.infer<typeof analyzeNutritionSchema>
export type SmartMealWriteInput = z.infer<typeof smartMealWriteSchema>
export type SmartMealUpdateInput = z.infer<typeof smartMealUpdateSchema>
