import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mapSettingsFromApi } from '../src/lib/settingsMapper.ts'
import { computeWaterProgressSummary, validateCustomHigherWaterGoal } from '../src/lib/waterGoalSummary.ts'

test('computeWaterProgressSummary caps visual fill at 100% and never shows negative remaining', () => {
  const under = computeWaterProgressSummary({
    consumedMl: 1000,
    activeGoalMl: 2500,
    recommendedGoalMl: 2500,
    isCustomized: false,
  })
  assert.equal(under.remainingMl, 1500)
  assert.equal(under.exceededMl, 0)
  assert.equal(under.percentage, 40)
  assert.equal(under.visualFillPercent, 40)
  assert.equal(under.goalSourceLabel, 'Assessment-based')

  const over = computeWaterProgressSummary({
    consumedMl: 3500,
    activeGoalMl: 3000,
    recommendedGoalMl: 2500,
    isCustomized: true,
  })
  assert.equal(over.remainingMl, 0)
  assert.equal(over.exceededMl, 500)
  assert.ok(Math.abs((over.percentage ?? 0) - 116.666) < 0.01)
  assert.equal(over.visualFillPercent, 100)
  assert.equal(over.goalSourceLabel, 'Custom')
  assert.equal(over.differenceFromRecommendedMl, 500)
})

test('validateCustomHigherWaterGoal enforces lower recommended bound and safety upper bound', () => {
  assert.equal(validateCustomHigherWaterGoal('2200', 2500).ok, false)
  assert.equal(validateCustomHigherWaterGoal('6500', 2500).ok, false)
  assert.equal(validateCustomHigherWaterGoal('', 2500).ok, false)

  const valid = validateCustomHigherWaterGoal('3000', 2500)
  assert.equal(valid.ok, true)
  if (valid.ok) assert.equal(valid.valueMl, 3000)
})

test('mapSettingsFromApi maps assessment-based and custom water goal metadata', () => {
  const mapped = mapSettingsFromApi({
    profile: { fullName: 'Test User', email: 'test@example.com' },
    goals: {
      waterGoalMl: 3000,
      recommendedWaterGoalMl: 2500,
      waterGoalCustomized: true,
      waterGoalStatus: 'AVAILABLE',
      waterGoalGuidance: 'Estimated daily hydration goal.',
      waterGoalConservative: false,
      objectives: [],
    },
    foodPreferences: {},
    applicationPreferences: {},
  })
  assert.equal(mapped.goals.waterGoalMl, 3000)
  assert.equal(mapped.goals.recommendedWaterGoalMl, 2500)
  assert.equal(mapped.goals.waterGoalCustomized, true)
  assert.equal(mapped.goals.waterGoalStatus, 'AVAILABLE')
})
