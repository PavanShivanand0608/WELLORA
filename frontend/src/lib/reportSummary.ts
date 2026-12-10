import type { SmartMealRecord, SmartNutrition } from '../api/smartMeals'
import type { PostgresBodyMetric } from '../api/postgres'
import type { HealthAssessmentResponse } from '../types/healthAssessment'

export const REPORT_NUTRIENT_LIST: ReadonlyArray<{
  key: keyof SmartNutrition
  label: string
  unit: string
}> = [
  { key: 'caloriesKcal', label: 'Calories', unit: 'kcal' },
  { key: 'proteinG', label: 'Protein', unit: 'g' },
  { key: 'carbohydratesG', label: 'Carbohydrates', unit: 'g' },
  { key: 'totalFatG', label: 'Total fat', unit: 'g' },
  { key: 'saturatedFatG', label: 'Saturated fat', unit: 'g' },
  { key: 'monounsaturatedFatG', label: 'Monounsaturated fat', unit: 'g' },
  { key: 'polyunsaturatedFatG', label: 'Polyunsaturated fat', unit: 'g' },
  { key: 'transFatG', label: 'Trans fat', unit: 'g' },
  { key: 'fiberG', label: 'Dietary fibre', unit: 'g' },
  { key: 'totalSugarsG', label: 'Total sugars', unit: 'g' },
  { key: 'addedSugarsG', label: 'Added sugars', unit: 'g' },
  { key: 'cholesterolMg', label: 'Cholesterol', unit: 'mg' },
  { key: 'sodiumMg', label: 'Sodium', unit: 'mg' },
  { key: 'potassiumMg', label: 'Potassium', unit: 'mg' },
  { key: 'calciumMg', label: 'Calcium', unit: 'mg' },
  { key: 'ironMg', label: 'Iron', unit: 'mg' },
  { key: 'magnesiumMg', label: 'Magnesium', unit: 'mg' },
  { key: 'zincMg', label: 'Zinc', unit: 'mg' },
  { key: 'vitaminA', label: 'Vitamin A', unit: 'µg' },
  { key: 'vitaminC', label: 'Vitamin C', unit: 'mg' },
  { key: 'vitaminD', label: 'Vitamin D', unit: 'µg' },
  { key: 'vitaminE', label: 'Vitamin E', unit: 'mg' },
  { key: 'vitaminB12', label: 'Vitamin B12', unit: 'µg' },
  { key: 'folate', label: 'Folate', unit: 'µg' },
]

export interface PeriodNutrientAggregate {
  key: keyof SmartNutrition
  label: string
  unit: string
  total: number | null
  recordedItems: number
  totalItems: number
}

export function aggregatePeriodNutrients(meals: SmartMealRecord[]): PeriodNutrientAggregate[] {
  const items = meals.flatMap((meal) => meal.items)
  return REPORT_NUTRIENT_LIST.map(({ key, label, unit }) => {
    const values = items
      .map((item) => item.nutrition?.[key])
      .filter((val): val is number => typeof val === 'number' && Number.isFinite(val))
    return {
      key,
      label,
      unit,
      total: values.length > 0 ? Math.round(values.reduce((sum, v) => sum + v, 0) * 10) / 10 : null,
      recordedItems: values.length,
      totalItems: items.length,
    }
  })
}

export function resolveLatestWeightAndBmi(
  metrics: PostgresBodyMetric[] | undefined,
  assessment: HealthAssessmentResponse | undefined,
): { weightKg: number | null; bmi: number | null; heightCm: number | null } {
  const latest = metrics && metrics.length > 0 ? metrics[metrics.length - 1] : undefined
  const weightKg = latest?.weightKg ?? assessment?.profile.weightKg ?? null
  const heightCm = latest?.heightCm ?? assessment?.profile.heightCm ?? null
  const bmi = weightKg != null && heightCm != null && heightCm > 0
    ? Number((weightKg / ((heightCm / 100) ** 2)).toFixed(1))
    : assessment?.estimate.bmi ?? null
  return { weightKg, bmi, heightCm }
}
