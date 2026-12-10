import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mapSettingsFromApi } from '../src/lib/settingsMapper.ts'

test('mapSettingsFromApi maps persisted waterGoalMl and defaults missing values to null', () => {
  const withGoal = mapSettingsFromApi({
    profile: { fullName: 'Test User', email: 'test@example.com' },
    goals: { calories: 2000, waterGoalMl: 2500, objectives: ['Stay hydrated'] },
    foodPreferences: { foodStyle: 'NOT_SET' },
    applicationPreferences: { timezone: 'UTC' },
  })
  assert.equal(withGoal.goals.waterGoalMl, 2500)
  assert.equal(withGoal.goals.calories, 2000)

  const withoutGoal = mapSettingsFromApi({
    profile: { fullName: 'Test User', email: 'test@example.com' },
    goals: { objectives: [] },
    foodPreferences: { foodStyle: 'NOT_SET' },
    applicationPreferences: { timezone: 'UTC' },
  })
  assert.equal(withoutGoal.goals.waterGoalMl, null)
})
