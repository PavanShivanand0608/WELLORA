export type ActivityLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'SEDENTARY' | 'LIGHTLY_ACTIVE' | 'MODERATELY_ACTIVE' | 'VERY_ACTIVE' | 'EXTRA_ACTIVE'
export type EquationSex = 'FEMALE' | 'MALE' | 'PREFER_NOT_TO_SAY'
export type SafetyResponse = 'NO' | 'YES' | 'PREFER_NOT_TO_SAY'
export type AssessmentGoal = 'LOSE' | 'MAINTAIN' | 'GAIN'
export type BodyGoal = 'LEAN' | 'BULK' | 'MAINTAIN' | 'IMPROVE_FITNESS'
export type GenderIdentity = 'MALE' | 'FEMALE' | 'OTHER' | 'PREFER_NOT_TO_SAY'
export type WorkoutDuration = 'NONE' | 'UNDER_30_MIN' | '30_TO_60_MIN' | '1_TO_2_HOURS' | '2_TO_3_HOURS' | 'OVER_3_HOURS'

export interface HealthAssessmentInput {
  dateOfBirth?: string | null
  gender?: GenderIdentity | null
  age?: number | null
  sexForEquation?: EquationSex | null
  heightCm?: number | null
  weightKg?: number | null
  activityLevel?: ActivityLevel | null
  foodStyle?: 'NOT_SET' | 'VEGETARIAN' | 'NON_VEGETARIAN' | 'VEGAN'
  allergies?: string[]
  dietaryPreferences?: string[]
  foodsToAvoid?: string[]
  foodPreferencesReviewed?: boolean
  bodyGoal?: BodyGoal
  workoutDuration?: WorkoutDuration | null
  workoutDaysPerWeek?: number | null
  pregnancyStatus?: SafetyResponse
  relevantConditionStatus?: SafetyResponse
  goalType?: AssessmentGoal
  targetWeightKg?: number | null
  targetTimelineWeeks?: number | null
}

export interface HealthEstimate {
  bmi: number | null
  bmiInterpretation: 'UNDERWEIGHT' | 'HEALTHY_RANGE' | 'OVERWEIGHT' | 'OBESITY' | null
  bmiInterpretationNote: string
  restingEnergyKcal: number | null
  tdeeKcal: number | null
  maintenanceCaloriesKcal: number | null
  dailyCalorieTargetKcal: number | null
  macroTargets?: {
    proteinG: number
    carbsG: number
    fatG: number
  } | null
  status: 'AVAILABLE' | 'INCOMPLETE' | 'AGE_OUT_OF_RANGE' | 'EQUATION_SEX_UNAVAILABLE' | 'SAFETY_REVIEW' | 'WEIGHT_CHANGE_TARGET_UNAVAILABLE'
  explanation: string
  assumptions: string[]
}

export interface HealthAssessmentResponse {
  profile: Pick<HealthAssessmentInput, 'dateOfBirth' | 'gender' | 'age' | 'sexForEquation' | 'heightCm' | 'weightKg' | 'activityLevel'>
  assessment: Pick<HealthAssessmentInput, 'foodPreferencesReviewed' | 'pregnancyStatus' | 'relevantConditionStatus' | 'bodyGoal' | 'workoutDuration' | 'workoutDaysPerWeek' | 'goalType' | 'targetWeightKg' | 'targetTimelineWeeks'>
  foodPreferences: {
    foodStyle: 'NOT_SET' | 'VEGETARIAN' | 'NON_VEGETARIAN' | 'VEGAN'
    allergies: string[]
    dietaryPreferences: string[]
    foodsToAvoid: string[]
  }
  completion: { complete: boolean; missingFields: string[]; personalizedRecommendationsAllowed: boolean; personalizationReason: string | null }
  estimate: HealthEstimate
}

