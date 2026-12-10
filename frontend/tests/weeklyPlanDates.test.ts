import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildSevenDayDates,
  hasMealSlotConflict,
  hasPastPreviewDates,
  mergeValidCustomizedDays,
  resolveEffectiveTimeZone,
} from '../src/lib/weeklyPlanDates.ts'

test('buildSevenDayDates handles fixed dates including week-mid, Monday, Sunday, and year-end rollover', () => {
  assert.deepEqual(buildSevenDayDates('2026-12-10'), [
    '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16',
  ])
  assert.deepEqual(buildSevenDayDates('2026-12-07'), [
    '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13',
  ])
  assert.deepEqual(buildSevenDayDates('2026-12-13'), [
    '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19',
  ])
  assert.deepEqual(buildSevenDayDates('2026-12-31'), [
    '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06',
  ])
})

test('resolveEffectiveTimeZone uses configured timezone or falls back to browser timezone', () => {
  assert.equal(resolveEffectiveTimeZone('Asia/Kolkata'), 'Asia/Kolkata')
  const fallback = resolveEffectiveTimeZone(null)
  assert.ok(typeof fallback === 'string' && fallback.length > 0)
})

test('hasPastPreviewDates and mergeValidCustomizedDays preserve valid customized days and exclude past dates', () => {
  const oldPreview = [
    { dayIndex: 0, date: '2026-12-09', meals: ['Old Dec 9'], totals: {} },
    { dayIndex: 1, date: '2026-12-10', meals: ['Custom Dec 10'], totals: {} },
    { dayIndex: 2, date: '2026-12-11', meals: ['Custom Dec 11'], totals: {} },
  ]
  assert.equal(hasPastPreviewDates(oldPreview, '2026-12-10'), true)
  assert.equal(hasPastPreviewDates(oldPreview.slice(1), '2026-12-10'), false)

  const freshDays = [
    { dayIndex: 0, date: '2026-12-10', meals: ['Fresh Dec 10'], totals: {} },
    { dayIndex: 1, date: '2026-12-11', meals: ['Fresh Dec 11'], totals: {} },
    { dayIndex: 2, date: '2026-12-12', meals: ['Fresh Dec 12'], totals: {} },
  ]
  const merged = mergeValidCustomizedDays(freshDays, oldPreview, '2026-12-10')
  assert.deepEqual(merged[0], { dayIndex: 0, date: '2026-12-10', meals: ['Custom Dec 10'], totals: {} })
  assert.deepEqual(merged[1], { dayIndex: 1, date: '2026-12-11', meals: ['Custom Dec 11'], totals: {} })
  assert.deepEqual(merged[2], { dayIndex: 2, date: '2026-12-12', meals: ['Fresh Dec 12'], totals: {} })
})

test('hasMealSlotConflict prevents duplicate entries for the same date and meal slot', () => {
  const existing = [
    { plannedDateKey: '2026-12-10', mealType: 'BREAKFAST' },
    { plannedDateKey: '2026-12-11', mealType: 'LUNCH' },
  ]
  assert.equal(hasMealSlotConflict(existing, '2026-12-10', 'BREAKFAST'), true)
  assert.equal(hasMealSlotConflict(existing, '2026-12-10', 'LUNCH'), false)
  assert.equal(hasMealSlotConflict(existing, '2026-12-12', 'BREAKFAST'), false)
})
