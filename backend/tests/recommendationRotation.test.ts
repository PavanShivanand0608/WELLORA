import assert from 'node:assert/strict'
import request from 'supertest'
import { after, before, test } from 'node:test'
import { createApp } from '../app/app.js'
import { connectToMongo, disconnectFromMongo } from '../app/database/mongo.js'
import { Meal, Nutrition, RecommendationFeedback, User, UserSettings } from '../app/models/index.js'
import { buildGapBasedRecommendations, INDIAN_FOOD_REFERENCE } from '../app/services/indianFoodReference.js'
import { clearRecommendationRotationStoreForTests } from '../app/services/recommendationRotationStore.js'
import type { PersonalizedNutritionReport } from '../app/services/personalizedNutritionTrackingService.js'
import { dropIsolatedMongoDatabase, isolatedTestConfig } from './helpers.js'

const baseConfig = {
  ...isolatedTestConfig('rec_rotation'),
  openRouterApiKey: 'sk-or-v1-test-rotation-secret-123456',
  openRouterModel: 'nvidia/nemotron-3.5-super-vl:free',
  openRouterBaseUrl: 'https://openrouter.ai/api/v1',
}
const app = createApp(baseConfig)
const origin = baseConfig.frontendOrigin
const password = 'Wellora-Rotation-Test-Password-2026!'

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
  clearRecommendationRotationStoreForTests()
  await connectToMongo(baseConfig)
  await Promise.all([User.syncIndexes(), UserSettings.syncIndexes(), Meal.syncIndexes(), Nutrition.syncIndexes(), RecommendationFeedback.syncIndexes()])
})

after(async () => {
  clearRecommendationRotationStoreForTests()
  if (User.db.readyState === 1) {
    await dropIsolatedMongoDatabase(User.db, baseConfig.mongoDatabase)
  }
  await disconnectFromMongo()
})

test('buildGapBasedRecommendations rotates eligible foods across refreshes and handles exhausted pools', () => {
  const report: PersonalizedNutritionReport = {
    dateKey: '2026-12-10',
    rangeDays: 1,
    timezone: 'UTC',
    mealCount: 1,
    assessmentComplete: true,
    missingAssessmentFields: [],
    referenceSummary: 'ICMR-NIN 2020',
    dataSources: { meals: 'MONGODB', goals: 'MONGODB' },
    nutrients: [
      {
        key: 'proteinG',
        name: 'Protein',
        unit: 'g',
        category: 'MACRO',
        consumed: 10,
        dailyTarget: 60,
        remaining: 50,
        percentage: 17,
        upperLimit: null,
        referenceType: 'RDA',
        availability: 'AVAILABLE',
        status: 'LOW',
        source: 'ICMR-NIN 2020',
        note: null,
        recordedMeals: 1,
      },
      {
        key: 'fiberG',
        name: 'Dietary fibre',
        unit: 'g',
        category: 'MACRO',
        consumed: 4,
        dailyTarget: 30,
        remaining: 26,
        percentage: 13,
        upperLimit: null,
        referenceType: 'AI',
        availability: 'AVAILABLE',
        status: 'LOW',
        source: 'ICMR-NIN 2020',
        note: null,
        recordedMeals: 1,
      },
    ],
  }

  const prefs = { foodStyle: 'VEGAN', allergies: ['peanuts'], foodsToAvoid: [] }
  const first = buildGapBasedRecommendations(report, prefs, 'u-rot-1', { refreshSequence: 1 })
  assert.ok(first.recommendations.length >= 2)
  for (const rec of first.recommendations) {
    assert.equal(rec.restriction.vegan, true)
    assert.ok(rec.nutrientContribution.length > 0)
  }

  const second = buildGapBasedRecommendations(report, prefs, 'u-rot-1', {
    refresh: true,
    refreshSequence: 2,
    previousFoodIds: first.selectedFoodIds,
    previousRecommendationIds: first.recommendations.map((r) => r.id),
    recentFoodIds: first.selectedFoodIds,
  })
  assert.ok(second.recommendations.length >= 2)
  assert.notDeepEqual(second.selectedFoodIds, first.selectedFoodIds)

  // Exhausted pool: passing all eligible food IDs as previous still returns valid recommendations
  const allIds = INDIAN_FOOD_REFERENCE.map((f) => f.id)
  const exhausted = buildGapBasedRecommendations(report, prefs, 'u-rot-1', {
    refresh: true,
    refreshSequence: 8,
    previousFoodIds: allIds,
    recentFoodIds: allIds,
  })
  assert.ok(exhausted.recommendations.length >= 2)
})

