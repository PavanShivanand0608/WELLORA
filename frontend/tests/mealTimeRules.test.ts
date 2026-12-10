import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateMealClockTime } from '../src/lib/mealTimeRules.ts'

test('meal type and time rules allow valid windows and reject out-of-window times', () => {
  assert.equal(validateMealClockTime('BREAKFAST', '07:00'), null)
  assert.equal(validateMealClockTime('BREAKFAST', '06:00'), null)
  assert.equal(validateMealClockTime('BREAKFAST', '11:59'), null)
  assert.ok(validateMealClockTime('BREAKFAST', '13:00')?.includes('6:00 AM to 11:59 AM'))
  assert.ok(validateMealClockTime('BREAKFAST', '05:59'))

  assert.equal(validateMealClockTime('LUNCH', '13:00'), null)
  assert.equal(validateMealClockTime('LUNCH', '12:00'), null)
  assert.equal(validateMealClockTime('LUNCH', '16:59'), null)
  assert.ok(validateMealClockTime('LUNCH', '08:00')?.includes('12:00 PM to 4:59 PM'))
  assert.ok(validateMealClockTime('LUNCH', '17:00'))

  assert.equal(validateMealClockTime('DINNER', '20:00'), null)
  assert.equal(validateMealClockTime('DINNER', '17:00'), null)
  assert.equal(validateMealClockTime('DINNER', '23:59'), null)
  assert.ok(validateMealClockTime('DINNER', '14:00')?.includes('5:00 PM to 11:59 PM'))

  assert.equal(validateMealClockTime('SNACK', '02:15'), null)
  assert.equal(validateMealClockTime('SNACK', '10:30'), null)
  assert.equal(validateMealClockTime('SNACK', '22:45'), null)
})
