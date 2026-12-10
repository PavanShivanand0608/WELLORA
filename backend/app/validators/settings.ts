import { z } from 'zod'

const optionalProfileNumber = (min: number, max: number) => z.number().finite().min(min).max(max).nullable().optional()
const optionalGoal = (max: number) => z.number().finite().min(1).max(max).nullable().optional()
const stringList = z.array(z.string().trim().min(1).max(100)).max(40)
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date of birth.').refine((value) => {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year!, month! - 1, day!))
  if (Number.isNaN(date.valueOf())) return false
  const today = new Date().toISOString().slice(0, 10)
  return date.toISOString().slice(0, 10) === value && value <= today && year! >= new Date().getUTCFullYear() - 120
}, 'Date of birth must be a real date within the last 120 years and cannot be in the future.')

export const profileSchema = z.strictObject({
  fullName: z.string().trim().min(1).max(120).optional(),
  age: optionalProfileNumber(1, 120),
  gender: z.string().trim().max(80).nullable().optional(),
  heightCm: optionalProfileNumber(50, 250),
  weightKg: optionalProfileNumber(1, 500),
  activityLevel: z.enum(['LOW', 'MODERATE', 'HIGH', 'SEDENTARY', 'LIGHTLY_ACTIVE', 'MODERATELY_ACTIVE', 'VERY_ACTIVE', 'EXTRA_ACTIVE']).nullable().optional(),
})

const goalsSchema = z.strictObject({
  calories: optionalGoal(100_000),
  proteinG: optionalGoal(10_000),
  carbsG: optionalGoal(10_000),
  fatG: optionalGoal(10_000),
  fiberG: optionalGoal(10_000),
  waterGoalMl: z.number().int().min(250).max(10_000).nullable().optional(),
  waterGoalCustomized: z.boolean().optional(),
  objectives: stringList.optional(),
}).partial()

const foodPreferencesSchema = z.strictObject({
  foodStyle: z.enum(['NOT_SET', 'VEGETARIAN', 'NON_VEGETARIAN', 'VEGAN']).optional(),
  allergies: stringList.optional(),
  dietaryPreferences: stringList.optional(),
  foodsToAvoid: stringList.optional(),
  favouriteCategories: stringList.optional(),
}).partial()

function validTimezone(timezone: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone })
    return true
  } catch {
    return false
  }
}

const applicationPreferencesSchema = z.strictObject({
  notificationsEnabled: z.boolean().optional(),
  mealReminderEnabled: z.boolean().optional(),
  mealReminderTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  hydrationReminderEnabled: z.boolean().optional(),
  hydrationReminderTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  timezone: z.string().trim().min(1).max(80).refine(validTimezone, 'Enter a valid IANA time zone.').optional(),
  theme: z.enum(['LIGHT']).optional(),
}).partial()

export const updateSettingsSchema = z.strictObject({
  profile: profileSchema.optional(),
  goals: goalsSchema.optional(),
  foodPreferences: foodPreferencesSchema.optional(),
  applicationPreferences: applicationPreferencesSchema.optional(),
})