test('POST /api/recommendations/refresh rotates suggestions on AI failure, isolates users, and preserves meals', async () => {
  const userA = request.agent(app)
  const userB = request.agent(app)

  await sendJson(userA, 'post', '/api/auth/register', {
    fullName: 'Rotation User A', email: 'rot.a@example.test', password, confirmPassword: password,
  })
  await sendJson(userA, 'post', '/api/auth/login', { email: 'rot.a@example.test', password })
  await sendJson(userA, 'put', '/api/settings/health-assessment', {
    dateOfBirth: '1995-04-12',
    gender: 'FEMALE',
    sexForEquation: 'FEMALE',
    heightCm: 162,
    weightKg: 60,
    activityLevel: 'MODERATELY_ACTIVE',
    workoutDuration: '30_TO_60_MIN',
    workoutDaysPerWeek: 3,
    bodyGoal: 'MAINTAIN',
    goalType: 'MAINTAIN',
    targetWeightKg: 60,
    foodStyle: 'VEGETARIAN',
    allergies: ['peanuts'],
    dietaryPreferences: [],
    foodsToAvoid: [],
    foodPreferencesReviewed: true,
    pregnancyStatus: 'NO',
    relevantConditionStatus: 'NO',
  })
  const mealResA = await sendJson(userA, 'post', '/api/meals', {
    mealType: 'BREAKFAST',
    logType: 'REGULAR',
    foodName: 'Vegetable idli',
    quantity: 1,
    servingUnit: 'serving',
    loggedAt: new Date().toISOString(),
  })
  assert.equal(mealResA.status, 201)

  await sendJson(userB, 'post', '/api/auth/register', {
    fullName: 'Rotation User B', email: 'rot.b@example.test', password, confirmPassword: password,
  })
  await sendJson(userB, 'post', '/api/auth/login', { email: 'rot.b@example.test', password })
  await sendJson(userB, 'put', '/api/settings/health-assessment', {
    dateOfBirth: '1992-07-20',
    gender: 'MALE',
    sexForEquation: 'MALE',
    heightCm: 175,
    weightKg: 74,
    activityLevel: 'MODERATELY_ACTIVE',
    workoutDuration: '30_TO_60_MIN',
    workoutDaysPerWeek: 4,
    bodyGoal: 'MAINTAIN',
    goalType: 'MAINTAIN',
    targetWeightKg: 74,
    foodStyle: 'NON_VEGETARIAN',
    allergies: [],
    dietaryPreferences: [],
    foodsToAvoid: [],
    foodPreferencesReviewed: true,
    pregnancyStatus: 'NO',
    relevantConditionStatus: 'NO',
  })

  const originalFetch = globalThis.fetch
  try {
    // Force AI fallback to test deterministic rotation across 3 consecutive refreshes
    globalThis.fetch = (async () => new Response('rate limited', { status: 429 })) as typeof fetch

    const initial = await userA.get('/api/recommendations').set('Origin', origin)
    assert.equal(initial.status, 200)
    assert.equal(initial.body.plan.generation.mode, 'FALLBACK')
    assert.equal(initial.body.plan.generation.refreshSequence, 1)

    const initialIds = (initial.body.plan.personalized as Array<{ id: string }>).map((r) => r.id)
    const initialFoods = (initial.body.plan.personalized as Array<{ suggestedFood?: string }>)
      .map((r) => r.suggestedFood)
      .filter((x): x is string => Boolean(x))

    const r1 = await sendJson(userA, 'post', '/api/recommendations/refresh', {
      refreshRequestId: 'req-rot-1',
      previousIds: initialIds,
    })
    assert.equal(r1.status, 200)
    assert.equal(r1.body.plan.generation.refreshRequestId, 'req-rot-1')
    assert.equal(r1.body.plan.generation.refreshSequence, 2)
    const r1Ids = (r1.body.plan.personalized as Array<{ id: string }>).map((r) => r.id)
    const r1Foods = (r1.body.plan.personalized as Array<{ suggestedFood?: string }>)
      .map((r) => r.suggestedFood)
      .filter((x): x is string => Boolean(x))
    assert.notDeepEqual(r1Foods, initialFoods)

    const r2 = await sendJson(userA, 'post', '/api/recommendations/refresh', {
      refreshRequestId: 'req-rot-2',
      previousIds: r1Ids,
    })
    assert.equal(r2.status, 200)
    assert.equal(r2.body.plan.generation.refreshRequestId, 'req-rot-2')
    assert.equal(r2.body.plan.generation.refreshSequence, 3)
    const r2Foods = (r2.body.plan.personalized as Array<{ suggestedFood?: string }>)
      .map((r) => r.suggestedFood)
      .filter((x): x is string => Boolean(x))
    assert.notDeepEqual(r2Foods, r1Foods)

    // Dietary restriction check: vegetarian User A must never receive meat/fish
    for (const item of r2.body.plan.personalized as Array<{ restriction?: { vegetarian?: boolean } }>) {
      if (item.restriction) {
        assert.equal(item.restriction.vegetarian, true)
      }
    }

    // Separate user has independent refreshSequence
    const userBPlan = await userB.get('/api/recommendations').set('Origin', origin)
    assert.equal(userBPlan.status, 200)
    assert.equal(userBPlan.body.plan.generation.refreshSequence, 1)

    // Saved meals remain untouched after refreshes
    const mealsAfter = await userA.get('/api/meals').set('Origin', origin)
    assert.equal(mealsAfter.status, 200)
    assert.equal(mealsAfter.body.meals.length, 1)
    assert.equal(mealsAfter.body.meals[0].foodName, 'Vegetable idli')
  } finally {
    globalThis.fetch = originalFetch
  }
})
