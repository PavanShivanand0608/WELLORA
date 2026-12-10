import apiClient from './client'
import type { MealPlanCategory } from './mealPlans'

export type MealPlanSlot = 'BREAKFAST' | 'MORNING_SNACK' | 'LUNCH' | 'EVENING_SNACK' | 'DINNER'

export interface SuggestedMealNutrition {
  caloriesKcal: number
  proteinG: number
  carbohydratesG: number
  totalFatG: number
  fiberG: number
  vitaminA: number | null
  vitaminC: number | null
  vitaminD: number | null
  vitaminE: number | null
  vitaminB12: number | null
  folate: number | null
  calciumMg: number | null
  ironMg: number | null
  magnesiumMg: number | null
  potassiumMg: number | null
  sodiumMg: number | null
  zincMg: number | null
}

export interface SuggestedMealItem {
  id: string
  slot: MealPlanSlot
  slotLabel: string
  mealType: MealPlanCategory
  defaultTime: string
  name: string
  description: string
  servingQuantity: number
  servingUnit: string
  prepTimeMinutes: number
  dietTag: 'VEGAN' | 'VEGETARIAN' | 'NON_VEGETARIAN'
  ingredients: Array<{ name: string; amount: string }>
  instructions: string[]
  nutrition: SuggestedMealNutrition
  nutritionSource: 'ESTIMATED_PORTION_GUIDE'
  targetSharePercent: number
}

export interface SuggestedMealSlotGroup {
  slot: MealPlanSlot
  slotLabel: string
  mealType: MealPlanCategory
  targetCaloriesKcal: number
  primary: SuggestedMealItem | null
  alternatives: SuggestedMealItem[]
}

export interface PersonalizedMealPlanResponse {
  assessmentComplete: boolean
  missingFields: string[]
  medicalGuidanceNote: string | null
  profileSummary: {
    age: number | null
    heightCm: number | null
    weightKg: number | null
    targetWeightKg: number | null
    bmi: number | null
    activityLevel: string | null
    goalType: string | null
    maintenanceCaloriesKcal: number | null
    dailyCalorieTargetKcal: number | null
    macroTargets: { proteinG: number; carbsG: number; fatG: number } | null
    foodStyle: string
    allergies: string[]
    dietaryPreferences: string[]
    foodsToAvoid: string[]
  }
  slots: SuggestedMealSlotGroup[]
  dailyTotals: {
    caloriesKcal: number
    proteinG: number
    carbohydratesG: number
    totalFatG: number
    fiberG: number
  }
  disclaimer: string
}

export interface WeeklyPlanDay {
  dayIndex: number
  date: string
  meals: SuggestedMealItem[]
  totals: {
    caloriesKcal: number
    proteinG: number
    carbohydratesG: number
    totalFatG: number
    fiberG: number
  }
}

export async function fetchPersonalizedMealPlan() {
  const { data } = await apiClient.get<PersonalizedMealPlanResponse>('/recommendations/meal-plan')
  return data
}

export async function generateWeeklyMealPlan(input: { startDate?: string; offset?: number }) {
  const { data } = await apiClient.post<{
    plan: PersonalizedMealPlanResponse
    days: WeeklyPlanDay[]
    startDate?: string
    todayDate?: string
  }>(
    '/recommendations/meal-plan/weekly',
    input,
  )
  return data
}
