import type { PostgresFoodItem } from '../api/postgres'
import type { SmartNutrition } from '../api/smartMeals'

export const coreNutrients: ReadonlyArray<readonly [keyof SmartNutrition, string, string]> = [
  ['caloriesKcal', 'Calories', 'kcal'],
  ['proteinG', 'Protein', 'g'],
  ['carbohydratesG', 'Carbohydrates', 'g'],
  ['totalFatG', 'Total fat', 'g'],
]

export const fatSugarDetails: ReadonlyArray<readonly [keyof SmartNutrition, string, string]> = [
  ['saturatedFatG', 'Saturated fat', 'g'],
  ['monounsaturatedFatG', 'Monounsaturated fat', 'g'],
  ['polyunsaturatedFatG', 'Polyunsaturated fat', 'g'],
  ['transFatG', 'Trans fat', 'g'],
  ['fiberG', 'Dietary fiber', 'g'],
  ['totalSugarsG', 'Total sugars', 'g'],
  ['addedSugarsG', 'Added sugars', 'g'],
  ['cholesterolMg', 'Cholesterol', 'mg'],
]

export const vitaminDetails: ReadonlyArray<readonly [keyof SmartNutrition, string, string]> = [
  ['vitaminA', 'Vitamin A', 'µg'],
  ['vitaminC', 'Vitamin C', 'mg'],
  ['vitaminD', 'Vitamin D', 'µg'],
  ['vitaminE', 'Vitamin E', 'mg'],
  ['vitaminB12', 'Vitamin B12', 'µg'],
  ['folate', 'Folate (Vitamin B9)', 'µg'],
]

export const mineralDetails: ReadonlyArray<readonly [keyof SmartNutrition, string, string]> = [
  ['sodiumMg', 'Sodium', 'mg'],
  ['potassiumMg', 'Potassium', 'mg'],
  ['calciumMg', 'Calcium', 'mg'],
  ['ironMg', 'Iron', 'mg'],
  ['magnesiumMg', 'Magnesium', 'mg'],
  ['zincMg', 'Zinc', 'mg'],
]

export const detailNutrients: ReadonlyArray<readonly [keyof SmartNutrition, string, string]> = [
  ...fatSugarDetails,
  ...vitaminDetails,
  ...mineralDetails,
]

export const allSmartNutrients: ReadonlyArray<readonly [keyof SmartNutrition, string, string]> = [
  ...coreNutrients,
  ...detailNutrients,
]

export function emptySmartNutrition(): SmartNutrition {
  return {
    caloriesKcal: null, proteinG: null, carbohydratesG: null, totalFatG: null,
    saturatedFatG: null, monounsaturatedFatG: null, polyunsaturatedFatG: null, transFatG: null,
    fiberG: null, totalSugarsG: null, addedSugarsG: null, cholesterolMg: null, sodiumMg: null,
    potassiumMg: null, calciumMg: null, ironMg: null, magnesiumMg: null, zincMg: null,
    vitaminA: null, vitaminC: null, vitaminD: null, vitaminE: null, vitaminB12: null, folate: null,
  }
}

export function formatSmartNutrient(value: number | null | undefined, digits = 1): string {
  return value == null || !Number.isFinite(value) ? 'Not available' : Number(value.toFixed(digits)).toString()
}

export function hasVerifiedCatalogNutrition(food: PostgresFoodItem): boolean {
  return food.nutritionSource.status === 'VERIFIED_SOURCE'
    && food.calories != null
    && food.proteinG != null
    && food.carbsG != null
    && food.fatG != null
}

export function scaleVerifiedCatalogNutrition(food: PostgresFoodItem, quantity: number, servingUnit: string): SmartNutrition | undefined {
  if (!hasVerifiedCatalogNutrition(food) || !Number.isFinite(quantity) || quantity <= 0) return undefined
  const factor = servingUnit.trim().toLocaleLowerCase('en-US') === 'g' && food.servingG && food.servingG > 0
    ? quantity / food.servingG
    : quantity
  return {
    caloriesKcal: food.calories == null ? null : food.calories * factor,
    proteinG: food.proteinG == null ? null : food.proteinG * factor,
    carbohydratesG: food.carbsG == null ? null : food.carbsG * factor,
    totalFatG: food.fatG == null ? null : food.fatG * factor,
    saturatedFatG: null,
    monounsaturatedFatG: null,
    polyunsaturatedFatG: null,
    transFatG: null,
    fiberG: food.fiberG == null ? null : food.fiberG * factor,
    totalSugarsG: food.sugarG == null ? null : food.sugarG * factor,
    addedSugarsG: null,
    cholesterolMg: food.micronutrients.cholesterol_mg == null ? null : food.micronutrients.cholesterol_mg * factor,
    sodiumMg: food.sodiumMg == null ? null : food.sodiumMg * factor,
    potassiumMg: food.micronutrients.potassium_mg == null ? null : food.micronutrients.potassium_mg * factor,
    calciumMg: food.micronutrients.calcium_mg == null ? null : food.micronutrients.calcium_mg * factor,
    ironMg: food.micronutrients.iron_mg == null ? null : food.micronutrients.iron_mg * factor,
    magnesiumMg: food.micronutrients.magnesium_mg == null ? null : food.micronutrients.magnesium_mg * factor,
    zincMg: food.micronutrients.zinc_mg == null ? null : food.micronutrients.zinc_mg * factor,
    vitaminA: food.micronutrients.vitaminA_ug == null ? null : food.micronutrients.vitaminA_ug * factor,
    vitaminC: food.micronutrients.vitaminC_mg == null ? null : food.micronutrients.vitaminC_mg * factor,
    vitaminD: food.micronutrients.vitaminD_ug == null ? null : food.micronutrients.vitaminD_ug * factor,
    vitaminE: food.micronutrients.vitaminE_mg == null ? null : food.micronutrients.vitaminE_mg * factor,
    vitaminB12: food.micronutrients.vitaminB12_ug == null ? null : food.micronutrients.vitaminB12_ug * factor,
    folate: food.micronutrients.vitaminB9_ug == null ? null : food.micronutrients.vitaminB9_ug * factor,
  }
}

export function summarizeSmartNutrition(records: Array<Partial<SmartNutrition> | undefined>) {
  const totals = emptySmartNutrition()
  const counts = Object.fromEntries(allSmartNutrients.map(([key]) => [key, 0])) as Record<keyof SmartNutrition, number>
  for (const [key] of allSmartNutrients) {
    const present = records.map((record) => record?.[key]).filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    counts[key] = present.length
    if (records.length > 0 && present.length === records.length) {
      totals[key] = present.reduce((sum, value) => sum + value, 0)
    } else {
      totals[key] = null
    }
  }
  return { totals, counts }
}
