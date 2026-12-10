import assert from 'node:assert/strict'
import { test } from 'node:test'
import { healthAssessmentSchema } from '../app/validators/settings.js'

const validAnswers = {
  dateOfBirth: '1992-04-12',
  gender: 'OTHER',
  sexForEquation: 'PREFER_NOT_TO_SAY',
  heightCm: 172,
  weightKg: 72,
  activityLevel: 'LIGHTLY_ACTIVE',
  workoutDuration: '30_TO_60_MIN',
  workoutDaysPerWeek: 3,
  bodyGoal: 'MAINTAIN',
  goalType: 'MAINTAIN',
  targetWeightKg: 72,
  pregnancyStatus: 'NO',
  relevantConditionStatus: 'NO',
  foodPreferencesReviewed: true,
}

test('onboarding accepts a declined calorie-equation coefficient without substituting gender', () => {
  const parsed = healthAssessmentSchema.parse(validAnswers)
  assert.equal(parsed.gender, 'OTHER')
  assert.equal(parsed.sexForEquation, 'PREFER_NOT_TO_SAY')
})

test('onboarding rejects impossible and future date-only birth dates', () => {
  for (const dateOfBirth of ['2001-02-29', '2999-01-01', 'not-a-date']) {
    assert.equal(healthAssessmentSchema.safeParse({ ...validAnswers, dateOfBirth }).success, false)
  }
})

test('onboarding rejects incompatible Lean and Bulk goal-weight combinations', () => {
  const leanConflict = healthAssessmentSchema.safeParse({ ...validAnswers, bodyGoal: 'LEAN', goalType: 'LOSE', targetWeightKg: 72 })
  const bulkConflict = healthAssessmentSchema.safeParse({ ...validAnswers, bodyGoal: 'BULK', goalType: 'GAIN', targetWeightKg: 70 })
  assert.equal(leanConflict.success, false)
  assert.equal(bulkConflict.success, false)
})

test('workout duration cannot imply activity level and no-workout requires zero days', () => {
  const noWorkoutConflict = healthAssessmentSchema.safeParse({ ...validAnswers, workoutDuration: 'NONE', workoutDaysPerWeek: 2 })
  const missingActivity = healthAssessmentSchema.parse({ ...validAnswers, activityLevel: undefined })
  assert.equal(noWorkoutConflict.success, false)
  assert.equal(missingActivity.activityLevel, undefined, 'workout duration must not infer activity level')
})
