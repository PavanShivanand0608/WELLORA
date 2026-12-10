import assert from 'node:assert/strict'
import request, { type SuperAgentTest } from 'supertest'
import { after, before, test } from 'node:test'
import { createApp } from '../app/app.js'
import { connectToMongo, disconnectFromMongo } from '../app/database/mongo.js'
import { Meal, Nutrition, RecommendationFeedback, User, UserGoalSnapshot, UserSettings } from '../app/models/index.js'
import { calculatePersonalizedNutrientGoals, REFERENCE_VERSION } from '../app/services/personalizedNutrientGoalsService.js'
import { buildGapBasedRecommendations } from '../app/services/indianFoodReference.js'
import type { PersonalizedNutritionReport } from '../app/services/personalizedNutritionTrackingService.js'
import { dropIsolatedMongoDatabase, isolatedTestConfig } from './helpers.js'

const testConfig = isolatedTestConfig('personalized_nutrition')
if (!testConfig.mongoDatabase.endsWith('_test')) throw new Error('Requires isolated *_test database.')
const app = createApp(testConfig)
const origin = testConfig.frontendOrigin
const agent = () => request.agent(app)
const password = 'Wellora-Personalized-Nutrition-2026!'

async function csrf(client: SuperAgentTest) {
  const res = await client.get('/api/auth/csrf').set('Origin', origin)
  assert.equal(res.status, 200)
  return res.body.csrfToken as string
}

async function sendJson(client: SuperAgentTest, method: 'post' | 'put' | 'delete', path: string, body: unknown = {}) {
  const token = await csrf(client)
  return client[method](path).set('Origin', origin).set('X-CSRF-Token', token).send(body)
}

async function register(client: SuperAgentTest, email: string, fullName: string) {
  const reg = await sendJson(client, 'post', '/api/auth/register', { fullName, email, password, confirmPassword: password })
  assert.equal(reg.status, 201)
  const login = await sendJson(client, 'post', '/api/auth/login', { email, password })
  assert.equal(login.status, 200)
  return login.body.user as { id: string; email: string }
}

before(async () => {
  await connectToMongo(testConfig)
  await Promise.all([User, UserSettings, UserGoalSnapshot, Meal, Nutrition, RecommendationFeedback].map((m) => m.syncIndexes()))
})

after(async () => {
  if (User.db.readyState === 1) {
    await dropIsolatedMongoDatabase(User.db, testConfig.mongoDatabase)
  }
  await disconnectFromMongo()
})

test('calculatePersonalizedNutrientGoals adapts all 20 nutrients by sex, pregnancy, goal, and safety status', () => {
  const male = calculatePersonalizedNutrientGoals({
    age: 28, sexForEquation: 'MALE', heightCm: 175, weightKg: 72,
    activityLevel: 'MODERATELY_ACTIVE', goalType: 'MAINTAIN',
    pregnancyStatus: 'NO', relevantConditionStatus: 'NO',
  })
  assert.equal(male.goals.length, 20)
  assert.equal(male.referenceVersion, REFERENCE_VERSION)
  assert.equal(male.goals.find((g) => g.key === 'iron_mg')?.dailyTarget, 19)
  assert.equal(male.goals.find((g) => g.key === 'zinc_mg')?.dailyTarget, 17)

  const female = calculatePersonalizedNutrientGoals({
    age: 28, sexForEquation: 'FEMALE', heightCm: 162, weightKg: 58,
    activityLevel: 'MODERATELY_ACTIVE', goalType: 'LOSE',
    pregnancyStatus: 'NO', relevantConditionStatus: 'NO',
  })
  assert.equal(female.goals.find((g) => g.key === 'iron_mg')?.dailyTarget, 29)
  assert.equal(female.goals.find((g) => g.key === 'magnesium_mg')?.dailyTarget, 370)
  assert.ok((female.goals.find((g) => g.key === 'calories')?.dailyTarget ?? 0) < (male.goals.find((g) => g.key === 'calories')?.dailyTarget ?? 0))

  const pregnant = calculatePersonalizedNutrientGoals({
    age: 28, sexForEquation: 'FEMALE', heightCm: 162, weightKg: 60,
    activityLevel: 'LIGHTLY_ACTIVE', goalType: 'MAINTAIN',
    pregnancyStatus: 'YES', relevantConditionStatus: 'NO',
  })
  assert.equal(pregnant.goals.find((g) => g.key === 'vitaminB9_ug')?.dailyTarget, 570)
  assert.ok(pregnant.medicalDisclaimer)

  const medical = calculatePersonalizedNutrientGoals({
    age: 40, sexForEquation: 'MALE', heightCm: 170, weightKg: 75,
    activityLevel: 'SEDENTARY', goalType: 'MAINTAIN',
    pregnancyStatus: 'NO', relevantConditionStatus: 'YES',
  })
  assert.ok(medical.medicalDisclaimer)
  assert.equal(medical.goals.find((g) => g.key === 'calories')?.availability, 'SAFETY_REVIEW')

  const missing = calculatePersonalizedNutrientGoals({})
  assert.equal(missing.goals.find((g) => g.key === 'iron_mg')?.dailyTarget, null)
  assert.equal(missing.goals.find((g) => g.key === 'iron_mg')?.availability, 'UNAVAILABLE')
})

