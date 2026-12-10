import assert from 'node:assert/strict'
import request from 'supertest'
import { after, before, test } from 'node:test'
import { createApp } from '../app/app.js'
import { connectToMongo, disconnectFromMongo } from '../app/database/mongo.js'
import { User, UserSettings } from '../app/models/index.js'
import { calculateRecommendedWaterGoal, WATER_CONSERVATIVE_CAP_ML } from '../app/services/waterGoalService.js'
import { dropIsolatedMongoDatabase, isolatedTestConfig } from './helpers.js'

const config = isolatedTestConfig('water_goal')
const app = createApp(config)
const origin = config.frontendOrigin
const password = 'Wellora-Water-Goal-Test-Password-2026!'

async function csrf(client: ReturnType<typeof request.agent>) {
  const response = await client.get('/api/auth/csrf').set('Origin', origin)
  assert.equal(response.status, 200)
  return response.body.csrfToken as string
}

async function sendJson(client: ReturnType<typeof request.agent>, method: 'post' | 'put', path: string, body: unknown) {
  const token = await csrf(client)
  return client[method](path).set('Origin', origin).set('X-CSRF-Token', token).send(body)
}

before(async () => {
  await connectToMongo(config)
  await Promise.all([User.syncIndexes(), UserSettings.syncIndexes()])
})

after(async () => {
  if (User.db.readyState === 1) {
    await dropIsolatedMongoDatabase(User.db, config.mongoDatabase)
  }
  await disconnectFromMongo()
})

test('calculateRecommendedWaterGoal handles weights, BMI context, missing weight, and conservative conditions', () => {
  const missing = calculateRecommendedWaterGoal({ heightCm: 170, age: 28 })
  assert.equal(missing.status, 'INCOMPLETE')
  assert.equal(missing.recommendedWaterGoalMl, null)

  const normal = calculateRecommendedWaterGoal({
    weightKg: 60,
    heightCm: 168,
    age: 26,
    activityLevel: 'MODERATELY_ACTIVE',
  })
  assert.equal(normal.status, 'AVAILABLE')
  assert.equal(normal.bmiCategory, 'HEALTHY_RANGE')
  assert.equal(normal.recommendedWaterGoalMl, 2350)
  assert.equal(normal.isConservativeGuidance, false)

  const higherWeight = calculateRecommendedWaterGoal({
    weightKg: 85,
    heightCm: 175,
    age: 30,
    activityLevel: 'MODERATELY_ACTIVE',
  })
  assert.equal(higherWeight.status, 'AVAILABLE')
  assert.ok((higherWeight.recommendedWaterGoalMl ?? 0) > (normal.recommendedWaterGoalMl ?? 0))

  // High BMI uses contextual adjusted weight rather than inflating linearly
  const highBmi = calculateRecommendedWaterGoal({
    weightKg: 130,
    heightCm: 165,
    age: 35,
    activityLevel: 'SEDENTARY',
  })
  assert.equal(highBmi.bmiCategory, 'OBESITY')
  assert.ok((highBmi.recommendedWaterGoalMl ?? 0) < 3500)

  // Relevant condition applies conservative cap and guidance
  const conservative = calculateRecommendedWaterGoal({
    weightKg: 90,
    heightCm: 175,
    age: 40,
    activityLevel: 'HIGH',
    relevantConditionStatus: 'YES',
  })
  assert.equal(conservative.isConservativeGuidance, true)
  assert.ok((conservative.recommendedWaterGoalMl ?? 0) <= WATER_CONSERVATIVE_CAP_ML)
})

