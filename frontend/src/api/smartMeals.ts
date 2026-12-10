import apiClient from './client'
import type { MealCategory } from '../types/meal'

export type ServingUnit = string

export interface SmartNutrition {
  caloriesKcal: number | null
  proteinG: number | null
  carbohydratesG: number | null
  totalFatG: number | null
  saturatedFatG: number | null
  monounsaturatedFatG: number | null
  polyunsaturatedFatG: number | null
  transFatG: number | null
  fiberG: number | null
  totalSugarsG: number | null
  addedSugarsG: number | null
  cholesterolMg: number | null
  sodiumMg: number | null
  potassiumMg: number | null
  calciumMg: number | null
  ironMg: number | null
  magnesiumMg: number | null
  zincMg: number | null
  vitaminA: number | null
  vitaminC: number | null
  vitaminD: number | null
  vitaminE: number | null
  vitaminB12: number | null
  folate: number | null
}

export interface NutritionAnalysisResult {
  analysisId: string | null
  foodName: string
  serving: { quantity: number; unit: string }
  nutrition: SmartNutrition
  source: 'openrouter_llm_estimate'
  status: 'ESTIMATED'
  assumptions: string[]
  uncertaintyNote: string | null
  model: string | null
  analyzedAt?: string
}

export interface AnalyzeNutritionInput {
  foodName: string
  serving: { quantity: number; unit: string }
  preparationMethod?: string
  ingredients?: string[]
}

export type SmartMealItemInput =
  | { source: 'CATALOG'; foodPublicId: string; quantity: number; servingUnit: string; analysisId?: string }
  | { source: 'MANUAL'; foodName: string; category: string; quantity: number; servingUnit: string; analysisId?: string }

export interface SmartMealWriteInput {
  mealType: MealCategory
  logType?: 'REGULAR' | 'UNPLANNED'
  loggedAt: string
  timezone?: string
  notes?: string
  eatingCue?: 'HUNGRY' | 'CRAVING' | 'OVERATE' | 'JUST_BECAUSE'
  eatingCueDetail?: 'PHYSICAL_HUNGER' | 'CRAVINGS' | 'STRESS' | 'BOREDOM' | 'EMOTIONAL_EATING' | 'SOCIAL_OCCASION' | 'CONVENIENCE' | 'OTHER'
  context?: string
  hungerLevel?: number
  moodBefore?: string
  moodAfter?: string
  items: SmartMealItemInput[]
}

export interface SmartMealRecord {
  source: 'POSTGRESQL'
  publicId: string
  mealType: MealCategory
  logType: 'REGULAR' | 'UNPLANNED'
  loggedAt: string
  notes: string | null
  revision: number
  deletedAt: string | null
  syncStatus: 'NOT_APPLICABLE' | 'PENDING' | 'READY' | 'FAILED'
  eatingCue: 'HUNGRY' | 'CRAVING' | 'OVERATE' | 'JUST_BECAUSE' | null
  eatingCueDetail: 'PHYSICAL_HUNGER' | 'CRAVINGS' | 'STRESS' | 'BOREDOM' | 'EMOTIONAL_EATING' | 'SOCIAL_OCCASION' | 'CONVENIENCE' | 'OTHER' | null
  context: string | null
  hungerLevel: number | null
  moodBefore: string | null
  moodAfter: string | null
  items: Array<{
    mealPublicId: string
    foodPublicId: string
    foodName: string
    category?: string
    catalogServingLabel?: string | null
    catalogServingG?: number | null
    source: 'CATALOG' | 'MANUAL'
    quantity: number
    servingUnit: string
    analysisId?: string | null
    nutrition: Partial<SmartNutrition>
    nutritionStatus: 'UNKNOWN' | 'VERIFIED_SOURCE' | 'LLM_ESTIMATED' | 'USER_ENTERED'
    nutritionSource?: { name: string | null; url: string | null; license: string | null; checkedAt: string | null } | null
    estimate: { provider: string; model: string; assumptions: string[]; uncertaintyNote: string | null; analyzedAt: string } | null
  }>
}

