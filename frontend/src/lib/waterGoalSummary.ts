export const WATER_CUSTOM_SAFETY_MAX_ML = 6000
export const WATER_CUSTOM_MIN_ML = 250

export interface WaterProgressSummary {
  remainingMl: number | null
  exceededMl: number
  percentage: number | null
  visualFillPercent: number
  goalSourceLabel: 'Assessment-based' | 'Custom' | 'Not set'
  differenceFromRecommendedMl: number | null
}

export function computeWaterProgressSummary(input: {
  consumedMl: number
  activeGoalMl: number | null
  recommendedGoalMl: number | null
  isCustomized: boolean
}): WaterProgressSummary {
  const { consumedMl, activeGoalMl, recommendedGoalMl, isCustomized } = input
  const validGoal = activeGoalMl !== null && activeGoalMl > 0 ? activeGoalMl : null
  const remainingMl = validGoal !== null ? Math.max(validGoal - consumedMl, 0) : null
  const exceededMl = validGoal !== null && consumedMl > validGoal ? consumedMl - validGoal : 0
  const percentage = validGoal !== null ? (consumedMl / validGoal) * 100 : null
  const visualFillPercent = percentage !== null ? Math.min(100, Math.max(0, percentage)) : 0
  const goalSourceLabel = validGoal === null ? 'Not set' : isCustomized ? 'Custom' : 'Assessment-based'
  const differenceFromRecommendedMl =
    validGoal !== null && recommendedGoalMl !== null ? validGoal - recommendedGoalMl : null

  return {
    remainingMl,
    exceededMl,
    percentage,
    visualFillPercent,
    goalSourceLabel,
    differenceFromRecommendedMl,
  }
}

export function validateCustomHigherWaterGoal(
  rawValue: string,
  recommendedGoalMl: number | null,
): { ok: true; valueMl: number } | { ok: false; message: string } {
  const parsed = Number(rawValue)
  if (!Number.isFinite(parsed) || rawValue.trim() === '') {
    return { ok: false, message: 'Enter a valid hydration goal in ml.' }
  }
  const rounded = Math.round(parsed)
  const minAllowed = recommendedGoalMl !== null ? recommendedGoalMl : WATER_CUSTOM_MIN_ML
  if (rounded < minAllowed) {
    return {
      ok: false,
      message: recommendedGoalMl !== null
        ? `Custom goal must be at least your recommended goal (${recommendedGoalMl.toLocaleString()} ml). Use Reset to return to the recommended goal.`
        : `Enter a daily hydration goal of at least ${WATER_CUSTOM_MIN_ML} ml.`,
    }
  }
  if (rounded > WATER_CUSTOM_SAFETY_MAX_ML) {
    return {
      ok: false,
      message: `Custom hydration goal cannot exceed ${WATER_CUSTOM_SAFETY_MAX_ML.toLocaleString()} ml. Higher water intake is not always better; follow your clinician’s instructions if you have fluid restrictions.`,
    }
  }
  return { ok: true, valueMl: rounded }
}
