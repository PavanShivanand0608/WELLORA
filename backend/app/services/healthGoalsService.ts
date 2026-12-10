import { UserSettings } from '../models/index.js'
import { getCurrentHealthGoal } from '../repositories/postgres/healthGoalsRepository.js'
import { ensureAuthenticatedRelationalUser } from './postgresIdentityService.js'

export interface NutritionGoalValues {
  calories?: number
  proteinG?: number
  carbsG?: number
  fatG?: number
  fiberG?: number
}

export async function getNutritionGoalValues(mongoUserId: string, postgresEnabled: boolean): Promise<{
  source: 'MONGODB' | 'POSTGRESQL'
  goals: NutritionGoalValues
}> {
  if (postgresEnabled) {
    const relationalUserId = await ensureAuthenticatedRelationalUser(mongoUserId)
    const goal = await getCurrentHealthGoal(relationalUserId)
    const goals: NutritionGoalValues = {}
    if (goal?.dailyCalories != null) goals.calories = goal.dailyCalories
    if (goal?.proteinG != null) goals.proteinG = goal.proteinG
    if (goal?.carbsG != null) goals.carbsG = goal.carbsG
    if (goal?.fatG != null) goals.fatG = goal.fatG
    if (goal?.fiberG != null) goals.fiberG = goal.fiberG
    return { source: 'POSTGRESQL', goals }
  }

  const settings = await UserSettings.findOne({ userId: mongoUserId }).select('goals').lean()
  const source = (settings?.goals ?? {}) as Record<string, unknown>
  const goals: NutritionGoalValues = {}
  for (const field of ['calories', 'proteinG', 'carbsG', 'fatG', 'fiberG'] as const) {
    const value = source[field]
    if (typeof value === 'number' && Number.isFinite(value)) goals[field] = value
  }
  return { source: 'MONGODB', goals }
}
