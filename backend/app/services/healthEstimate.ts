export type EquationSex = 'FEMALE' | 'MALE' | 'PREFER_NOT_TO_SAY'
export type ActivityLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'SEDENTARY' | 'LIGHTLY_ACTIVE' | 'MODERATELY_ACTIVE' | 'VERY_ACTIVE' | 'EXTRA_ACTIVE'
export type GoalType = 'LOSE' | 'MAINTAIN' | 'GAIN'

export function targetWeightValidationError(goalType: GoalType | null | undefined, currentWeightKg: number | null | undefined, targetWeightKg: number | null | undefined): string | null {
  if (typeof currentWeightKg !== 'number' || typeof targetWeightKg !== 'number') return null
  if (goalType === 'LOSE' && targetWeightKg >= currentWeightKg) return 'A weight-loss target must be below the current weight.'
  if (goalType === 'GAIN' && targetWeightKg <= currentWeightKg) return 'A weight-gain target must be above the current weight.'
  return null
}

export interface HealthEstimateInput {
  age?: number | null
  sexForEquation?: EquationSex | null
  heightCm?: number | null
  weightKg?: number | null
  activityLevel?: ActivityLevel | null
  pregnancyStatus?: 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | null
  relevantConditionStatus?: 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | null
  goalType?: GoalType | null
}

export interface HealthEstimate {
  bmi: number | null
  bmiInterpretation: 'UNDERWEIGHT' | 'HEALTHY_RANGE' | 'OVERWEIGHT' | 'OBESITY' | null
  bmiInterpretationNote: string
  restingEnergyKcal: number | null
  tdeeKcal: number | null
  maintenanceCaloriesKcal: number | null
  dailyCalorieTargetKcal: number | null
  macroTargets: {
    proteinG: number
    carbsG: number
    fatG: number
  } | null
  status: 'AVAILABLE' | 'INCOMPLETE' | 'AGE_OUT_OF_RANGE' | 'EQUATION_SEX_UNAVAILABLE' | 'SAFETY_REVIEW' | 'WEIGHT_CHANGE_TARGET_UNAVAILABLE'
  explanation: string
  assumptions: string[]
}

const activityMultipliers: Record<ActivityLevel, number> = {
  LOW: 1.2,
  MODERATE: 1.55,
  HIGH: 1.725,
  SEDENTARY: 1.2,
  LIGHTLY_ACTIVE: 1.375,
  MODERATELY_ACTIVE: 1.55,
  VERY_ACTIVE: 1.725,
  EXTRA_ACTIVE: 1.9,
}

export function calculateAgeFromDateOfBirth(dateOfBirth: string, timezone = 'UTC', now = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return null
  const [birthYear, birthMonth, birthDay] = dateOfBirth.split('-').map(Number)
  const normalizedBirth = new Date(Date.UTC(birthYear!, birthMonth! - 1, birthDay!))
  if (normalizedBirth.toISOString().slice(0, 10) !== dateOfBirth) return null
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  } catch {
    return null
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value
  const year = Number(part('year'))
  const month = Number(part('month'))
  const day = Number(part('day'))
  if (!year || !month || !day || dateOfBirth > `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`) return null
  return year - birthYear! - (month < birthMonth! || (month === birthMonth! && day < birthDay!) ? 1 : 0)
}

function roundKcal(value: number): number {
  return Math.round(value / 10) * 10
}

function adultBmiInterpretation(age: number, bmi: number): HealthEstimate['bmiInterpretation'] {
  if (age < 20) return null
  if (bmi < 18.5) return 'UNDERWEIGHT'
  if (bmi < 25) return 'HEALTHY_RANGE'
  if (bmi < 30) return 'OVERWEIGHT'
  return 'OBESITY'
}

/**
 * Provides an adult screening estimate only. Mifflin–St Jeor predicts REE;
 * the returned TDEE is a coarse activity-factor estimate, not a prescription.
 */
