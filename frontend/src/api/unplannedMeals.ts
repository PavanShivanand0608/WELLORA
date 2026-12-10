import apiClient from './client'
import type { EatingCue, EatingCueDetail, HungerLevel, MealCategory } from '../types/meal'
import type { PostgresMealFilters } from './postgres'

export interface HybridUnplannedMeal {
  eventId: string
  source: 'HYBRID'
  logType: 'UNPLANNED'
  foodId: string
  foodName: string
  mealType: MealCategory
  quantity: number
  servingUnit: string
  loggedAt: string
  eatingCue: EatingCue
  eatingCueDetail?: EatingCueDetail
  hungerLevel?: HungerLevel
  moodBefore?: string
  moodAfter?: string
  context?: string
  notes?: string
  nutrition: {
    calories: number
    proteinG: number
    carbsG: number
    fatG: number
    fiberG: number
    sugarG: number
    sodiumMg: number
  }
  syncStatus: 'PENDING' | 'READY' | 'FAILED'
  revision: number
  createdAt: string
  updatedAt: string
}

export interface CreateHybridUnplannedMealInput {
  foodId: string
  mealType: MealCategory
  quantity: number
  loggedAt: string
  eatingCue: EatingCue
  eatingCueDetail?: EatingCueDetail
  hungerLevel?: HungerLevel
  moodBefore?: string
  moodAfter?: string
  context?: string
  notes?: string
}

export interface HybridUnplannedMealFilters extends Pick<PostgresMealFilters, 'startDate' | 'endDate' | 'search' | 'mealType' | 'page' | 'limit' | 'sort'> {}

export async function createHybridUnplannedMeal(input: CreateHybridUnplannedMealInput, idempotencyKey: string) {
  const response = await apiClient.post<{
    meal: HybridUnplannedMeal
    syncStatus: HybridUnplannedMeal['syncStatus']
    code?: 'SYNC_PENDING' | 'SYNC_REPAIR_REQUIRED'
  }>('/meals/unplanned', input, { headers: { 'Idempotency-Key': idempotencyKey } })
  return { ...response.data, httpStatus: response.status }
}

export async function fetchHybridUnplannedMeals(filters: HybridUnplannedMealFilters) {
  const { data } = await apiClient.get<{
    source: 'HYBRID'
    meals: HybridUnplannedMeal[]
    pagination: { page: number; limit: number; total: number; totalPages: number }
  }>('/meals/unplanned', { params: filters })
  return data
}
