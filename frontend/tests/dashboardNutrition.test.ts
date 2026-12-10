import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeRemainingStatus, mergeDailyNutritionSeries, resolveEffectiveTargets } from '../src/lib/dashboardNutrition.ts'
import type { HealthEstimate } from '../src/types/healthAssessment.ts'

const baseEstimate: HealthEstimate = {
  bmi: 24.5,
  bmiInterpretation: 'HEALTHY_RANGE',
  bmiInterpretationNote: 'Screening measure',
  restingEnergyKcal: 1620,
  tdeeKcal: 2510,
  maintenanceCaloriesKcal: 2510,
  dailyCalorieTargetKcal: 2010,
  macroTargets: { proteinG: 101, carbsG: 251, fatG: 67 },
  status: 'AVAILABLE',
  explanation: 'Moderate deficit',
  assumptions: [],
}

test('resolveEffectiveTargets uses assessment calorie and macro targets when configured goals are empty', () => {
  const targets = resolveEffectiveTargets({}, baseEstimate)
  assert.equal(targets.source, 'ASSESSMENT')
  assert.equal(targets.calories, 2010)
  assert.equal(targets.proteinG, 101)
  assert.equal(targets.carbsG, 251)
  assert.equal(targets.fatG, 67)
})

test('resolveEffectiveTargets preserves manually configured goals over assessment targets', () => {
  const targets = resolveEffectiveTargets({ calories: 2200, proteinG: 140 }, baseEstimate)
  assert.equal(targets.source, 'CONFIGURED')
  assert.equal(targets.calories, 2200)
  assert.equal(targets.proteinG, 140)
  assert.equal(targets.carbsG, 251)
  assert.equal(targets.fatG, 67)
})

test('resolveEffectiveTargets returns UNAVAILABLE when neither configured goals nor valid estimate exist', () => {
  const targets = resolveEffectiveTargets({}, { ...baseEstimate, dailyCalorieTargetKcal: null, macroTargets: null, status: 'INCOMPLETE' })
  assert.equal(targets.source, 'UNAVAILABLE')
  assert.equal(targets.calories, null)
  assert.equal(targets.proteinG, null)
})

test('computeRemainingStatus handles under-target and exceeded-target states without unexplained negatives', () => {
  const under = computeRemainingStatus(577, 2100)
  assert.equal(under.remaining, 1523)
  assert.equal(under.exceededBy, 0)
  assert.equal(under.percentage, 27)
  assert.equal(under.isOver, false)

  const over = computeRemainingStatus(2350, 2100)
  assert.equal(over.remaining, 0)
  assert.equal(over.exceededBy, 250)
  assert.equal(over.percentage, 112)
  assert.equal(over.isOver, true)
})

test('mergeDailyNutritionSeries prefers smart meals per day, falls back to legacy days, and handles empty days', () => {
  const merged = mergeDailyNutritionSeries(
    ['2026-12-08', '2026-12-09', '2026-12-10'],
    [{
      date: '2026-12-09',
      mealCount: 2,
      itemCount: 3,
      caloriesKcal: { total: 1450, recordedCount: 3, itemCount: 3, complete: true },
      proteinG: { total: 65, recordedCount: 3, itemCount: 3, complete: true },
      carbohydratesG: { total: 180, recordedCount: 3, itemCount: 3, complete: true },
      fatG: { total: 48, recordedCount: 3, itemCount: 3, complete: true },
    }],
    [
      { date: '2026-12-08', mealCount: 1, caloriesTotal: 600, proteinGTotal: 25, carbsGTotal: 70, fatGTotal: 20 },
      { date: '2026-12-09', mealCount: 1, caloriesTotal: 999, proteinGTotal: 99, carbsGTotal: 99, fatGTotal: 99 },
      { date: '2026-12-10', mealCount: 0, caloriesTotal: null, proteinGTotal: null, carbsGTotal: null, fatGTotal: null },
    ],
  )
  assert.equal(merged[0]!.caloriesTotal, 600)
  assert.equal(merged[1]!.caloriesTotal, 1450)
  assert.equal(merged[2]!.mealCount, 0)
  assert.equal(merged[2]!.caloriesTotal, null)
})