export function calculateHealthEstimate(input: HealthEstimateInput): HealthEstimate {
  const bmi = typeof input.heightCm === 'number' && input.heightCm > 0
    && typeof input.weightKg === 'number' && input.weightKg > 0
    ? Number((input.weightKg / ((input.heightCm / 100) ** 2)).toFixed(1))
    : null
  const bmiInterpretation = bmi !== null && typeof input.age === 'number'
    ? adultBmiInterpretation(input.age, bmi)
    : null
  const bmiInterpretationNote = typeof input.age === 'number' && input.age < 20
    ? 'BMI is shown as a number only. CDC BMI categories for ages 2–19 use sex- and age-specific percentiles; this application does not calculate those percentiles.'
    : 'BMI is a screening measure, not a diagnosis. Adult categories are shown only for age 20 and older.'

  const base: HealthEstimate = {
    bmi,
    bmiInterpretation,
    bmiInterpretationNote,
    restingEnergyKcal: null,
    tdeeKcal: null,
    maintenanceCaloriesKcal: null,
    dailyCalorieTargetKcal: null,
    macroTargets: null,
    status: 'INCOMPLETE',
    explanation: 'Complete the required profile and safety questions to see an estimate.',
    assumptions: [
      'Mifflin–St Jeor estimates resting energy expenditure (REE); it is not a measured basal metabolic rate.',
      'TDEE is estimated as REE multiplied by the selected activity factor: sedentary 1.20, lightly active 1.375, moderately active 1.55, very active 1.725, extra active 1.90.',
      'Results are rounded to the nearest 10 kcal and are estimates, not medical advice or a prescription.',
    ],
  }

  if (typeof input.age !== 'number' || typeof input.heightCm !== 'number' || typeof input.weightKg !== 'number' || !input.activityLevel) return base
  if (input.age < 19 || input.age > 78) {
    return { ...base, status: 'AGE_OUT_OF_RANGE', explanation: 'The selected REE equation was derived in healthy adults aged 19–78. No calorie estimate is provided outside that range.' }
  }
  if (input.sexForEquation !== 'FEMALE' && input.sexForEquation !== 'MALE') {
    return { ...base, status: 'EQUATION_SEX_UNAVAILABLE', explanation: 'This equation has female and male coefficients. Since neither coefficient was selected, no calorie estimate is provided.' }
  }
  if (input.pregnancyStatus !== 'NO' || input.relevantConditionStatus !== 'NO') {
    return { ...base, status: 'SAFETY_REVIEW', explanation: 'A calorie estimate is withheld because pregnancy/breastfeeding or a relevant health condition was reported or not disclosed. Please consult a qualified healthcare professional.' }
  }

  const sexConstant = input.sexForEquation === 'MALE' ? 5 : -161
  const restingEnergyKcal = roundKcal(10 * input.weightKg + 6.25 * input.heightCm - 5 * input.age + sexConstant)
  const tdeeKcal = roundKcal(restingEnergyKcal * activityMultipliers[input.activityLevel])

  let dailyCalorieTargetKcal: number | null = null
  let explanation = 'Select a weight goal in your wellness assessment to calculate a daily calorie target.'

  if (input.goalType === 'MAINTAIN') {
    dailyCalorieTargetKcal = tdeeKcal
    explanation = 'Daily target matches your estimated maintenance calories. Actual energy needs vary and may differ from this calculation.'
  } else if (input.goalType === 'LOSE') {
    const safeFloor = input.sexForEquation === 'FEMALE' ? 1200 : 1500
    dailyCalorieTargetKcal = Math.max(Math.min(safeFloor, tdeeKcal), roundKcal(tdeeKcal - 500))
    explanation = `Daily target uses a moderate 500 kcal deficit from maintenance (with a ${safeFloor.toLocaleString()} kcal safe floor).`
  } else if (input.goalType === 'GAIN') {
    dailyCalorieTargetKcal = roundKcal(tdeeKcal + 300)
    explanation = 'Daily target uses a moderate 300 kcal surplus above estimated maintenance calories.'
  }

  const macroTargets = dailyCalorieTargetKcal !== null
    ? {
        proteinG: Math.round((dailyCalorieTargetKcal * 0.2) / 4),
        carbsG: Math.round((dailyCalorieTargetKcal * 0.5) / 4),
        fatG: Math.round((dailyCalorieTargetKcal * 0.3) / 9),
      }
    : null

  return {
    ...base,
    restingEnergyKcal,
    tdeeKcal,
    maintenanceCaloriesKcal: tdeeKcal,
    dailyCalorieTargetKcal,
    macroTargets,
    status: 'AVAILABLE',
    explanation,
    assumptions: [
      ...base.assumptions,
      'Macro targets use a balanced 20% protein (4 kcal/g), 50% carbohydrate (4 kcal/g), and 30% fat (9 kcal/g) split.',
    ],
  }
}