export async function analyzeMealNutrition(input: AnalyzeNutritionInput, idempotencyKey: string): Promise<NutritionAnalysisResult> {
  // The API may wait up to 60 seconds for OpenRouter; avoid the shared 10-second
  // timeout turning a still-running, potentially billable request into an early
  // ambiguous browser failure.
  const { data } = await apiClient.post<NutritionAnalysisResult>('/meals/analyze-nutrition', input, { headers: { 'Idempotency-Key': idempotencyKey }, timeout: 65_000 })
  return data
}

export async function saveSmartMeal(input: SmartMealWriteInput, idempotencyKey: string): Promise<SmartMealRecord & { replayed: boolean }> {
  const { data } = await apiClient.post<SmartMealRecord & { replayed: boolean }>('/meals/smart', input, { headers: { 'Idempotency-Key': idempotencyKey } })
  return data
}

export async function fetchSmartMeals(params: { startDate: string; endDate: string; mealType?: MealCategory; search?: string; page?: number; limit?: number }) {
  const { data } = await apiClient.get<{ source: 'POSTGRESQL'; meals: SmartMealRecord[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>('/meals/smart', { params })
  return data
}

export async function fetchSmartMeal(publicId: string): Promise<SmartMealRecord> {
  const { data } = await apiClient.get<SmartMealRecord>(`/meals/smart/${encodeURIComponent(publicId)}`)
  return data
}

export async function updateSmartMeal(publicId: string, input: SmartMealWriteInput & { expectedRevision: number }, idempotencyKey: string): Promise<SmartMealRecord & { replayed: boolean }> {
  const { data } = await apiClient.put<SmartMealRecord & { replayed: boolean }>(`/meals/smart/${encodeURIComponent(publicId)}`, input, { headers: { 'Idempotency-Key': idempotencyKey } })
  return data
}

export async function deleteSmartMeal(publicId: string, expectedRevision: number, idempotencyKey: string): Promise<{ publicId: string; deleted: true; replayed: boolean }> {
  const { data } = await apiClient.delete<{ publicId: string; deleted: true; replayed: boolean }>(`/meals/smart/${encodeURIComponent(publicId)}`, { data: { expectedRevision }, headers: { 'Idempotency-Key': idempotencyKey } })
  return data
}

export async function retrySmartMealSync(publicId: string): Promise<{ publicId: string; syncStatus: 'PENDING' }> {
  const { data } = await apiClient.post<{ publicId: string; syncStatus: 'PENDING' }>(`/meals/smart/${encodeURIComponent(publicId)}/retry-sync`)
  return data
}

export interface SmartMealSyncFailure {
  publicId: string
  deleted: boolean
  revision: number
  operation: 'UPSERT' | 'DELETE'
  errorCode: string | null
  attempts: number
  failedAt: string
}

export async function fetchSmartMealSyncFailures(): Promise<{ source: 'POSTGRESQL_GROUP_OUTBOX'; failures: SmartMealSyncFailure[] }> {
  const { data } = await apiClient.get<{ source: 'POSTGRESQL_GROUP_OUTBOX'; failures: SmartMealSyncFailure[] }>('/meals/smart/sync-failures')
  return data
}

export interface SmartMealMetric {
  total: number | null
  recordedCount: number
  complete: boolean
}
export interface SmartMealProvenance {
  verifiedCount: number
  estimatedCount: number
  unknownCount: number
}

export interface SmartMealSummaryBucket {
  mealCount: number
  itemCount: number
  caloriesKcal: SmartMealMetric
  proteinG: SmartMealMetric
  carbohydratesG: SmartMealMetric
  fatG: SmartMealMetric
  provenance?: SmartMealProvenance
}

export interface SmartMealAnalytics {
  source: 'POSTGRESQL_SMART_MEAL_GROUPS'
  timezone: string
  period: { startDate: string; endDate: string }
  summary: SmartMealSummaryBucket
  daily: Array<{ date: string } & SmartMealSummaryBucket>
  mealTypeBreakdown: Array<{ mealType: MealCategory } & SmartMealSummaryBucket>
}

export async function fetchSmartMealAnalytics(params: { startDate: string; endDate: string; timezone: string }): Promise<SmartMealAnalytics> {
  const { data } = await apiClient.get<SmartMealAnalytics>('/meals/smart/analytics', { params })
  return data
}

