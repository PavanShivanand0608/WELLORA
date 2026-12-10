import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculateAgeFromDateOfBirth, calculateHealthEstimate, getAssessmentCompletion } from '../app/services/healthEstimate.js'

test('BMI uses kilograms and metres and only classifies adults aged 20 or older', () => {
  const adult = calculateHealthEstimate({ age: 30, weightKg: 70, heightCm: 175, sexForEquation: 'FEMALE', activityLevel: 'LOW', pregnancyStatus: 'NO', relevantConditionStatus: 'NO', goalType: 'MAINTAIN' })
  assert.equal(adult.bmi, 22.9)
  assert.equal(adult.bmiInterpretation, 'HEALTHY_RANGE')
  const teen = calculateHealthEstimate({ age: 19, weightKg: 70, heightCm: 175 })
  assert.equal(teen.bmi, 22.9)
  assert.equal(teen.bmiInterpretation, null)
  assert.match(teen.bmiInterpretationNote, /percentiles/)
})

test('Mifflin–St Jeor REE and activity-factor maintenance estimates are calculated and rounded', () => {
  const male = calculateHealthEstimate({ age: 30, sexForEquation: 'MALE', heightCm: 170, weightKg: 70, activityLevel: 'MODERATE', pregnancyStatus: 'NO', relevantConditionStatus: 'NO', goalType: 'MAINTAIN' })
  assert.equal(male.restingEnergyKcal, 1620)
  assert.equal(male.tdeeKcal, 2510)
  assert.equal(male.dailyCalorieTargetKcal, 2510)
  assert.equal(male.status, 'AVAILABLE')

  const female = calculateHealthEstimate({ age: 30, sexForEquation: 'FEMALE', heightCm: 170, weightKg: 70, activityLevel: 'LOW', pregnancyStatus: 'NO', relevantConditionStatus: 'NO' })
  assert.equal(female.restingEnergyKcal, 1450)
  assert.equal(female.dailyCalorieTargetKcal, null)
})

test('out-of-range age, declined equation coefficient, and safety review suppress energy estimates', () => {
  const minor = calculateHealthEstimate({ age: 18, sexForEquation: 'FEMALE', heightCm: 165, weightKg: 60, activityLevel: 'LOW', pregnancyStatus: 'NO', relevantConditionStatus: 'NO' })
  assert.equal(minor.status, 'AGE_OUT_OF_RANGE')
  assert.equal(minor.tdeeKcal, null)

  const declined = calculateHealthEstimate({ age: 25, sexForEquation: 'PREFER_NOT_TO_SAY', heightCm: 165, weightKg: 60, activityLevel: 'LOW', pregnancyStatus: 'NO', relevantConditionStatus: 'NO' })
  assert.equal(declined.status, 'EQUATION_SEX_UNAVAILABLE')

  const safety = calculateHealthEstimate({ age: 25, sexForEquation: 'FEMALE', heightCm: 165, weightKg: 60, activityLevel: 'LOW', pregnancyStatus: 'PREFER_NOT_TO_SAY', relevantConditionStatus: 'NO' })
  assert.equal(safety.status, 'SAFETY_REVIEW')
  assert.equal(safety.tdeeKcal, null)
})

test('weight-loss and weight-gain goals calculate safe calorie and macro targets', () => {
  const lose = calculateHealthEstimate({ age: 35, sexForEquation: 'FEMALE', heightCm: 165, weightKg: 70, activityLevel: 'MODERATE', pregnancyStatus: 'NO', relevantConditionStatus: 'NO', goalType: 'LOSE' })
  assert.equal(lose.tdeeKcal, 2170)
  assert.equal(lose.maintenanceCaloriesKcal, 2170)
  assert.equal(lose.dailyCalorieTargetKcal, 1670)
  assert.equal(lose.status, 'AVAILABLE')
  assert.deepEqual(lose.macroTargets, {
    proteinG: Math.round((1670 * 0.2) / 4),
    carbsG: Math.round((1670 * 0.5) / 4),
    fatG: Math.round((1670 * 0.3) / 9),
  })

  const lowTdeeLose = calculateHealthEstimate({ age: 50, sexForEquation: 'FEMALE', heightCm: 150, weightKg: 48, activityLevel: 'LOW', pregnancyStatus: 'NO', relevantConditionStatus: 'NO', goalType: 'LOSE' })
  assert.equal(lowTdeeLose.dailyCalorieTargetKcal, 1200)

  const gain = calculateHealthEstimate({ age: 30, sexForEquation: 'MALE', heightCm: 175, weightKg: 65, activityLevel: 'MODERATE', pregnancyStatus: 'NO', relevantConditionStatus: 'NO', goalType: 'GAIN' })
  assert.equal(gain.tdeeKcal, 2480)
  assert.equal(gain.dailyCalorieTargetKcal, 2780)
  assert.equal(gain.status, 'AVAILABLE')
  assert.ok(gain.macroTargets)
})

test('personalization stays disabled until required health and food-preference answers are complete and safe', () => {
  const profile = { age: 32, dateOfBirth: '1994-01-01', gender: 'MALE', sexForEquation: 'MALE' as const, heightCm: 175, weightKg: 75, activityLevel: 'MODERATELY_ACTIVE' as const }
  const assessment = { pregnancyStatus: 'NO' as const, relevantConditionStatus: 'NO' as const, bodyGoal: 'MAINTAIN' as const, workoutDuration: '30_TO_60_MIN', workoutDaysPerWeek: 3, foodPreferencesReviewed: true }
  assert.equal(getAssessmentCompletion({ profile, assessment }).personalizedRecommendationsAllowed, true)
  assert.equal(getAssessmentCompletion({ profile, assessment: { ...assessment, relevantConditionStatus: 'YES' } }).personalizedRecommendationsAllowed, false)
  const incomplete = getAssessmentCompletion({ profile, assessment: { ...assessment, foodPreferencesReviewed: false } })
  assert.equal(incomplete.complete, false)
  assert.equal(incomplete.personalizedRecommendationsAllowed, false)
})

test('date of birth derives age in the account timezone, including birthday boundaries', () => {
  const beforeBirthday = new Date('2026-12-08T12:00:00.000Z')
  assert.equal(calculateAgeFromDateOfBirth('2000-12-09', 'Asia/Kolkata', beforeBirthday), 25)
  assert.equal(calculateAgeFromDateOfBirth('2000-12-08', 'Asia/Kolkata', beforeBirthday), 26)
  assert.equal(calculateAgeFromDateOfBirth('2027-01-01', 'UTC', beforeBirthday), null)
  assert.equal(calculateAgeFromDateOfBirth('2001-02-29', 'UTC', beforeBirthday), null)
})

test('five approved activity factors produce corresponding maintenance estimates', () => {
  const base = { age: 35, sexForEquation: 'MALE' as const, heightCm: 175, weightKg: 75, pregnancyStatus: 'NO' as const, relevantConditionStatus: 'NO' as const, goalType: 'MAINTAIN' as const }
  const cases = [
    ['SEDENTARY', 1.2], ['LIGHTLY_ACTIVE', 1.375], ['MODERATELY_ACTIVE', 1.55], ['VERY_ACTIVE', 1.725], ['EXTRA_ACTIVE', 1.9],
  ] as const
  const ree = Math.round((10 * 75 + 6.25 * 175 - 5 * 35 + 5) / 10) * 10
  for (const [activityLevel, factor] of cases) {
    assert.equal(calculateHealthEstimate({ ...base, activityLevel }).tdeeKcal, Math.round(ree * factor / 10) * 10)
  }
})