test('buildGapBasedRecommendations filters allergens, dietary styles, and respects upper limits', () => {
  const baseReport: PersonalizedNutritionReport = {
    dateKey: '2026-12-10',
    timezone: 'UTC',
    rangeDays: 1,
    isHistoricalSnapshot: false,
    referenceStandard: 'ICMR-NIN',
    referenceVersion: REFERENCE_VERSION,
    calculationMethod: 'test',
    medicalDisclaimer: null,
    mealCount: 1,
    itemCount: 1,
    sourceCounts: { verified: 1, estimated: 0, unknown: 0 },
    nutrients: [
      {
        key: 'proteinG', name: 'Protein', unit: 'g', category: 'MACRO',
        dailyTarget: 80, upperLimit: null, referenceType: 'RDA', source: 'ICMR',
        availability: 'AVAILABLE', note: null, consumed: 20, remaining: 60, exceededBy: 0, percentage: 25, recordedMeals: 1, status: 'LOW',
      },
      {
        key: 'sodiumMg', name: 'Sodium', unit: 'mg', category: 'MICRO',
        dailyTarget: 2000, upperLimit: 2000, referenceType: 'AI', source: 'ICMR',
        availability: 'AVAILABLE', note: null, consumed: 2200, remaining: 0, exceededBy: 200, percentage: 110, recordedMeals: 1, status: 'ABOVE_UPPER_LIMIT',
      },
    ],
    overallSummary: { targetsAvailableCount: 2, recordedCount: 2, onTrackCount: 0, belowTargetCount: 1, nearOrAboveUpperLimitCount: 1 },
    macroSummary: [],
    microSummary: [],
    nutrientsNeedingAttention: [],
    dailySeries: [],
  }

  const veganNoSoy = buildGapBasedRecommendations(
    baseReport,
    { foodStyle: 'VEGAN', allergies: ['soy', 'legumes'], dietaryPreferences: [], foodsToAvoid: [] },
    'user1',
  )
  // Must not recommend eggs, fish, paneer, curd (non-vegan), tofu (soy), or moong dal/chickpeas (legumes),
  // and must never recommend increasing sodium (which is ABOVE_UPPER_LIMIT).
  assert.equal(veganNoSoy.rankedGaps.some((g) => g.key === 'sodiumMg'), false)
  for (const rec of veganNoSoy.recommendations) {
    assert.equal(rec.restriction.vegan, true)
    assert.equal(rec.restriction.allergens.includes('soy'), false)
    assert.equal(rec.restriction.allergens.includes('legumes'), false)
  }
})

