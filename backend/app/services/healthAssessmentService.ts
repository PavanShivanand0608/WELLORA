import mongoose from 'mongoose'
import { User, UserSettings } from '../models/index.js'
import type { HealthAssessmentInput } from '../validators/settings.js'
import { AppError } from '../utils/AppError.js'
import { calculateAgeFromDateOfBirth, calculateHealthEstimate, getAssessmentCompletion, targetWeightValidationError } from './healthEstimate.js'
import { refreshTodayGoalSnapshot } from './personalizedNutrientGoalsService.js'
import { syncAutoWaterGoalIfNotCustomized } from './settingsService.js'

async function ensureSettings(userId: string) {
  const objectId = new mongoose.Types.ObjectId(userId)
  return UserSettings.findOneAndUpdate(
    { userId: objectId },
    { $setOnInsert: { userId: objectId } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true },
  )
}

function profileView(user: InstanceType<typeof User>, timezone: string) {
  const age = user.dateOfBirth ? calculateAgeFromDateOfBirth(user.dateOfBirth, timezone) : user.age ?? null
  return {
    age,
    dateOfBirth: user.dateOfBirth ?? null,
    gender: user.gender ?? null,
    sexForEquation: user.sexForEquation ?? null,
    heightCm: user.heightCm ?? null,
    weightKg: user.weightKg ?? null,
    activityLevel: user.activityLevel ?? null,
  }
}

export async function getHealthAssessment(userId: string) {
  if (!mongoose.isValidObjectId(userId)) throw new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.')
  const [user, settings] = await Promise.all([User.findById(userId), ensureSettings(userId)])
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'The account could not be found.')

  const timezone = settings.applicationPreferences?.timezone ?? 'UTC'
  const profile = profileView(user, timezone)
  // Nested Mongoose schemas are subdocuments. Spreading one directly only
  // copies Mongoose internals, so serialize it before using its fields in
  // estimates and API responses.
  const settingsData = settings.toObject()
  const assessment = settingsData.healthAssessment ?? {}
  if (!assessment.bodyGoal && assessment.goalType) {
    assessment.bodyGoal = assessment.goalType === 'LOSE' ? 'LEAN' : assessment.goalType === 'GAIN' ? 'BULK' : 'MAINTAIN'
  }
  const foodPreferences = settingsData.foodPreferences ?? {
    foodStyle: 'NOT_SET', allergies: [], dietaryPreferences: [], foodsToAvoid: [], favouriteCategories: [],
  }
  const completion = getAssessmentCompletion({ profile, assessment })
  const estimate = calculateHealthEstimate({ ...profile, ...assessment })
  return {
    profile,
    assessment,
    foodPreferences,
    completion,
    estimate,
    dataSources: { profile: 'MONGODB', assessment: 'MONGODB', foodPreferences: 'MONGODB', configuredNutritionGoals: 'POSTGRESQL' },
  }
}

