import apiClient from './client'
import { mapSettingsFromApi, styleToApi, type SettingsApiResponse } from '../lib/settingsMapper'
import type { ApplicationPreferences, FoodPreferences, UserSettings } from '../types/settings'

export { mapSettingsFromApi }

function toApiSettings(settings: UserSettings) {
  const { profile, goals, foodPreferences, applicationPreferences } = settings
  return {
    profile: {
      fullName: profile.fullName,
      age: profile.age,
      gender: profile.gender || null,
      heightCm: profile.heightCm,
      weightKg: profile.weightKg,
      activityLevel: profile.activityLevel ?? null,
    },
    goals: {
      calories: goals.calories,
      proteinG: goals.proteinG,
      carbsG: goals.carbsG,
      fatG: goals.fatG,
      ...(goals.fiberG !== undefined ? { fiberG: goals.fiberG } : {}),
      ...(goals.waterGoalMl !== undefined ? { waterGoalMl: goals.waterGoalMl } : {}),
      ...(goals.waterGoalCustomized !== undefined ? { waterGoalCustomized: goals.waterGoalCustomized } : {}),
      objectives: goals.objectives,
    },
    foodPreferences: {
      ...foodPreferences,
      foodStyle: styleToApi[foodPreferences.foodStyle],
    },
    applicationPreferences: {
      ...applicationPreferences,
      mealReminderTime: applicationPreferences.mealReminderTime || null,
      hydrationReminderTime: applicationPreferences.hydrationReminderTime || null,
      theme: 'LIGHT',
    },
  }
}

export async function fetchSettings(): Promise<UserSettings> {
  const { data } = await apiClient.get<{ settings: SettingsApiResponse }>('/settings')
  return mapSettingsFromApi(data.settings)
}

export async function updateSettings(settings: UserSettings): Promise<UserSettings> {
  const { data } = await apiClient.put<{ settings: SettingsApiResponse }>('/settings', toApiSettings(settings))
  return mapSettingsFromApi(data.settings)
}

export async function updateProfile(profile: UserSettings['profile']): Promise<UserSettings> {
  const { data } = await apiClient.put<{ settings: SettingsApiResponse }>('/profile', {
    fullName: profile.fullName,
    age: profile.age,
    gender: profile.gender || null,
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
    activityLevel: profile.activityLevel ?? null,
  })
  return mapSettingsFromApi(data.settings)
}

export type { ApplicationPreferences, FoodPreferences }