export interface AssessmentCompletionInput {
  profile: {
    age?: number | null
    dateOfBirth?: string | null
    gender?: string | null
    sexForEquation?: EquationSex | null
    heightCm?: number | null
    weightKg?: number | null
    activityLevel?: ActivityLevel | null
  }
  assessment: {
    pregnancyStatus?: 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | null
    relevantConditionStatus?: 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | null
    goalType?: GoalType | null
    targetWeightKg?: number | null
    foodPreferencesReviewed?: boolean
    bodyGoal?: 'LEAN' | 'BULK' | 'MAINTAIN' | 'IMPROVE_FITNESS' | null
    workoutDuration?: string | null
    workoutDaysPerWeek?: number | null
  }
}

export function getAssessmentCompletion(input: AssessmentCompletionInput) {
  const missingFields: string[] = []
  if (input.profile.dateOfBirth == null) missingFields.push('dateOfBirth')
  if (!input.profile.gender) missingFields.push('gender')
  if (input.profile.heightCm == null) missingFields.push('heightCm')
  if (input.profile.weightKg == null) missingFields.push('weightKg')
  if (!input.profile.activityLevel) missingFields.push('activityLevel')
  if (!input.assessment.workoutDuration) missingFields.push('workoutDuration')
  if (input.assessment.workoutDaysPerWeek == null) missingFields.push('workoutDaysPerWeek')
  if (!input.assessment.pregnancyStatus) missingFields.push('pregnancyStatus')
  if (!input.assessment.relevantConditionStatus) missingFields.push('relevantConditionStatus')
  if (!input.assessment.bodyGoal && !input.assessment.goalType) missingFields.push('bodyGoal')
  const effectiveGoal = input.assessment.bodyGoal === 'LEAN' ? 'LOSE'
    : input.assessment.bodyGoal === 'BULK' ? 'GAIN'
      : input.assessment.bodyGoal ? 'MAINTAIN' : input.assessment.goalType
  if (effectiveGoal && effectiveGoal !== 'MAINTAIN' && input.assessment.targetWeightKg == null) missingFields.push('targetWeightKg')
  if (input.assessment.foodPreferencesReviewed !== true) missingFields.push('foodPreferencesReviewed')
  // Equation sex is deliberately optional. If the user declines, demographics
  // remain saved while the Mifflin–St Jeor estimate is withheld.
  const complete = missingFields.length === 0
  const ageEligible = typeof input.profile.age === 'number' && input.profile.age >= 20
  const safetyCleared = input.assessment.pregnancyStatus === 'NO' && input.assessment.relevantConditionStatus === 'NO'
  return {
    complete,
    missingFields,
    personalizedRecommendationsAllowed: complete && ageEligible && safetyCleared,
    personalizationReason: !complete
      ? 'Complete the health assessment before personalized suggestions are enabled.'
      : !ageEligible
        ? 'Personalized nutrition guidance is unavailable for users under 20 in this version.'
        : !safetyCleared
          ? 'Personalized nutrition guidance is paused because a safety response needs professional review.'
          : null,
  }
}
