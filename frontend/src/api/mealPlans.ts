import apiClient from './client'

export type MealPlanCategory = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'

export interface MealPlanEntry {
  publicId: string
  title: string
  mealType: MealPlanCategory
  plannedFor: string
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface MealPlanInput {
  title: string
  mealType: MealPlanCategory
  plannedFor: string
  notes?: string | null
}

export interface MealPlanFilters {
  startDate: string
  endDate: string
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

interface MealPlanListResponse {
  source: 'POSTGRESQL'
  mealPlans: MealPlanEntry[]
  pagination: { page: number; limit: number; total: number; totalPages: number }
}

export async function fetchMealPlans(filters: MealPlanFilters) {
  const { data } = await apiClient.get<MealPlanListResponse>('/postgres/meal-plans', { params: filters })
  return data
}

export async function createMealPlan(input: MealPlanInput) {
  const { data } = await apiClient.post<{ source: 'POSTGRESQL'; mealPlan: MealPlanEntry }>('/postgres/meal-plans', input)
  return data.mealPlan
}

export async function updateMealPlan(id: string, input: Partial<MealPlanInput>) {
  const { data } = await apiClient.put<{ source: 'POSTGRESQL'; mealPlan: MealPlanEntry }>(`/postgres/meal-plans/${encodeURIComponent(id)}`, input)
  return data.mealPlan
}

export async function deleteMealPlan(id: string) {
  await apiClient.delete(`/postgres/meal-plans/${encodeURIComponent(id)}`)
}
