import apiClient from './client'
import { createRefreshRequestId } from '../lib/recommendationRefresh'

export { createRefreshRequestId }

export type RecommendationCategory = 'Protein' | 'Fibre' | 'Fruit & veg' | 'Balanced meals' | 'Snack ideas' | 'Eating patterns'
export interface FoodRecommendation {
  id: string
  title: string
  foodIdea: string
  description: string
  whySuggested: string
  observedPattern: string
  prepIdea: string
  category: RecommendationCategory
  source: 'personalized' | 'general'
  feedback?: { helpful?: boolean; relevant?: boolean }
  saved: boolean
  aiGenerated?: boolean
  mealType?: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'
  estimatedNutrition?: {
    caloriesKcal: number | null
    proteinG: number | null
    carbsG: number | null
    fatG: number | null
  }
  nutrientGap?: {
    key: string
    name: string
    currentIntake: number | null
    dailyGoal: number
    remaining: number
    unit: string
  }
  suggestedFood?: string
  servingSize?: string
  nutrientContribution?: Array<{ key: string; name: string; amount: number; unit: string }>
}
export interface RecommendationPlan {
  period: { days: number; startDate: string; endDate: string }
  mealCount: number
  personalized: FoodRecommendation[]
  general: FoodRecommendation[]
  nutritionCoverage: Array<{
    key: 'calories' | 'proteinG' | 'carbsG' | 'fatG'
    label: string
    unit: string
    recordedEntries: number
    mealCount: number
    averageKnown: number | null
  }>
  observations: Array<{ title: string; detail: string }>
  hasEnoughHistory: boolean
  personalization: { allowed: boolean; reason: string | null }
  generation?: {
    mode: 'AI' | 'FALLBACK' | 'UNAVAILABLE'
    generatedAt: string | null
    note: string | null
    refreshRequestId?: string | null
    refreshSequence?: number
  }
}

export async function fetchRecommendations(refresh = false): Promise<RecommendationPlan> {
  const { data } = await apiClient.get<{ plan: RecommendationPlan }>('/recommendations', {
    params: refresh ? { refresh: 'true', refreshId: createRefreshRequestId() } : undefined,
  })
  return data.plan
}

export async function refreshRecommendations(input: {
  refreshRequestId?: string
  previousIds?: string[]
  date?: string
} = {}): Promise<RecommendationPlan> {
  const { data } = await apiClient.post<{ plan: RecommendationPlan }>('/recommendations/refresh', {
    refreshRequestId: input.refreshRequestId ?? createRefreshRequestId(),
    ...(input.previousIds?.length ? { previousIds: input.previousIds.slice(0, 50) } : {}),
    ...(input.date ? { date: input.date } : {}),
  })
  return data.plan
}

export async function fetchSavedRecommendations(): Promise<FoodRecommendation[]> {
  const { data } = await apiClient.get<{ recommendations: FoodRecommendation[] }>('/recommendations/saved')
  return data.recommendations
}

export async function submitRecommendationFeedback(id: string, feedback: { helpful: boolean; relevant: boolean }): Promise<FoodRecommendation> {
  const { data } = await apiClient.post<{ recommendation: FoodRecommendation }>(`/recommendations/${encodeURIComponent(id)}/feedback`, feedback)
  return data.recommendation
}

export async function saveRecommendation(id: string): Promise<FoodRecommendation> {
  const { data } = await apiClient.post<{ recommendation: FoodRecommendation }>(`/recommendations/${encodeURIComponent(id)}/save`)
  return data.recommendation
}

export async function unsaveRecommendation(id: string): Promise<void> {
  await apiClient.delete(`/recommendations/${encodeURIComponent(id)}/save`)
}
