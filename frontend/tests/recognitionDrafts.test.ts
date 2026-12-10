import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  deduplicatePredictions,
  formatCandidateFoodName,
  LOW_CONFIDENCE_THRESHOLD,
  selectRecognizedCandidates,
} from '../src/lib/recognitionDrafts.ts'

test('single confident food recognition selects only the top candidate and preserves alternatives', () => {
  const result = selectRecognizedCandidates([
    { class_index: 1, food_name: 'idli', confidence_percent: 84.5 },
    { class_index: 2, food_name: 'dosa', confidence_percent: 10.2 },
    { class_index: 3, food_name: 'vada', confidence_percent: 4.1 },
  ], [])
  assert.equal(result.selected.length, 1)
  assert.equal(result.selected[0]?.displayName, 'Idli')
  assert.equal(result.allUnique.length, 3)
  assert.equal(result.skippedDuplicates, 0)
})

test('multiple confident food candidates are selected as separate editable meal drafts', () => {
  const result = selectRecognizedCandidates([
    { class_index: 1, food_name: 'idli', confidence_percent: 45.0 },
    { class_index: 2, food_name: 'sambar', confidence_percent: 31.5 },
    { class_index: 3, food_name: 'coconut_chutney', confidence_percent: 21.0 },
  ], [])
  assert.deepEqual(result.selected.map((item) => item.displayName), ['Idli', 'Sambar', 'Coconut chutney'])
})

test('duplicate candidates in response and existing composer items are deduplicated', () => {
  const result = selectRecognizedCandidates([
    { class_index: 1, food_name: 'vegetable_upma', confidence_percent: 62.0 },
    { class_index: 2, food_name: 'Vegetable Upma', confidence_percent: 25.0 },
    { class_index: 3, food_name: 'idli', confidence_percent: 24.0 },
  ], ['Idli'])
  assert.deepEqual(result.selected.map((item) => item.displayName), ['Vegetable upma'])
  assert.equal(result.skippedDuplicates, 1)
})

test('low-confidence and non-food guesses are retained with low-confidence flag rather than discarded', () => {
  const result = selectRecognizedCandidates([
    { class_index: 10, food_name: 'modak', confidence_percent: 18.5 },
    { class_index: 11, food_name: 'aloo_masala', confidence_percent: 12.2 },
    { class_index: 12, food_name: 'chaas', confidence_percent: 10.4 },
  ], [])
  assert.equal(result.selected.length, 1)
  assert.equal(result.selected[0]?.displayName, 'Modak')
  assert.equal((result.selected[0]?.confidence_percent ?? 100) < LOW_CONFIDENCE_THRESHOLD, true)
})

test('recognized candidate formatting preserves multi-word names without catalog matching', () => {
  assert.equal(formatCandidateFoodName('masala_dosa'), 'Masala dosa')
  const unique = deduplicatePredictions([
    { class_index: 0, food_name: 'masala_dosa', confidence_percent: 78.4 },
    { class_index: 1, food_name: 'Masala-Dosa', confidence_percent: 12.0 },
  ])
  assert.equal(unique.length, 1)
  assert.equal(unique[0]?.confidence_percent, 78.4)
  assert.equal(unique[0]?.displayName, 'Masala dosa')
})