test('personalized-nutrition endpoint tracks meals, preserves historical snapshots, and isolates users', async () => {
  const clientA = agent()
  const clientB = agent()
  const userA = await register(clientA, 'pnutr.a@example.test', 'Personalized A')
  await register(clientB, 'pnutr.b@example.test', 'Personalized B')

  const assessmentRes = await sendJson(clientA, 'put', '/api/settings/health-assessment', {
    dateOfBirth: '1996-05-10',
    gender: 'FEMALE',
    sexForEquation: 'FEMALE',
    heightCm: 164,
    weightKg: 60,
    activityLevel: 'MODERATELY_ACTIVE',
    workoutDuration: '30_TO_60_MIN',
    workoutDaysPerWeek: 4,
    bodyGoal: 'MAINTAIN',
    pregnancyStatus: 'NO',
    relevantConditionStatus: 'NO',
    foodStyle: 'VEGETARIAN',
    allergies: ['tree nuts'],
    dietaryPreferences: [],
    foodsToAvoid: [],
    foodPreferencesReviewed: true,
  })
  assert.equal(assessmentRes.status, 200)

  const today = new Date().toISOString().slice(0, 10)
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)

  // Save a historical snapshot for yesterday with an explicit historical target
  await UserGoalSnapshot.create({
    userId: userA.id,
    dateKey: yesterday,
    timezone: 'UTC',
    referenceStandard: 'ICMR-NIN 2020 / 2024 Dietary Guidelines for Indians',
    referenceVersion: REFERENCE_VERSION,
    calculationMethod: 'historical-test',
    goals: calculatePersonalizedNutrientGoals({
      age: 30, sexForEquation: 'FEMALE', heightCm: 164, weightKg: 60,
      activityLevel: 'SEDENTARY', goalType: 'MAINTAIN',
      pregnancyStatus: 'NO', relevantConditionStatus: 'NO',
    }).goals,
  })

  // Log a meal today
  const mealRes = await sendJson(clientA, 'post', '/api/meals', {
    foodName: 'Moong dal khichdi',
    mealType: 'LUNCH',
    logType: 'REGULAR',
    loggedAt: `${today}T12:30:00.000Z`,
    quantity: 1,
    servingUnit: 'bowl',
    calories: 420,
    proteinG: 16,
    carbsG: 62,
    fatG: 10,
  })
  assert.equal(mealRes.status, 201)

  const reportToday = await clientA.get(`/api/analytics/personalized-nutrition?date=${today}&rangeDays=1`).set('Origin', origin)
  assert.equal(reportToday.status, 200)
  assert.equal(reportToday.body.nutrients.length, 20)
  assert.equal(reportToday.body.mealCount, 1)
  const cal = reportToday.body.nutrients.find((n: { key: string }) => n.key === 'calories')
  assert.equal(cal.consumed, 420)
  assert.ok(cal.dailyTarget > 0)
  assert.equal(cal.remaining, Math.max(0, cal.dailyTarget - 420))

  // Edit meal and confirm totals update cleanly without double counting
  const mealId = mealRes.body.meal.id as string
  const editRes = await sendJson(clientA, 'put', `/api/meals/${mealId}`, {
    foodName: 'Moong dal khichdi',
    mealType: 'LUNCH',
    logType: 'REGULAR',
    loggedAt: `${today}T12:30:00.000Z`,
    quantity: 1,
    servingUnit: 'bowl',
    calories: 500,
    proteinG: 20,
    carbsG: 70,
    fatG: 12,
  })
  assert.equal(editRes.status, 200)
  const reportEdited = await clientA.get(`/api/analytics/personalized-nutrition?date=${today}&rangeDays=1`).set('Origin', origin)
  assert.equal(reportEdited.body.nutrients.find((n: { key: string }) => n.key === 'calories').consumed, 500)

  // Delete meal and confirm contribution is removed
  const delRes = await sendJson(clientA, 'delete', `/api/meals/${mealId}`)
  assert.equal(delRes.status, 200)
  const reportDeleted = await clientA.get(`/api/analytics/personalized-nutrition?date=${today}&rangeDays=1`).set('Origin', origin)
  assert.equal(reportDeleted.body.mealCount, 0)
  assert.equal(reportDeleted.body.nutrients.find((n: { key: string }) => n.key === 'calories').consumed, null)

  // Historical snapshot for yesterday preserves its own sedentary calorie target
  const reportYesterday = await clientA.get(`/api/analytics/personalized-nutrition?date=${yesterday}&rangeDays=1`).set('Origin', origin)
  assert.equal(reportYesterday.status, 200)
  assert.equal(reportYesterday.body.isHistoricalSnapshot, true)
  const yestCal = reportYesterday.body.nutrients.find((n: { key: string }) => n.key === 'calories').dailyTarget
  assert.ok(yestCal < cal.dailyTarget)

  // User B isolation: user B does not see user A's targets or meals
  const reportB = await clientB.get(`/api/analytics/personalized-nutrition?date=${today}&rangeDays=1`).set('Origin', origin)
  assert.equal(reportB.status, 200)
  assert.equal(reportB.body.mealCount, 0)
  assert.equal(reportB.body.nutrients.find((n: { key: string }) => n.key === 'iron_mg').dailyTarget, null)

  // Log a light meal so today's intake has a recorded nutrient gap, then verify gap-based Indian food suggestions.
  const recMeal = await sendJson(clientA, 'post', '/api/meals', {
    foodName: 'Steamed idli',
    mealType: 'BREAKFAST',
    logType: 'REGULAR',
    loggedAt: `${today}T08:00:00.000Z`,
    quantity: 1,
    servingUnit: 'plate',
    calories: 180,
    proteinG: 6,
    carbsG: 34,
    fatG: 1.5,
  })
  assert.equal(recMeal.status, 201)
  const recsRes = await clientA.get('/api/recommendations').set('Origin', origin)
  assert.equal(recsRes.status, 200)
  assert.ok(recsRes.body.plan.personalized.some((r: { nutrientGap?: unknown }) => Boolean(r.nutrientGap)))
})
