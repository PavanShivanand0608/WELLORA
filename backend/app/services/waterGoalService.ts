import type { ActivityLevel } from './healthEstimate.js'

export const WATER_GOAL_MIN_ML = 1200
export const WATER_GOAL_MAX_ML = 4500
export const WATER_CUSTOM_MAX_ML = 6000
export const WATER_CONSERVATIVE_CAP_ML = 2500

export interface WaterGoalCalculationInput {
  weightKg?: number | null
  heightCm?: number | null
  age?: number | null
  activityLevel?: ActivityLevel | null
  pregnancyStatus?: 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | null
  relevantConditionStatus?: 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | null
}

export interface WaterGoalCalculationResult {
  status: 'AVAILABLE' | 'INCOMPLETE'
  recommendedWaterGoalMl: number | null
  bmi: number | null
  bmiCategory: 'UNDERWEIGHT' | 'HEALTHY_RANGE' | 'OVERWEIGHT' | 'OBESITY' | null
  isConservativeGuidance: boolean
  guidance: string
}

const activityFluidBonusMl: Record<ActivityLevel, number> = {
  LOW: 0,
  SEDENTARY: 0,
  LIGHTLY_ACTIVE: 200,
  MODERATE: 350,
  MODERATELY_ACTIVE: 350,
  HIGH: 550,
  VERY_ACTIVE: 550,
  EXTRA_ACTIVE: 700,
}

function classifyBmi(bmi: number): WaterGoalCalculationResult['bmiCategory'] {
  if (bmi < 18.5) return 'UNDERWEIGHT'
  if (bmi < 25) return 'HEALTHY_RANGE'
  if (bmi < 30) return 'OVERWEIGHT'
  return 'OBESITY'
}

/**
 * Calculates an estimated daily hydration goal in millilitres from saved
 * health-assessment fields. Uses body weight as the primary quantitative input,
 * BMI as contextual adjustment/interpretation, age-based ml/kg factor, and
 * conservative caps when special health circumstances are reported.
 * Never uses meal logs, calories, or logged water intake.
 */
export function calculateRecommendedWaterGoal(input: WaterGoalCalculationInput): WaterGoalCalculationResult {
  const weightKg = typeof input.weightKg === 'number' && Number.isFinite(input.weightKg) && input.weightKg > 0
    ? input.weightKg
    : null

  if (weightKg === null) {
    return {
      status: 'INCOMPLETE',
      recommendedWaterGoalMl: null,
      bmi: null,
      bmiCategory: null,
      isConservativeGuidance: false,
      guidance: 'Complete your health assessment (including weight) to calculate an estimated daily hydration goal.',
    }
  }

  const heightCm = typeof input.heightCm === 'number' && Number.isFinite(input.heightCm) && input.heightCm > 0
    ? input.heightCm
    : null
  const heightM = heightCm ? heightCm / 100 : null
  const bmi = heightM ? Number((weightKg / (heightM * heightM)).toFixed(1)) : null
  const bmiCategory = bmi !== null ? classifyBmi(bmi) : null

  // Contextual BMI adjustment: for BMI >= 30, blend excess weight conservatively so
  // fluid estimates are not disproportionately inflated by BMI alone.
  let effectiveWeightKg = weightKg
  if (bmi !== null && bmi >= 30 && heightM !== null) {
    const referenceWeightAtBmi25 = 25 * heightM * heightM
    effectiveWeightKg = referenceWeightAtBmi25 + 0.25 * (weightKg - referenceWeightAtBmi25)
  }

  const age = typeof input.age === 'number' && Number.isFinite(input.age) && input.age > 0 ? input.age : null
  const mlPerKg = age !== null && age >= 55 ? 30 : age !== null && age < 18 ? 35 : 33
  const activityBonus = input.activityLevel ? (activityFluidBonusMl[input.activityLevel] ?? 0) : 0

  let rawMl = effectiveWeightKg * mlPerKg + activityBonus
  let isConservativeGuidance = false
  let guidance = 'Estimated daily hydration goal based on your body weight and assessment context (not a medical prescription).'

  if (input.pregnancyStatus === 'YES') {
    rawMl += 250
    isConservativeGuidance = true
    guidance = 'Estimated daily hydration goal includes a modest pregnancy allowance. Confirm fluid targets with your clinician.'
  }

  if (input.relevantConditionStatus === 'YES') {
    rawMl = Math.min(rawMl, WATER_CONSERVATIVE_CAP_ML)
    isConservativeGuidance = true
    guidance = 'Conservative estimated daily hydration goal shown because a relevant health condition was reported. Follow your clinician’s fluid guidance if fluid restrictions apply.'
  }

  const rounded = Math.round(rawMl / 50) * 50
  const clamped = Math.min(WATER_GOAL_MAX_ML, Math.max(WATER_GOAL_MIN_ML, rounded))

  return {
    status: 'AVAILABLE',
    recommendedWaterGoalMl: clamped,
    bmi,
    bmiCategory,
    isConservativeGuidance,
    guidance,
  }
}
