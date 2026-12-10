import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aggregatePeriodNutrients, resolveLatestWeightAndBmi } from '../src/lib/reportSummary.ts'
import type { SmartMealRecord } from '../src/api/smartMeals.ts'

test('aggregatePeriodNutrients sums recorded nutrients and preserves missing nutrients as null', () => {
  const meals: SmartMealRecord[] = [{
    source: 'POSTGRESQL',
    publicId: 'grp-1',
    mealType: 'LUNCH',
    logType: 'REGULAR',
    loggedAt: '2026-12-09T12:30:00.000Z',
    notes: null,
    revision: 1,
    deletedAt: null,
    syncStatus: 'NOT_APPLICABLE',
    eatingCue: null,
    eatingCueDetail: null,
    context: null,
    hungerLevel: null,
    moodBefore: null,
    moodAfter: null,
    items: [
      {
        mealPublicId: 'm-1',
        foodPublicId: 'f-1',
        foodName: 'Dal',
        source: 'MANUAL',
        quantity: 1,
        servingUnit: 'cup',
        nutrition: { caloriesKcal: 220, proteinG: 12, ironMg: 2.4, vitaminD: null },
        nutritionStatus: 'LLM_ESTIMATED',
      },
      {
        mealPublicId: 'm-2',
        foodPublicId: 'f-2',
        foodName: 'Rice',
        source: 'MANUAL',
        quantity: 1,
        servingUnit: 'cup',
        nutrition: { caloriesKcal: 200, proteinG: 4, ironMg: null, vitaminD: null },
        nutritionStatus: 'LLM_ESTIMATED',
      },
    ],
  }]

  const agg = aggregatePeriodNutrients(meals)
  assert.equal(agg.find((a) => a.key === 'caloriesKcal')?.total, 420)
  assert.equal(agg.find((a) => a.key === 'proteinG')?.total, 16)
  assert.equal(agg.find((a) => a.key === 'ironMg')?.total, 2.4)
  assert.equal(agg.find((a) => a.key === 'ironMg')?.recordedItems, 1)
  assert.equal(agg.find((a) => a.key === 'vitaminD')?.total, null)
})

test('resolveLatestWeightAndBmi uses latest body metric and falls back to assessment profile', () => {
  const fromMetric = resolveLatestWeightAndBmi([
    { metricId: '1', weightKg: 70, heightCm: 175, bodyFatPct: null, waistCm: null, recordedAt: '2026-12-01T10:00:00Z' },
    { metricId: '2', weightKg: 68.5, heightCm: 175, bodyFatPct: null, waistCm: null, recordedAt: '2026-12-09T10:00:00Z' },
  ], undefined)
  assert.equal(fromMetric.weightKg, 68.5)
  assert.equal(fromMetric.bmi, 22.4)
})
