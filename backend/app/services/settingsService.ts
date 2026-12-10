import mongoose from 'mongoose'
import { User, UserSettings } from '../models/index.js'
import type { AppConfig } from '../config/env.js'
import { deleteCurrentHealthGoal, upsertCurrentHealthGoal } from '../repositories/postgres/healthGoalsRepository.js'
import { ensureAuthenticatedRelationalUser } from './postgresIdentityService.js'
import { getNutritionGoalValues } from './healthGoalsService.js'
import { refreshTodayGoalSnapshot } from './personalizedNutrientGoalsService.js'
import { targetWeightValidationError } from './healthEstimate.js'
import { calculateRecommendedWaterGoal } from './waterGoalService.js'
import { AppError } from '../utils/AppError.js'
import type { UpdateProfileInput, UpdateSettingsInput } from '../validators/settings.js'

function unsetNullableFields(source: Record<string, unknown>, prefix: string, set: Record<string, unknown>, unset: Record<string, 1>) {
  for (const [key, value] of Object.entries(source)) {
    if (value === null) unset[`${prefix}.${key}`] = 1
    else if (value !== undefined) set[`${prefix}.${key}`] = value
  }
}

async function ensureSettings(userId: string) {
  return UserSettings.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId) },
    { $setOnInsert: {
      userId: new mongoose.Types.ObjectId(userId),
      goals: { objectives: [] },
      foodPreferences: { foodStyle: 'NOT_SET', allergies: [], dietaryPreferences: [], foodsToAvoid: [], favouriteCategories: [] },
      applicationPreferences: { notificationsEnabled: true, mealReminderEnabled: false, hydrationReminderEnabled: false, timezone: 'UTC', theme: 'LIGHT' },
    } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true },
  )
}

function serializeSettings(
  user: InstanceType<typeof User>,
  settings: NonNullable<Awaited<ReturnType<typeof ensureSettings>>>,
  nutritionGoals: Awaited<ReturnType<typeof getNutritionGoalValues>>,
) {
  const settingsObject = settings.toObject()
  const waterRecommendation = calculateRecommendedWaterGoal({
    weightKg: user.weightKg,
    heightCm: user.heightCm,
    age: user.age,
    activityLevel: user.activityLevel,
    pregnancyStatus: settingsObject.healthAssessment?.pregnancyStatus,
    relevantConditionStatus: settingsObject.healthAssessment?.relevantConditionStatus,
  })
  const waterGoalCustomized = Boolean(settingsObject.goals?.waterGoalCustomized)
  const storedWaterGoalMl = typeof settingsObject.goals?.waterGoalMl === 'number' ? settingsObject.goals.waterGoalMl : null
  const activeWaterGoalMl = waterGoalCustomized
    ? (storedWaterGoalMl ?? waterRecommendation.recommendedWaterGoalMl)
    : (storedWaterGoalMl ?? waterRecommendation.recommendedWaterGoalMl)

  const profile: Record<string, unknown> = {
    fullName: user.fullName,
    email: user.email,
  }
  for (const field of ['age', 'gender', 'heightCm', 'weightKg', 'activityLevel'] as const) {
    const value = user[field]
    if (value !== undefined && value !== null && value !== '') profile[field] = value
  }
  return {
    profile,
    goals: {
      ...(settingsObject.goals?.objectives ? { objectives: settingsObject.goals.objectives } : {}),
      ...(activeWaterGoalMl !== null ? { waterGoalMl: activeWaterGoalMl } : {}),
      recommendedWaterGoalMl: waterRecommendation.recommendedWaterGoalMl,
      waterGoalCustomized,
      waterGoalStatus: waterRecommendation.status,
      waterGoalGuidance: waterRecommendation.guidance,
      waterGoalConservative: waterRecommendation.isConservativeGuidance,
      ...nutritionGoals.goals,
    },
    dataSources: {
      authentication: 'MONGODB',
      profile: 'MONGODB',
      nutritionGoals: nutritionGoals.source,
      foodPreferences: 'MONGODB',
      applicationPreferences: 'MONGODB',
    },
    foodPreferences: settingsObject.foodPreferences ?? {},
    applicationPreferences: settingsObject.applicationPreferences ?? {},
  }
}

export async function getUserSettings(userId: string, config?: AppConfig) {
  if (!mongoose.isValidObjectId(userId)) throw new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.')
  const [user, settings] = await Promise.all([
    User.findById(userId),
    ensureSettings(userId),
  ])
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'The account could not be found.')
  const nutritionGoals = await getNutritionGoalValues(userId, Boolean(config?.postgres))
  return serializeSettings(user, settings, nutritionGoals)
}

async function applyProfile(userId: string, profile: UpdateProfileInput) {
  if (profile.weightKg !== undefined) {
    const [user, settings] = await Promise.all([
      User.findById(userId).select('weightKg'),
      UserSettings.findOne({ userId: new mongoose.Types.ObjectId(userId) }).select('healthAssessment.goalType healthAssessment.targetWeightKg'),
    ])
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'The account could not be found.')
    const nextWeight = profile.weightKg === null ? undefined : profile.weightKg
    const error = targetWeightValidationError(settings?.healthAssessment?.goalType, nextWeight, settings?.healthAssessment?.targetWeightKg)
    if (error) throw new AppError(400, 'INVALID_HEALTH_GOAL', error)
  }
  const set: Record<string, unknown> = {}
  const unset: Record<string, 1> = {}
  for (const [key, value] of Object.entries(profile)) {
    if (value === null) unset[key] = 1
    else if (value !== undefined) set[key] = value
  }
  if (Object.keys(set).length === 0 && Object.keys(unset).length === 0) return
  const user = await User.findByIdAndUpdate(userId, { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: 'after', runValidators: true })
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'The account could not be found.')
}

