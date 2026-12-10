import assert from 'node:assert/strict'
import request from 'supertest'
import { after, before, test } from 'node:test'
import { createApp } from '../app/app.js'
import { connectToMongo, disconnectFromMongo } from '../app/database/mongo.js'
import { Meal, Nutrition, RecommendationFeedback, User, UserSettings } from '../app/models/index.js'
import { dropIsolatedMongoDatabase, isolatedTestConfig } from './helpers.js'

const fakeApiKey = 'sk-or-v1-test-secret-never-expose-key-1234567890'
const baseConfig = {
  ...isolatedTestConfig('ai_recommendations'),
  openRouterApiKey: fakeApiKey,
  openRouterModel: 'nvidia/nemotron-3.5-super-vl:free',
  openRouterBaseUrl: 'https://openrouter.ai/api/v1',
}
const app = createApp(baseConfig)
const origin = baseConfig.frontendOrigin
const password = 'Wellora-AI-Rec-Test-Password-2026!'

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
  await connectToMongo(baseConfig)
  await Promise.all([User.syncIndexes(), UserSettings.syncIndexes(), Meal.syncIndexes(), Nutrition.syncIndexes(), RecommendationFeedback.syncIndexes()])
})

after(async () => {
  if (User.db.readyState === 1) {
    await dropIsolatedMongoDatabase(User.db, baseConfig.mongoDatabase)
  }
  await disconnectFromMongo()
})

test('OpenRouter AI recommendations personalize from meals, filter allergens, persist save/dismiss, and fall back safely', async () => {
  const client = request.agent(app)
  await sendJson(client, 'post', '/api/auth/register', {
    fullName: 'AI Rec User', email: 'ai.rec@example.test', password, confirmPassword: password,
  })
  await sendJson(client, 'post', '/api/auth/login', { email: 'ai.rec@example.test', password })

  await sendJson(client, 'put', '/api/settings/health-assessment', {
    dateOfBirth: '1994-05-10',
    gender: 'FEMALE',
    sexForEquation: 'FEMALE',
    heightCm: 164,
    weightKg: 62,
    activityLevel: 'MODERATELY_ACTIVE',
    workoutDuration: '30_TO_60_MIN',
    workoutDaysPerWeek: 3,
    bodyGoal: 'LEAN',
    goalType: 'LOSE',
    targetWeightKg: 58,
    foodStyle: 'VEGAN',
    allergies: ['peanuts'],
    dietaryPreferences: [],
    foodsToAvoid: [],
    foodPreferencesReviewed: true,
    pregnancyStatus: 'NO',
    relevantConditionStatus: 'NO',
  })

  for (const food of ['Masala dosa', 'Vegetable upma', 'Idli sambar']) {
    const mealRes = await sendJson(client, 'post', '/api/meals', {
      mealType: 'BREAKFAST',
      logType: 'UNPLANNED',
      eatingCue: 'CRAVING',
      foodName: food,
      quantity: 1,
      servingUnit: 'serving',
      loggedAt: new Date().toISOString(),
    })
    assert.equal(mealRes.status, 201)
  }

  const originalFetch = globalThis.fetch
  let capturedBody = ''
  try {
    globalThis.fetch = (async (_url, init) => {
      capturedBody = String(init?.body ?? '')
      return new Response(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              suggestions: [
                {
                  title: 'Roasted chana & sambar protein boost',
                  foodIdea: 'Add a cup of lentil sambar or roasted chickpeas alongside your dosa.',
                  description: 'Pairs legumes with your breakfast to lift protein and fiber.',
                  whySuggested: 'Your recent Masala dosa breakfast was moderate in protein (8g).',
                  observedPattern: 'Breakfast logged with 8g protein.',
                  prepIdea: 'Keep roasted chickpeas portioned for a quick side.',
                  category: 'Protein',
                  mealType: 'BREAKFAST',
                  ingredients: ['toor dal', 'chickpeas', 'spices'],
                  estimatedCaloriesKcal: 180,
                  estimatedProteinG: 10,
                  estimatedCarbsG: 28,
                  estimatedFatG: 3,
                },
                {
                  title: 'Peanut chutney pairing',
                  foodIdea: 'Peanut chutney with dosa.',
                  description: 'Should be filtered out by allergen guard.',
                  whySuggested: 'Test allergen filtering.',
                  observedPattern: 'Test.',
                  prepIdea: 'Test.',
                  category: 'Snack ideas',
                  mealType: 'SNACK',
                  ingredients: ['peanuts', 'chili'],
                  estimatedCaloriesKcal: 150,
                  estimatedProteinG: 5,
                  estimatedCarbsG: 6,
                  estimatedFatG: 12,
                },
              ],
            }),
          },
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }) as typeof fetch

    const res = await client.get('/api/recommendations').set('Origin', origin)
    assert.equal(res.status, 200)
    assert.equal(res.body.plan.generation.mode, 'AI')
    assert.equal(JSON.stringify(res.body).includes(fakeApiKey), false)
    assert.equal(capturedBody.includes('ai.rec@example.test'), false)
    assert.equal(capturedBody.includes('AI Rec User'), false)

    const aiItems = res.body.plan.personalized.filter((item: { aiGenerated?: boolean }) => item.aiGenerated)
    assert.equal(aiItems.length, 1)
    assert.equal(aiItems[0].title, 'Roasted chana & sambar protein boost')

    const saved = await sendJson(client, 'post', `/api/recommendations/${aiItems[0].id}/save`, {})
    assert.equal(saved.status, 200)
    const savedList = await client.get('/api/recommendations/saved').set('Origin', origin)
    assert.equal(savedList.status, 200)
    assert.ok(savedList.body.recommendations.some((r: { id: string }) => r.id === aiItems[0].id))

    const dismissed = await sendJson(client, 'post', `/api/recommendations/${aiItems[0].id}/feedback`, { helpful: false, relevant: false })
    assert.equal(dismissed.status, 200)
    const afterDismiss = await client.get('/api/recommendations').set('Origin', origin)
    assert.equal(afterDismiss.body.plan.personalized.some((r: { id: string }) => r.id === aiItems[0].id), false)

    // Test 429 rate-limit fallback
    globalThis.fetch = (async () => new Response('rate limited', { status: 429 })) as typeof fetch
    const rateLimited = await client.get('/api/recommendations?refresh=true').set('Origin', origin)
    assert.equal(rateLimited.status, 200)
    assert.equal(rateLimited.body.plan.generation.mode, 'FALLBACK')
    assert.ok(rateLimited.body.plan.personalized.length > 0)

    // Test malformed JSON fallback
    globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: 'not-json' } }] }), { status: 200 })) as typeof fetch
    const malformed = await client.get('/api/recommendations?refresh=true').set('Origin', origin)
    assert.equal(malformed.status, 200)
    assert.equal(malformed.body.plan.generation.mode, 'FALLBACK')
  } finally {
    globalThis.fetch = originalFetch
  }
})