test('assessment auto-calculates water goal, preserves custom goal across updates, resets, and isolates users', async () => {
  const userA = request.agent(app)
  const userB = request.agent(app)

  await sendJson(userA, 'post', '/api/auth/register', {
    fullName: 'Water Goal A', email: 'water.a@example.test', password, confirmPassword: password,
  })
  await sendJson(userA, 'post', '/api/auth/login', { email: 'water.a@example.test', password })

  const beforeAssessment = await userA.get('/api/settings').set('Origin', origin)
  assert.equal(beforeAssessment.status, 200)
  assert.equal(beforeAssessment.body.settings.goals.waterGoalStatus, 'INCOMPLETE')
  assert.equal(beforeAssessment.body.settings.goals.waterGoalMl, undefined)

  // Completing assessment auto-calculates and persists waterGoalMl
  const assessmentRes = await sendJson(userA, 'put', '/api/settings/health-assessment', {
    dateOfBirth: '1996-06-15',
    gender: 'MALE',
    sexForEquation: 'MALE',
    heightCm: 172,
    weightKg: 65,
    activityLevel: 'MODERATELY_ACTIVE',
    workoutDuration: '30_TO_60_MIN',
    workoutDaysPerWeek: 3,
    bodyGoal: 'MAINTAIN',
    goalType: 'MAINTAIN',
    targetWeightKg: 65,
    foodStyle: 'VEGETARIAN',
    allergies: [],
    dietaryPreferences: [],
    foodsToAvoid: [],
    foodPreferencesReviewed: true,
    pregnancyStatus: 'NO',
    relevantConditionStatus: 'NO',
  })
  assert.equal(assessmentRes.status, 200)

  const afterAssessment = await userA.get('/api/settings').set('Origin', origin)
  assert.equal(afterAssessment.status, 200)
  const firstRecommended = afterAssessment.body.settings.goals.recommendedWaterGoalMl as number
  assert.ok(firstRecommended >= 2000)
  assert.equal(afterAssessment.body.settings.goals.waterGoalMl, firstRecommended)
  assert.equal(afterAssessment.body.settings.goals.waterGoalCustomized, false)

  // Updating assessment recalculates auto goal when not customized
  await sendJson(userA, 'put', '/api/settings/health-assessment', {
    weightKg: 75,
    targetWeightKg: 75,
  })
  const afterWeightIncrease = await userA.get('/api/settings').set('Origin', origin)
  const secondRecommended = afterWeightIncrease.body.settings.goals.recommendedWaterGoalMl as number
  assert.ok(secondRecommended > firstRecommended)
  assert.equal(afterWeightIncrease.body.settings.goals.waterGoalMl, secondRecommended)
  assert.equal(afterWeightIncrease.body.settings.goals.waterGoalCustomized, false)

  // Custom higher goal persists and is preserved when assessment changes
  const customGoalMl = secondRecommended + 500
  const customSave = await sendJson(userA, 'put', '/api/settings', {
    goals: { waterGoalMl: customGoalMl, waterGoalCustomized: true },
  })
  assert.equal(customSave.status, 200)
  assert.equal(customSave.body.settings.goals.waterGoalMl, customGoalMl)
  assert.equal(customSave.body.settings.goals.waterGoalCustomized, true)

  await sendJson(userA, 'put', '/api/settings/health-assessment', {
    weightKg: 62,
    targetWeightKg: 62,
  })
  const afterAssessmentWhileCustomized = await userA.get('/api/settings').set('Origin', origin)
  assert.equal(afterAssessmentWhileCustomized.body.settings.goals.waterGoalMl, customGoalMl)
  assert.equal(afterAssessmentWhileCustomized.body.settings.goals.waterGoalCustomized, true)
  const thirdRecommended = afterAssessmentWhileCustomized.body.settings.goals.recommendedWaterGoalMl as number
  assert.ok(thirdRecommended < secondRecommended)

  // Resetting custom goal restores the latest recommended goal
  const resetRes = await sendJson(userA, 'put', '/api/settings', {
    goals: { waterGoalCustomized: false },
  })
  assert.equal(resetRes.status, 200)
  assert.equal(resetRes.body.settings.goals.waterGoalCustomized, false)
  assert.equal(resetRes.body.settings.goals.waterGoalMl, thirdRecommended)

  // Invalid custom goals rejected
  const tooLow = await sendJson(userA, 'put', '/api/settings', { goals: { waterGoalMl: 100 } })
  assert.equal(tooLow.status, 400)
  const tooHigh = await sendJson(userA, 'put', '/api/settings', { goals: { waterGoalMl: 15000 } })
  assert.equal(tooHigh.status, 400)

  // User isolation
  await sendJson(userB, 'post', '/api/auth/register', {
    fullName: 'Water Goal B', email: 'water.b@example.test', password, confirmPassword: password,
  })
  await sendJson(userB, 'post', '/api/auth/login', { email: 'water.b@example.test', password })
  const userBSettings = await userB.get('/api/settings').set('Origin', origin)
  assert.equal(userBSettings.body.settings.goals.waterGoalMl, undefined)
  assert.equal(userBSettings.body.settings.goals.waterGoalStatus, 'INCOMPLETE')
})
