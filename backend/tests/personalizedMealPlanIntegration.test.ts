import assert from 'node:assert/strict'
import request from 'supertest'
import { after, before, test } from 'node:test'
import { createApp } from '../app/app.js'
import { connectToMongo, disconnectFromMongo } from '../app/database/mongo.js'
import { User, UserSettings } from '../app/models/index.js'
import { buildSevenDayDateKeys, resolveWeeklyStartDateForTimezone } from '../app/services/personalizedMealPlanService.js'
import { dropIsolatedMongoDatabase, isolatedTestConfig } from './helpers.js'

const config = isolatedTestConfig('personalized_meal_plan')
const app = createApp(config)
const origin = config.frontendOrigin
const password = 'Wellora-MealPlan-Test-Password-2026!'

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

test('personalized meal planning enforces assessment completion, dietary style, allergies, calorie distribution, and weekly generation', async () => {
  const veganClient = request.agent(app)
  const omnivoreClient = request.agent(app)

  await sendJson(veganClient, 'post', '/api/auth/register', {
    fullName: 'Vegan Planner', email: 'vegan.plan@example.test', password, confirmPassword: password,
  })
  await sendJson(veganClient, 'post', '/api/auth/login', { email: 'vegan.plan@example.test', password })

  const incomplete = await veganClient.get('/api/recommendations/meal-plan').set('Origin', origin)
  assert.equal(incomplete.status, 200)
  assert.equal(incomplete.body.assessmentComplete, false)
  assert.equal(incomplete.body.slots.length, 0)

  await sendJson(veganClient, 'put', '/api/settings/health-assessment', {
    dateOfBirth: '1995-03-15',
    gender: 'FEMALE',
    sexForEquation: 'FEMALE',
    heightCm: 165,
    weightKg: 65,
    activityLevel: 'MODERATELY_ACTIVE',
    workoutDuration: '30_TO_60_MIN',
    workoutDaysPerWeek: 3,
    bodyGoal: 'LEAN',
    goalType: 'LOSE',
    targetWeightKg: 60,
    foodStyle: 'VEGAN',
    allergies: ['soy', 'peanuts'],
    dietaryPreferences: ['high-fiber'],
    foodsToAvoid: ['almonds'],
    foodPreferencesReviewed: true,
    pregnancyStatus: 'NO',
    relevantConditionStatus: 'NO',
  })

  const veganPlan = await veganClient.get('/api/recommendations/meal-plan').set('Origin', origin)
  assert.equal(veganPlan.status, 200)
  assert.equal(veganPlan.body.assessmentComplete, true)
  assert.equal(veganPlan.body.slots.length, 5)
  assert.ok(veganPlan.body.profileSummary.dailyCalorieTargetKcal > 0)
  assert.ok(veganPlan.body.dailyTotals.caloriesKcal > 0)

  const allVeganMeals = veganPlan.body.slots.flatMap((slot: { primary: unknown; alternatives: unknown[] }) => [
    ...(slot.primary ? [slot.primary] : []),
    ...slot.alternatives,
  ]) as Array<{ dietTag: string; name: string; ingredients: Array<{ name: string }> }>

  for (const meal of allVeganMeals) {
    assert.equal(meal.dietTag, 'VEGAN')
    const combined = `${meal.name} ${meal.ingredients.map((i) => i.name).join(' ')}`.toLowerCase()
    assert.equal(combined.includes('tofu'), false)
    assert.equal(combined.includes('peanut'), false)
    assert.equal(combined.includes('almond'), false)
  }

  const weekly = await sendJson(veganClient, 'post', '/api/recommendations/meal-plan/weekly', {
    startDate: '2026-12-07',
    offset: 0,
  })
  assert.equal(weekly.status, 200)
  assert.equal(weekly.body.days.length, 7)
  // Past startDate must be clamped so generated plans never include past dates
  assert.equal(weekly.body.days[0].date >= weekly.body.todayDate, true)

  const weeklyDefault = await sendJson(veganClient, 'post', '/api/recommendations/meal-plan/weekly', {
    offset: 1,
  })
  assert.equal(weeklyDefault.status, 200)
  assert.equal(weeklyDefault.body.days.length, 7)
  assert.equal(weeklyDefault.body.days[0].date, weeklyDefault.body.todayDate)

  // Second user remains isolated and sees their own assessment status
  await sendJson(omnivoreClient, 'post', '/api/auth/register', {
    fullName: 'New User', email: 'new.plan@example.test', password, confirmPassword: password,
  })
  await sendJson(omnivoreClient, 'post', '/api/auth/login', { email: 'new.plan@example.test', password })
  const newUserPlan = await omnivoreClient.get('/api/recommendations/meal-plan').set('Origin', origin)
  assert.equal(newUserPlan.status, 200)
  assert.equal(newUserPlan.body.assessmentComplete, false)
})

test('weekly 7-day date generation starts from local date for fixed dates, year rollover, and midnight timezone transitions', () => {
  // A. Thursday, 10 December 2026 -> 10-16 December 2026
  const caseA = resolveWeeklyStartDateForTimezone(new Date('2026-12-10T10:00:00.000Z'), 'Asia/Kolkata', '2026-12-07')
  assert.equal(caseA.startDate, '2026-12-10')
  assert.deepEqual(buildSevenDayDateKeys(caseA.startDate), [
    '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16',
  ])

  // B. Monday, 7 December 2026 -> 7-13 December 2026
  const caseB = resolveWeeklyStartDateForTimezone(new Date('2026-12-07T08:00:00.000Z'), 'UTC')
  assert.equal(caseB.startDate, '2026-12-07')
  assert.deepEqual(buildSevenDayDateKeys(caseB.startDate), [
    '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13',
  ])

  // C. Sunday, 13 December 2026 -> 13-19 December 2026
  const caseC = resolveWeeklyStartDateForTimezone(new Date('2026-12-13T08:00:00.000Z'), 'UTC')
  assert.equal(caseC.startDate, '2026-12-13')
  assert.deepEqual(buildSevenDayDateKeys(caseC.startDate), [
    '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19',
  ])

  // D. Thursday, 31 December 2026 -> 31 December 2026 - 6 January 2027
  const caseD = resolveWeeklyStartDateForTimezone(new Date('2026-12-31T08:00:00.000Z'), 'UTC')
  assert.equal(caseD.startDate, '2026-12-31')
  assert.deepEqual(buildSevenDayDateKeys(caseD.startDate), [
    '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06',
  ])

  // Midnight timezone transition: 20:00 UTC on Dec 10 is 01:30 IST on Dec 11
  const midnightIst = resolveWeeklyStartDateForTimezone(new Date('2026-12-10T20:00:00.000Z'), 'Asia/Kolkata')
  assert.equal(midnightIst.startDate, '2026-12-11')
  const midnightUtc = resolveWeeklyStartDateForTimezone(new Date('2026-12-10T20:00:00.000Z'), 'UTC')
  assert.equal(midnightUtc.startDate, '2026-12-10')
})
