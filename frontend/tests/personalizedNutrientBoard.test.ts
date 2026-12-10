import assert from 'node:assert/strict'
import { test } from 'node:test'
import { statusLabel } from '../src/lib/personalizedNutrition.ts'

test('statusLabel returns user-friendly labels for all personalized nutrient statuses', () => {
  assert.equal(statusLabel('LOW'), 'Below daily target')
  assert.equal(statusLabel('ON_TRACK'), 'On track')
  assert.equal(statusLabel('NEAR_UPPER_LIMIT'), 'Near upper limit')
  assert.equal(statusLabel('ABOVE_UPPER_LIMIT'), 'Above upper limit')
  assert.equal(statusLabel('NO_DATA'), 'Not recorded')
  assert.equal(statusLabel('TARGET_UNAVAILABLE'), 'Goal unavailable')
})
