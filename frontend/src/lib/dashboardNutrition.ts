import type { HealthEstimate } from '../types/healthAssessment'
import type { SmartMealAnalytics } from '../api/smartMeals'

type SmartMealDailyAnalytics = SmartMealAnalytics['daily'][number]

export interface ConfiguredNutritionGoals {
  calories?: number | null
  proteinG?: number | null
  carbsG?: number | null
  fatG?: number | null
}

export interface EffectiveNutritionTargets {
  calories: number | null
  proteinG: number | null
  carbsG: number | null
  fatG: number | null
  source: 'CONFIGURED' | 'ASSESSMENT' | 'UNAVAILABLE'
}

export function resolveEffectiveTargets(
  configuredGoals: ConfiguredNutritionGoals | undefined,
  estimate: HealthEstimate | undefined | null,
): EffectiveNutritionTargets {
  const configuredCalories = configuredGoals?.calories ?? null
  const assessmentCalories = estimate?.dailyCalorieTargetKcal ?? null
  const calories = configuredCalories ?? assessmentCalories

  const assessmentMacros = estimate?.macroTargets ?? (
    assessmentCalories !== null
      ? {
          proteinG: Math.round((assessmentCalories * 0.2) / 4),
          carbsG: Math.round((assessmentCalories * 0.5) / 4),
          fatG: Math.round((assessmentCalories * 0.3) / 9),
        }
      : null
  )

  const fallbackMacros = calories !== null
    ? assessmentMacros ?? {
        proteinG: Math.round((calories * 0.2) / 4),
        carbsG: Math.round((calories * 0.5) / 4),
        fatG: Math.round((calories * 0.3) / 9),
      }
    : null

  const proteinG = configuredGoals?.proteinG ?? fallbackMacros?.proteinG ?? null
  const carbsG = configuredGoals?.carbsG ?? fallbackMacros?.carbsG ?? null
  const fatG = configuredGoals?.fatG ?? fallbackMacros?.fatG ?? null

  const hasConfigured = configuredCalories !== null
    || configuredGoals?.proteinG != null
    || configuredGoals?.carbsG != null
    || configuredGoals?.fatG != null

  const source: EffectiveNutritionTargets['source'] = hasConfigured
    ? 'CONFIGURED'
    : calories !== null
      ? 'ASSESSMENT'
      : 'UNAVAILABLE'

  return { calories, proteinG, carbsG, fatG, source }
}

export interface RemainingStatus {
  remaining: number | null
  exceededBy: number | null
  percentage: number | null
  isOver: boolean
}

export function computeRemainingStatus(
  consumed: number | null,
  target: number | null,
): RemainingStatus {
  if (consumed === null || target === null || target <= 0) {
    return { remaining: null, exceededBy: null, percentage: null, isOver: false }
  }
  const roundedConsumed = Math.round(consumed)
  const roundedTarget = Math.round(target)
  const percentage = Math.round((roundedConsumed / roundedTarget) * 100)
  if (roundedConsumed > roundedTarget) {
    return {
      remaining: 0,
      exceededBy: roundedConsumed - roundedTarget,
      percentage,
      isOver: true,
    }
  }
  return {
    remaining: roundedTarget - roundedConsumed,
    exceededBy: 0,
    percentage,
    isOver: false,
  }
}

export interface MergedDaySummary {
  date: string
  mealCount: number
  caloriesTotal: number | null
  proteinGTotal: number | null
  carbsGTotal: number | null
  fatGTotal: number | null
  caloriesComplete: boolean
}

export interface LegacyTrendDay {
  date: string
  mealCount: number
  caloriesTotal: number | null
  proteinGTotal: number | null
  carbsGTotal: number | null
  fatGTotal: number | null
}

export function mergeDailyNutritionSeries(
  dateKeys: string[],
  smartDaily: SmartMealDailyAnalytics[] | undefined,
  legacyDays: LegacyTrendDay[] | undefined,
): MergedDaySummary[] {
  const smartByDate = new Map((smartDaily ?? []).map((row) => [row.date, row]))
  const legacyByDate = new Map((legacyDays ?? []).map((row) => [row.date, row]))

  return dateKeys.map((date) => {
    const smart = smartByDate.get(date)
    if (smart && smart.mealCount > 0) {
      return {
        date,
        mealCount: smart.mealCount,
        caloriesTotal: smart.caloriesKcal.total !== null ? Math.round(smart.caloriesKcal.total) : null,
        proteinGTotal: smart.proteinG.total !== null ? Math.round(smart.proteinG.total) : null,
        carbsGTotal: smart.carbohydratesG.total !== null ? Math.round(smart.carbohydratesG.total) : null,
        fatGTotal: smart.fatG.total !== null ? Math.round(smart.fatG.total) : null,
        caloriesComplete: smart.caloriesKcal.complete,
      }
    }

    const legacy = legacyByDate.get(date)
    if (legacy && legacy.mealCount > 0) {
      return {
        date,
        mealCount: legacy.mealCount,
        caloriesTotal: legacy.caloriesTotal !== null ? Math.round(legacy.caloriesTotal) : null,
        proteinGTotal: legacy.proteinGTotal !== null ? Math.round(legacy.proteinGTotal) : null,
        carbsGTotal: legacy.carbsGTotal !== null ? Math.round(legacy.carbsGTotal) : null,
        fatGTotal: legacy.fatGTotal !== null ? Math.round(legacy.fatGTotal) : null,
        caloriesComplete: legacy.caloriesTotal !== null,
      }
    }

    return {
      date,
      mealCount: 0,
      caloriesTotal: null,
      proteinGTotal: null,
      carbsGTotal: null,
      fatGTotal: null,
      caloriesComplete: true,
    }
  })
}
