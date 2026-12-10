import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatSmartNutrient } from '../src/lib/smartNutrition.ts'
import { nutritionDetailFields } from '../src/lib/nutrientDetails.ts'

test('nutrition details distinguish a known zero from a nutrient that was not estimated', () => {
  assert.equal(formatSmartNutrient(0), '0')
  assert.equal(formatSmartNutrient(null), 'Not available')
})

test('nutrition details expose all 24 requested nutrients with their expected units', () => {
  const expectedUnits: Record<string, string> = {
    calories: 'kcal', proteinG: 'g', carbsG: 'g', fatG: 'g',
    saturatedFatG: 'g', monounsaturatedFatG: 'g', polyunsaturatedFatG: 'g', transFatG: 'g',
    fiberG: 'g', sugarG: 'g', addedSugarsG: 'g', cholesterol_mg: 'mg', sodiumMg: 'mg',
    potassium_mg: 'mg', calcium_mg: 'mg', iron_mg: 'mg', magnesium_mg: 'mg', zinc_mg: 'mg',
    vitaminA_ug: 'µg', vitaminC_mg: 'mg', vitaminD_ug: 'µg', vitaminE_mg: 'mg',
    vitaminB12_ug: 'µg', vitaminB9_ug: 'µg',
  }
  assert.deepEqual(Object.fromEntries(nutritionDetailFields.map(({ key, unit }) => [key, unit])), expectedUnits)
})
