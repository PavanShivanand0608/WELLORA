import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildExerciseRecommendations } from '../src/lib/exerciseRecommendations.ts'
import type { HealthAssessmentResponse } from '../src/types/healthAssessment.ts'

function makeAssessment(overrides: {
  age?: number
  activityLevel?: HealthAssessmentResponse['profile']['activityLevel']
  goalType?: HealthAssessmentResponse['assessment']['goalType']
  relevantConditionStatus?: 'NO' | 'YES' | 'PREFER_NOT_TO_SAY'
  complete?: boolean
}): HealthAssessmentResponse {
  return {
    profile: {
      dateOfBirth: '1994-01-01',
      gender: 'FEMALE',
      age: overrides.age ?? 32,
      sexForEquation: 'FEMALE',
      heightCm: 165,
      weightKg: 65,
      activityLevel: overrides.activityLevel ?? 'MODERATELY_ACTIVE',
    },
    assessment: {
      foodPreferencesReviewed: true,
      pregnancyStatus: 'NO',
      relevantConditionStatus: overrides.relevantConditionStatus ?? 'NO',
      bodyGoal: 'MAINTAIN',
      workoutDuration: '30_TO_60_MIN',
      workoutDaysPerWeek: 3,
      goalType: overrides.goalType ?? 'MAINTAIN',
      targetWeightKg: null,
      targetTimelineWeeks: null,
    },
    foodPreferences: {
      foodStyle: 'VEGETARIAN',
      allergies: [],
      dietaryPreferences: [],
      foodsToAvoid: [],
    },
    completion: {
      complete: overrides.complete ?? true,
      missingFields: overrides.complete === false ? ['activityLevel'] : [],
      personalizedRecommendationsAllowed: true,
    },
    estimate: {
      bmi: 23.9,
      bmiInterpretation: 'HEALTHY_RANGE',
      bmiInterpretationNote: 'Screening',
      restingEnergyKcal: 1400,
      tdeeKcal: 2170,
      maintenanceCaloriesKcal: 2170,
      dailyCalorieTargetKcal: 2170,
      status: 'AVAILABLE',
      explanation: 'OK',
      assumptions: [],
    },
  }
}

test('incomplete assessment falls back to beginner-friendly recommendations with guidance', () => {
  const plan = buildExerciseRecommendations(makeAssessment({ complete: false }))
  assert.ok(plan.safetyNote?.includes('Complete your wellness assessment'))
  assert.ok(plan.recommendations.every((r) => r.beginnerFriendly))
})

test('low-activity and medical-condition profiles receive only beginner-friendly low-impact options and safety guidance', () => {
  const lowPlan = buildExerciseRecommendations(makeAssessment({ activityLevel: 'SEDENTARY' }))
  assert.ok(lowPlan.recommendations.every((r) => r.beginnerFriendly))
  assert.ok(lowPlan.safetyNote?.includes('low-impact'))

  const medPlan = buildExerciseRecommendations(makeAssessment({ activityLevel: 'VERY_ACTIVE', relevantConditionStatus: 'YES' }))
  assert.ok(medPlan.recommendations.every((r) => r.beginnerFriendly))
  assert.ok(medPlan.safetyNote?.includes('qualified healthcare or fitness professional'))
})

test('moderately active healthy adult receives all 9 exercise categories and goal-aligned ordering', () => {
  const gainPlan = buildExerciseRecommendations(makeAssessment({ activityLevel: 'MODERATELY_ACTIVE', goalType: 'GAIN' }))
  assert.equal(gainPlan.recommendations.length, 9)
  assert.equal(gainPlan.recommendations[0]?.category, 'Strength training')
  assert.equal(gainPlan.safetyNote, null)
})