export const updateProfileSchema = profileSchema
export const healthAssessmentSchema = z.strictObject({
  // `age` remains accepted for older clients; new clients submit dateOfBirth.
  age: z.number().finite().int().min(1).max(120).nullable().optional(),
  dateOfBirth: dateOnly.nullable().optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).nullable().optional(),
  sexForEquation: z.enum(['FEMALE', 'MALE', 'PREFER_NOT_TO_SAY']).nullable().optional(),
  heightCm: optionalProfileNumber(50, 250),
  weightKg: optionalProfileNumber(1, 500),
  activityLevel: z.enum(['LOW', 'MODERATE', 'HIGH', 'SEDENTARY', 'LIGHTLY_ACTIVE', 'MODERATELY_ACTIVE', 'VERY_ACTIVE', 'EXTRA_ACTIVE']).nullable().optional(),
  foodStyle: z.enum(['NOT_SET', 'VEGETARIAN', 'NON_VEGETARIAN', 'VEGAN']).optional(),
  allergies: stringList.optional(),
  dietaryPreferences: stringList.optional(),
  foodsToAvoid: stringList.optional(),
  foodPreferencesReviewed: z.boolean().optional(),
  pregnancyStatus: z.enum(['NO', 'YES', 'PREFER_NOT_TO_SAY']).optional(),
  relevantConditionStatus: z.enum(['NO', 'YES', 'PREFER_NOT_TO_SAY']).optional(),
  bodyGoal: z.enum(['LEAN', 'BULK', 'MAINTAIN', 'IMPROVE_FITNESS']).optional(),
  workoutDuration: z.enum(['NONE', 'UNDER_30_MIN', '30_TO_60_MIN', '1_TO_2_HOURS', '2_TO_3_HOURS', 'OVER_3_HOURS']).nullable().optional(),
  workoutDaysPerWeek: z.number().finite().int().min(0).max(7).nullable().optional(),
  goalType: z.enum(['LOSE', 'MAINTAIN', 'GAIN']).optional(),
  targetWeightKg: optionalProfileNumber(1, 500),
  targetTimelineWeeks: z.number().finite().int().min(1).max(520).nullable().optional(),
}).superRefine((value, context) => {
  if (Object.keys(value).length === 0) context.addIssue({ code: 'custom', message: 'Provide at least one assessment field.' })
  if (value.goalType === 'LOSE' && value.weightKg != null && value.targetWeightKg != null && value.targetWeightKg >= value.weightKg) {
    context.addIssue({ code: 'custom', path: ['targetWeightKg'], message: 'A weight-loss goal must be below the recorded current weight.' })
  }
  if (value.goalType === 'GAIN' && value.weightKg != null && value.targetWeightKg != null && value.targetWeightKg <= value.weightKg) {
    context.addIssue({ code: 'custom', path: ['targetWeightKg'], message: 'A weight-gain goal must be above the recorded current weight.' })
  }
  if (value.bodyGoal === 'LEAN' && value.weightKg != null && value.targetWeightKg != null && value.targetWeightKg >= value.weightKg) {
    context.addIssue({ code: 'custom', path: ['targetWeightKg'], message: 'Lean maps to a weight-loss preference, so the target weight must be below current weight. Change the goal or target to continue.' })
  }
  if (value.bodyGoal === 'BULK' && value.weightKg != null && value.targetWeightKg != null && value.targetWeightKg <= value.weightKg) {
    context.addIssue({ code: 'custom', path: ['targetWeightKg'], message: 'Bulk maps to a weight-gain preference, so the target weight must be above current weight. Change the goal or target to continue.' })
  }
  if (value.bodyGoal && value.goalType) {
    const mappedGoal = value.bodyGoal === 'LEAN' ? 'LOSE' : value.bodyGoal === 'BULK' ? 'GAIN' : 'MAINTAIN'
    if (mappedGoal !== value.goalType) context.addIssue({ code: 'custom', path: ['bodyGoal'], message: 'The selected body goal conflicts with the weight-change preference. Review both answers.' })
  }
  if (value.workoutDuration === 'NONE' && value.workoutDaysPerWeek != null && value.workoutDaysPerWeek > 0) {
    context.addIssue({ code: 'custom', path: ['workoutDaysPerWeek'], message: '“No workout” must be paired with 0 workout days per week.' })
  }
  if (value.workoutDuration !== undefined && value.workoutDuration !== null && value.workoutDuration !== 'NONE' && value.workoutDaysPerWeek === 0) {
    context.addIssue({ code: 'custom', path: ['workoutDaysPerWeek'], message: 'Select at least one workout day or choose “No workout”.' })
  }
})
export const recommendationFeedbackSchema = z.strictObject({
  helpful: z.boolean().optional(),
  relevant: z.boolean().optional(),
}).refine((value) => value.helpful !== undefined || value.relevant !== undefined, 'Provide a feedback value.')

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>
export type HealthAssessmentInput = z.infer<typeof healthAssessmentSchema>
export type RecommendationFeedbackInput = z.infer<typeof recommendationFeedbackSchema>