export async function updateHealthAssessment(userId: string, input: HealthAssessmentInput) {
  if (!mongoose.isValidObjectId(userId)) throw new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.')
  const [currentUser, currentSettings] = await Promise.all([
    User.findById(userId).select('weightKg dateOfBirth'),
    UserSettings.findOne({ userId: new mongoose.Types.ObjectId(userId) }).select('healthAssessment.bodyGoal healthAssessment.goalType healthAssessment.targetWeightKg applicationPreferences.timezone'),
  ])
  if (!currentUser) throw new AppError(404, 'USER_NOT_FOUND', 'The account could not be found.')

  // Updates are partial, so validate goal/weight invariants against the merged
  // persisted state rather than only the fields present in this request.
  const currentWeight = input.weightKg === undefined ? currentUser.weightKg : input.weightKg ?? undefined
  const mappedBodyGoal = input.bodyGoal === undefined ? undefined
    : input.bodyGoal === 'LEAN' ? 'LOSE' : input.bodyGoal === 'BULK' ? 'GAIN' : 'MAINTAIN'
  const mappedLegacyGoal = input.goalType === undefined ? undefined
    : input.goalType === 'LOSE' ? 'LEAN' : input.goalType === 'GAIN' ? 'BULK' : 'MAINTAIN'
  const goalType = mappedBodyGoal ?? (input.goalType === undefined ? currentSettings?.healthAssessment?.goalType : input.goalType ?? undefined)
  const bodyGoal = input.bodyGoal ?? mappedLegacyGoal
  const targetWeight = input.targetWeightKg === undefined
    ? currentSettings?.healthAssessment?.targetWeightKg
    : input.targetWeightKg ?? undefined
  const targetError = targetWeightValidationError(goalType, currentWeight, targetWeight)
  if (targetError) throw new AppError(400, 'INVALID_HEALTH_GOAL', targetError)

  const timezone = currentSettings?.applicationPreferences?.timezone ?? 'UTC'
  const derivedAge = input.dateOfBirth ? calculateAgeFromDateOfBirth(input.dateOfBirth, timezone) : undefined
  if (input.dateOfBirth && derivedAge === null) throw new AppError(400, 'INVALID_DATE_OF_BIRTH', 'Date of birth is invalid or in the future.')
  const profileInput: Record<string, unknown> = { ...input }
  if (input.dateOfBirth !== undefined) {
    if (input.dateOfBirth === null) {
      profileInput.age = null
    } else {
      profileInput.age = derivedAge
    }
  }
  if (bodyGoal !== undefined) profileInput.goalType = bodyGoal === 'LEAN' ? 'LOSE' : bodyGoal === 'BULK' ? 'GAIN' : 'MAINTAIN'
  const profileFields = ['age', 'dateOfBirth', 'gender', 'sexForEquation', 'heightCm', 'weightKg', 'activityLevel'] as const
  const profileSet: Record<string, unknown> = {}
  const profileUnset: Record<string, 1> = {}
  for (const field of profileFields) {
    const value = profileInput[field]
    if (value === null) profileUnset[field] = 1
    else if (value !== undefined) profileSet[field] = value
  }
  if (Object.keys(profileSet).length || Object.keys(profileUnset).length) {
    const updated = await User.findByIdAndUpdate(
      userId,
      { ...(Object.keys(profileSet).length ? { $set: profileSet } : {}), ...(Object.keys(profileUnset).length ? { $unset: profileUnset } : {}) },
      { returnDocument: 'after', runValidators: true },
    )
    if (!updated) throw new AppError(404, 'USER_NOT_FOUND', 'The account could not be found.')
  }

  const settingsSet: Record<string, unknown> = {}
  const settingsUnset: Record<string, 1> = {}
  const assessmentFields = ['pregnancyStatus', 'relevantConditionStatus', 'bodyGoal', 'workoutDuration', 'workoutDaysPerWeek', 'goalType', 'targetWeightKg', 'targetTimelineWeeks', 'foodPreferencesReviewed'] as const
  for (const field of assessmentFields) {
    const value = field === 'bodyGoal' ? bodyGoal : field === 'goalType' ? goalType : input[field]
    if (value === null) settingsUnset[`healthAssessment.${field}`] = 1
    else if (value !== undefined) settingsSet[`healthAssessment.${field}`] = value
  }
  const preferenceFields = ['foodStyle', 'allergies', 'dietaryPreferences', 'foodsToAvoid'] as const
  for (const field of preferenceFields) {
    const value = input[field]
    if (value !== undefined) settingsSet[`foodPreferences.${field}`] = value
  }

  if (Object.keys(settingsSet).length || Object.keys(settingsUnset).length) {
    await ensureSettings(userId)
    await UserSettings.updateOne(
      { userId: new mongoose.Types.ObjectId(userId) },
      { ...(Object.keys(settingsSet).length ? { $set: settingsSet } : {}), ...(Object.keys(settingsUnset).length ? { $unset: settingsUnset } : {}) },
      { runValidators: true },
    )
  }
  await syncAutoWaterGoalIfNotCustomized(userId)
  await refreshTodayGoalSnapshot(userId)
  return getHealthAssessment(userId)
}
