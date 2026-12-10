import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeWeekdayVsWeekend, generatePatternInsights, generatePatternRecommendations } from '../src/lib/patternInsights.ts'

test('computeWeekdayVsWeekend separates weekday and weekend meal averages accurately', () => {
  const summary = computeWeekdayVsWeekend([
    { dateKey: '2026-12-07', label: 'Dec 7', mealCount: 3, regularCount: 3, unplannedCount: 0, cueCount: 1, averageHunger: 3 }, // Mon
    { dateKey: '2026-12-08', label: 'Dec 8', mealCount: 3, regularCount: 2, unplannedCount: 1, cueCount: 1, averageHunger: 3 }, // Tue
    { dateKey: '2026-12-12', label: 'Dec 12', mealCount: 2, regularCount: 1, unplannedCount: 1, cueCount: 1, averageHunger: 4 }, // Sat
    { dateKey: '2026-12-13', label: 'Dec 13', mealCount: 2, regularCount: 2, unplannedCount: 0, cueCount: 1, averageHunger: 4 }, // Sun
  ])
  assert.equal(summary.weekdayMeals, 6)
  assert.equal(summary.weekdayDays, 2)
  assert.equal(summary.weekdayAvg, 3)
  assert.equal(summary.weekendMeals, 4)
  assert.equal(summary.weekendDays, 2)
  assert.equal(summary.weekendAvg, 2)
})

test('generatePatternInsights requires minimum data before claiming trends and includes previous-period comparison', () => {
  const empty = generatePatternInsights({
    mealCount: 0, cueTaggedCount: 0, cueDistribution: [], daypartDistribution: [],
    hungerCount: 0, mostCommonHunger: null, hungerDistribution: [], unplannedCount: 0,
    moodTransitionCount: 0, moodSameCount: 0, moodDifferentCount: 0,
    moodBeforeDistribution: [], moodAfterDistribution: [],
  })
  assert.equal(empty[0]?.title, 'A fresh start')

  const rich = generatePatternInsights({
    mealCount: 6,
    cueTaggedCount: 3,
    cueDistribution: [{ key: 'STRESS', label: 'Stress', count: 3, percentage: 100 }],
    daypartDistribution: [{ key: 'Morning', label: 'Morning', count: 4, percentage: 67 }],
    hungerCount: 3,
    mostCommonHunger: 'Moderately hungry',
    hungerDistribution: [{ key: '3', label: 'Moderately hungry', count: 3, percentage: 100 }],
    unplannedCount: 4,
    previousUnplannedCount: 1,
    unplannedDaypartDistribution: [{ key: 'Evening', label: 'Evening', count: 3, percentage: 75 }],
    commonHours: [{ hour: 8, label: '8 AM', count: 3 }],
    moodTransitionCount: 0, moodSameCount: 0, moodDifferentCount: 0,
    moodBeforeDistribution: [], moodAfterDistribution: [],
    dailyTrend: [
      { dateKey: '2026-12-07', label: 'Dec 7', mealCount: 4, regularCount: 2, unplannedCount: 2, cueCount: 2, averageHunger: 3 },
      { dateKey: '2026-12-12', label: 'Dec 12', mealCount: 2, regularCount: 0, unplannedCount: 2, cueCount: 1, averageHunger: 3 },
    ],
  })
  assert.ok(rich.some((i) => i.title === 'Common meal time' && i.description.includes('8 AM')))
  assert.ok(rich.some((i) => i.title === 'Unplanned meals' && i.description.includes('3 more than the previous period')))
  assert.ok(rich.some((i) => i.title === 'Weekday vs weekend'))

  const recs = generatePatternRecommendations({
    mealCount: 6,
    cueTaggedCount: 3,
    cueDistribution: [{ key: 'STRESS', label: 'Stress', count: 3, percentage: 100 }],
    daypartDistribution: [],
    hungerCount: 1,
    mostCommonHunger: null,
    hungerDistribution: [],
    unplannedCount: 4,
    unplannedDaypartDistribution: [{ key: 'Evening', label: 'Evening', count: 3, percentage: 75 }],
    moodTransitionCount: 0, moodSameCount: 0, moodDifferentCount: 0,
    moodBeforeDistribution: [], moodAfterDistribution: [],
  })
  assert.ok(recs.some((r) => r.title.includes('hunger check-ins')))
  assert.ok(recs.some((r) => r.title.includes('Plan ahead')))
  assert.ok(recs.some((r) => r.title.includes('stress')))
})
