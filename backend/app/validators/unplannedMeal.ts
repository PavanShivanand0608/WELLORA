import { z } from 'zod'

const cueMap = {
  PHYSICAL_HUNGER: 'HUNGRY',
  CRAVINGS: 'CRAVING',
  STRESS: 'JUST_BECAUSE',
  BOREDOM: 'JUST_BECAUSE',
  EMOTIONAL_EATING: 'JUST_BECAUSE',
  SOCIAL_OCCASION: 'JUST_BECAUSE',
  CONVENIENCE: 'JUST_BECAUSE',
  OTHER: 'JUST_BECAUSE',
} as const

const foodPublicId = z.string().regex(
  /^food_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  'Select a food item from the verified catalog.',
)

export const createUnplannedMealSchema = z.strictObject({
  foodId: foodPublicId,
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']),
  quantity: z.number().finite().positive().max(100_000),
  loggedAt: z.string().datetime({ offset: true }),
  eatingCue: z.enum(['HUNGRY', 'CRAVING', 'OVERATE', 'JUST_BECAUSE']),
  eatingCueDetail: z.enum([
    'PHYSICAL_HUNGER', 'CRAVINGS', 'STRESS', 'BOREDOM', 'EMOTIONAL_EATING', 'SOCIAL_OCCASION', 'CONVENIENCE', 'OTHER',
  ]).optional(),
  hungerLevel: z.number().int().min(1).max(5).optional(),
  moodBefore: z.string().trim().max(80).optional(),
  moodAfter: z.string().trim().max(80).optional(),
  context: z.string().trim().max(1_000).optional(),
  notes: z.string().trim().max(2_000).optional(),
}).superRefine((meal, context) => {
  if (meal.eatingCueDetail && cueMap[meal.eatingCueDetail] !== meal.eatingCue) {
    context.addIssue({ code: 'custom', path: ['eatingCueDetail'], message: 'The detailed cue does not match the selected cue category.' })
  }
  if (meal.eatingCue === 'OVERATE' && meal.eatingCueDetail) {
    context.addIssue({ code: 'custom', path: ['eatingCueDetail'], message: 'Overate is a standalone cue and does not use a detailed cue value.' })
  }
})

export const idempotencyKeySchema = z.string().uuid()

export const hybridUnplannedMealListQuerySchema = z.strictObject({
  startDate: z.string().datetime({ offset: true }),
  endDate: z.string().datetime({ offset: true }),
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']).optional(),
  search: z.string().trim().max(180).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  sort: z.enum(['asc', 'desc']).default('desc'),
}).superRefine((query, context) => {
  if (Date.parse(query.startDate) > Date.parse(query.endDate)) {
    context.addIssue({ code: 'custom', path: ['startDate'], message: 'startDate must be before or equal to endDate.' })
  }
})

export type CreateUnplannedMealInput = z.infer<typeof createUnplannedMealSchema>
export type HybridUnplannedMealListQuery = z.infer<typeof hybridUnplannedMealListQuerySchema>