export async function syncAutoWaterGoalIfNotCustomized(userId: string) {
  const [user, settings] = await Promise.all([
    User.findById(userId).select('weightKg heightCm age activityLevel'),
    ensureSettings(userId),
  ])
  if (!user) return
  if (settings.goals?.waterGoalCustomized) return
  const rec = calculateRecommendedWaterGoal({
    weightKg: user.weightKg,
    heightCm: user.heightCm,
    age: user.age,
    activityLevel: user.activityLevel,
    pregnancyStatus: settings.healthAssessment?.pregnancyStatus,
    relevantConditionStatus: settings.healthAssessment?.relevantConditionStatus,
  })
  if (rec.recommendedWaterGoalMl !== null) {
    await UserSettings.updateOne(
      { userId: new mongoose.Types.ObjectId(userId) },
      { $set: { 'goals.waterGoalMl': rec.recommendedWaterGoalMl, 'goals.waterGoalCustomized': false } },
      { runValidators: true },
    )
  }
}

export async function updateUserProfile(userId: string, profile: UpdateProfileInput, config?: AppConfig) {
  await applyProfile(userId, profile)
  await syncAutoWaterGoalIfNotCustomized(userId)
  await refreshTodayGoalSnapshot(userId)
  return getUserSettings(userId, config)
}

export async function updateUserSettings(userId: string, input: UpdateSettingsInput, config?: AppConfig) {
  if (input.profile) await applyProfile(userId, input.profile)
  const set: Record<string, unknown> = {}
  const unset: Record<string, 1> = {}
  if (input.goals) {
    const { objectives, waterGoalMl, waterGoalCustomized, calories, proteinG, carbsG, fatG, fiberG } = input.goals
    if (config?.postgres) {
      const goalPatch = {
        ...(calories !== undefined ? { dailyCalories: calories } : {}),
        ...(proteinG !== undefined ? { proteinG } : {}),
        ...(carbsG !== undefined ? { carbsG } : {}),
        ...(fatG !== undefined ? { fatG } : {}),
        ...(fiberG !== undefined ? { fiberG } : {}),
      }
      if (Object.keys(goalPatch).length > 0) {
        const relationalUserId = await ensureAuthenticatedRelationalUser(userId)
        const hasConfiguredTarget = [calories, proteinG, carbsG, fatG, fiberG].some((value) => value !== undefined && value !== null)
        if (!hasConfiguredTarget && [calories, proteinG, carbsG, fatG, fiberG].every((value) => value !== undefined)) {
          await deleteCurrentHealthGoal(relationalUserId)
        } else {
          await upsertCurrentHealthGoal(relationalUserId, goalPatch)
        }
      }
      if (objectives !== undefined) set['goals.objectives'] = objectives
    } else {
      const restGoals = { ...input.goals }
      delete restGoals.waterGoalMl
      delete restGoals.waterGoalCustomized
      unsetNullableFields(restGoals, 'goals', set, unset)
    }

    if (waterGoalCustomized === false) {
      const [user, settings] = await Promise.all([
        User.findById(userId).select('weightKg heightCm age activityLevel'),
        ensureSettings(userId),
      ])
      const rec = user
        ? calculateRecommendedWaterGoal({
            weightKg: user.weightKg,
            heightCm: user.heightCm,
            age: user.age,
            activityLevel: user.activityLevel,
            pregnancyStatus: settings.healthAssessment?.pregnancyStatus,
            relevantConditionStatus: settings.healthAssessment?.relevantConditionStatus,
          })
        : null
      set['goals.waterGoalCustomized'] = false
      if (rec?.recommendedWaterGoalMl !== null && rec?.recommendedWaterGoalMl !== undefined) {
        set['goals.waterGoalMl'] = rec.recommendedWaterGoalMl
      } else {
        unset['goals.waterGoalMl'] = 1
      }
    } else if (waterGoalMl === null) {
      unset['goals.waterGoalMl'] = 1
      set['goals.waterGoalCustomized'] = false
    } else if (waterGoalMl !== undefined) {
      set['goals.waterGoalMl'] = waterGoalMl
      set['goals.waterGoalCustomized'] = true
    }
  }
  if (input.foodPreferences) unsetNullableFields(input.foodPreferences as Record<string, unknown>, 'foodPreferences', set, unset)
  if (input.applicationPreferences) unsetNullableFields(input.applicationPreferences as Record<string, unknown>, 'applicationPreferences', set, unset)
  if (Object.keys(set).length || Object.keys(unset).length) {
    await ensureSettings(userId)
    await UserSettings.updateOne(
      { userId: new mongoose.Types.ObjectId(userId) },
      { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      { runValidators: true },
    )
  }
  if (input.profile || input.goals) {
    await refreshTodayGoalSnapshot(userId)
  }
  return getUserSettings(userId, config)
}

export async function getUserProfile(userId: string) {
  const user = await User.findById(userId)
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'The account could not be found.')
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
    age: user.age ?? null,
    gender: user.gender ?? null,
    heightCm: user.heightCm ?? null,
    weightKg: user.weightKg ?? null,
    activityLevel: user.activityLevel ?? null,
  }
}
