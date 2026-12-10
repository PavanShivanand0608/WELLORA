import apiClient from './client'
import type { MealCategory } from '../types/meal'

export type PostgresMicronutrientKey = 'vitaminA_ug' | 'vitaminB1_mg' | 'vitaminB2_mg' | 'vitaminB3_mg' | 'vitaminB5_mg' | 'vitaminB6_mg' | 'vitaminB7_ug' | 'vitaminB9_ug' | 'vitaminB12_ug' | 'vitaminC_mg' | 'vitaminD_ug' | 'vitaminE_mg' | 'vitaminK_ug' | 'calcium_mg' | 'iron_mg' | 'magnesium_mg' | 'potassium_mg' | 'zinc_mg' | 'phosphorus_mg' | 'selenium_ug' | 'copper_mg' | 'manganese_mg' | 'cholesterol_mg' | 'water_g'
export type PostgresMicronutrients = Record<PostgresMicronutrientKey, number | null>
export interface PostgresNutritionSource { status: 'UNKNOWN' | 'USER_ENTERED' | 'VERIFIED_SOURCE' | 'LLM_ESTIMATED'; name: string | null; url: string | null; license: string | null; checkedAt: string | null; provider?: string | null; model?: string | null; assumptions?: string[] | null; uncertaintyNote?: string | null; estimatedAt?: string | null }

export interface PostgresFoodItem {
  foodId: string
  publicId: string
  name: string
  category: string
  servingLabel: string
  servingG: number | null
  calories: number | null
  proteinG: number | null
  carbsG: number | null
  fatG: number | null
  fiberG: number | null
  sugarG: number | null
  sodiumMg: number | null
  micronutrients: PostgresMicronutrients
  nutritionSource: PostgresNutritionSource
}

export interface PostgresMeal {
  id: string
  source: 'POSTGRESQL'
  foodId: string
  foodName: string
  mealType: MealCategory
  logType: 'REGULAR'
  quantity: number
  servingUnit: string
  loggedAt: string
  context?: string
  notes?: string
  nutrition: {
    calories: number | null
    proteinG: number | null
    carbsG: number | null
    fatG: number | null
    fiberG: number | null
    sugarG: number | null
    sodiumMg: number | null
    micronutrients: PostgresMicronutrients
    nutritionSource: PostgresNutritionSource
  }
  createdAt: string
  updatedAt: string
}

export type PostgresFoodItemInput = Omit<PostgresFoodItem, 'foodId' | 'publicId' | 'micronutrients' | 'nutritionSource' | 'servingG' | 'calories' | 'proteinG' | 'carbsG' | 'fatG' | 'fiberG' | 'sugarG' | 'sodiumMg'> & {
  servingG: number
  calories: number
  proteinG: number
  carbsG: number
  fatG: number
  fiberG: number
  sugarG: number
  sodiumMg: number
  micronutrients?: Partial<PostgresMicronutrients>
}
export interface PostgresMealInput {
  foodId: string
  mealType: MealCategory
  quantity: number
  loggedAt: string
  notes?: string
  context?: string
}

export interface PostgresMealFilters {
  startDate: string
  endDate: string
  search?: string
  mealType?: MealCategory
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

export interface PostgresNutritionMetric { total: number | null; recordedMeals: number }
export interface PostgresNutritionDaily {
  date: string
  mealCount: number
  sourceCounts: { unknown: number; userEntered: number; verified: number; estimated: number }
  syncCounts: { pending: number; ready: number; failed: number }
  nutrients: Record<string, PostgresNutritionMetric>
}
export interface PostgresNutritionSourceSummary {
  source: 'POSTGRESQL_REGULAR_MEALS' | 'POSTGRESQL_HYBRID_UNPLANNED'
  mealCount: number
  sourceCounts: { unknown: number; userEntered: number; verified: number; estimated: number }
  syncCounts: { pending: number; ready: number; failed: number }
  nutrients: Record<string, PostgresNutritionMetric>
  daily: PostgresNutritionDaily[]
}
export interface PostgresNutritionDetails extends PostgresNutritionSourceSummary {
  source: 'POSTGRESQL_REGULAR_MEALS'
  period: { startDate: string; endDate: string; timezone: string }
  hybridUnplanned: PostgresNutritionSourceSummary & { source: 'POSTGRESQL_HYBRID_UNPLANNED' }
}

export async function fetchPostgresNutritionDetails(params: { startDate: string; endDate: string; timezone: string }): Promise<PostgresNutritionDetails> {
  const { data } = await apiClient.get<PostgresNutritionDetails>('/postgres/nutrition-details', { params })
  return data
}

export async function fetchPostgresFoodItems(search = ''): Promise<PostgresFoodItem[]> {
  const { data } = await apiClient.get<{ source: 'POSTGRESQL'; foodItems: PostgresFoodItem[] }>('/postgres/food-items', {
    params: { page: 1, limit: 100, sort: 'asc', ...(search.trim() ? { search: search.trim() } : {}) },
  })
  return data.foodItems
}

export async function createPostgresFoodItem(input: PostgresFoodItemInput): Promise<PostgresFoodItem> {
  const { data } = await apiClient.post<{ source: 'POSTGRESQL'; foodItem: PostgresFoodItem }>('/postgres/food-items', input)
  return data.foodItem
}

export async function fetchPostgresMeals(filters: PostgresMealFilters) {
  const { data } = await apiClient.get<{
    source: 'POSTGRESQL'
    meals: PostgresMeal[]
    pagination: { page: number; limit: number; total: number; totalPages: number }
  }>('/postgres/meals', { params: filters })
  return data
}

export async function createPostgresMeal(input: PostgresMealInput): Promise<PostgresMeal> {
  const { data } = await apiClient.post<{ source: 'POSTGRESQL'; meal: PostgresMeal }>('/postgres/meals', input)
  return data.meal
}

export async function updatePostgresMeal(id: string, input: PostgresMealInput): Promise<PostgresMeal> {
  const { data } = await apiClient.put<{ source: 'POSTGRESQL'; meal: PostgresMeal }>(`/postgres/meals/${encodeURIComponent(id)}`, input)
  return data.meal
}

export async function deletePostgresMeal(id: string): Promise<void> {
  await apiClient.delete(`/postgres/meals/${encodeURIComponent(id)}`)
}

export interface PostgresExerciseLog {
  exerciseId: string
  activityType: string
  durationMin: number
  caloriesBurned: number
  loggedAt: string
}

export interface PostgresExerciseInput {
  activityType: string
  durationMin: number
  caloriesBurned: number
  loggedAt: string
}

export interface PostgresBodyMetric {
  metricId: string
  weightKg: number
  heightCm: number | null
  bodyFatPct: number | null
  waistCm: number | null
  recordedAt: string
}

export interface PostgresBodyMetricInput {
  weightKg: number
  heightCm?: number | null
  bodyFatPct?: number | null
  waistCm?: number | null
  recordedAt: string
}

export interface PostgresDateFilters {
  startDate?: string
  endDate?: string
  page?: number
  limit?: number
  sort?: 'asc' | 'desc'
}

export interface PostgresWaterIntake {
  publicId: string
  amountMl: number
  loggedAt: string
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface PostgresWaterIntakeInput {
  amountMl: number
  loggedAt: string
  notes?: string | null
}

export interface PostgresNutrientAlert {
  alertId: string
  nutrient: 'CALORIES' | 'PROTEIN' | 'CARBS' | 'FAT' | 'FIBER'
  windowDays: number
  averageValue: number
  targetValue: number
  severity: 'LOW' | 'HIGH'
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED'
  createdAt: string
  calculatedFor: string | null
  explanation: string
}

export interface PostgresAlertFilters extends PostgresDateFilters {
  nutrient?: PostgresNutrientAlert['nutrient']
  status?: PostgresNutrientAlert['status']
}

export interface PostgresHungerPattern {
  patternId: string
  weekStart: string
  patternType: string
  description: string
  evidenceCount: number
  confidence: number
  keyNutrientGap: string | null
  createdAt: string
}

export interface PostgresHungerPatternInput {
  weekStart: string
  patternType: string
  description: string
  evidenceCount: number
  confidence: number
  keyNutrientGap?: string | null
}

export interface PostgresPatternFilters extends PostgresDateFilters {
  patternType?: string
}

interface PostgresPage {
  source: 'POSTGRESQL'
  pagination: { page: number; limit: number; total: number; totalPages: number }
  [key: string]: unknown
}

async function fetchPostgresPage<T>(path: string, key: string, filters: PostgresDateFilters): Promise<{ rows: T[]; pagination: PostgresPage['pagination'] }> {
  const { data } = await apiClient.get<PostgresPage & Record<string, unknown>>(path, { params: filters })
  return { rows: data[key] as T[], pagination: data.pagination }
}

export async function fetchPostgresWaterIntake(filters: PostgresDateFilters) {
  const { data } = await apiClient.get<{
    source: 'POSTGRESQL'
    waterLogs: PostgresWaterIntake[]
    totalAmountMl: number
    pagination: PostgresPage['pagination']
  }>('/postgres/water-intake', { params: filters })
  return data
}
export async function createPostgresWaterIntake(input: PostgresWaterIntakeInput): Promise<PostgresWaterIntake> {
  const { data } = await apiClient.post<{ source: 'POSTGRESQL'; waterLog: PostgresWaterIntake }>('/postgres/water-intake', input)
  return data.waterLog
}
export async function updatePostgresWaterIntake(id: string, input: Partial<PostgresWaterIntakeInput>): Promise<PostgresWaterIntake> {
  const { data } = await apiClient.put<{ source: 'POSTGRESQL'; waterLog: PostgresWaterIntake }>(`/postgres/water-intake/${encodeURIComponent(id)}`, input)
  return data.waterLog
}
export async function deletePostgresWaterIntake(id: string): Promise<void> {
  await apiClient.delete(`/postgres/water-intake/${encodeURIComponent(id)}`)
}

export const fetchPostgresExerciseLogs = (filters: PostgresDateFilters) => fetchPostgresPage<PostgresExerciseLog>('/postgres/exercise-logs', 'exerciseLogs', filters)
export async function createPostgresExerciseLog(input: PostgresExerciseInput): Promise<PostgresExerciseLog> {
  const { data } = await apiClient.post<{ exerciseLog: PostgresExerciseLog }>('/postgres/exercise-logs', input)
  return data.exerciseLog
}
export async function updatePostgresExerciseLog(id: string, input: Partial<PostgresExerciseInput>): Promise<PostgresExerciseLog> {
  const { data } = await apiClient.put<{ exerciseLog: PostgresExerciseLog }>(`/postgres/exercise-logs/${encodeURIComponent(id)}`, input)
  return data.exerciseLog
}
export async function deletePostgresExerciseLog(id: string): Promise<void> {
  await apiClient.delete(`/postgres/exercise-logs/${encodeURIComponent(id)}`)
}

export const fetchPostgresBodyMetrics = (filters: PostgresDateFilters) => fetchPostgresPage<PostgresBodyMetric>('/postgres/body-metrics', 'bodyMetrics', filters)
export async function fetchPostgresBodyMetricHistory(filters: Omit<PostgresDateFilters, 'page' | 'limit' | 'sort'>) {
  const first = await fetchPostgresBodyMetrics({ ...filters, page: 1, limit: 100, sort: 'desc' })
  const pageLimit = Math.min(first.pagination.totalPages, 10)
  const rest = await Promise.all(Array.from({ length: Math.max(0, pageLimit - 1) }, (_, index) =>
    fetchPostgresBodyMetrics({ ...filters, page: index + 2, limit: 100, sort: 'desc' }),
  ))
  const rows = [first, ...rest].flatMap((page) => page.rows).sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt))
  return { rows, pagination: first.pagination, complete: pageLimit >= first.pagination.totalPages }
}
export async function createPostgresBodyMetric(input: PostgresBodyMetricInput): Promise<PostgresBodyMetric> {
  const { data } = await apiClient.post<{ bodyMetric: PostgresBodyMetric }>('/postgres/body-metrics', input)
  return data.bodyMetric
}
export async function updatePostgresBodyMetric(id: string, input: Partial<PostgresBodyMetricInput>): Promise<PostgresBodyMetric> {
  const { data } = await apiClient.put<{ bodyMetric: PostgresBodyMetric }>(`/postgres/body-metrics/${encodeURIComponent(id)}`, input)
  return data.bodyMetric
}
export async function deletePostgresBodyMetric(id: string): Promise<void> {
  await apiClient.delete(`/postgres/body-metrics/${encodeURIComponent(id)}`)
}

export async function fetchPostgresAlerts(filters: PostgresAlertFilters): Promise<{ alerts: PostgresNutrientAlert[]; pagination: PostgresPage['pagination'] }> {
  const { data } = await apiClient.get<{ alerts: PostgresNutrientAlert[]; pagination: PostgresPage['pagination'] }>('/postgres/nutrient-alerts', { params: filters })
  return data
}
export async function updatePostgresAlertStatus(id: string, status: 'ACKNOWLEDGED' | 'RESOLVED'): Promise<PostgresNutrientAlert> {
  const { data } = await apiClient.patch<{ alert: PostgresNutrientAlert }>(`/postgres/nutrient-alerts/${encodeURIComponent(id)}`, { status })
  return data.alert
}

export async function fetchPostgresHungerPatterns(filters: PostgresPatternFilters): Promise<{ patterns: PostgresHungerPattern[]; pagination: PostgresPage['pagination'] }> {
  const { data } = await apiClient.get<{ patterns: PostgresHungerPattern[]; pagination: PostgresPage['pagination'] }>('/postgres/hunger-patterns', { params: filters })
  return data
}
export async function createPostgresHungerPattern(input: PostgresHungerPatternInput): Promise<PostgresHungerPattern> {
  const { data } = await apiClient.post<{ pattern: PostgresHungerPattern }>('/postgres/hunger-patterns', input)
  return data.pattern
}
export async function updatePostgresHungerPattern(id: string, input: Partial<PostgresHungerPatternInput>): Promise<PostgresHungerPattern> {
  const { data } = await apiClient.put<{ pattern: PostgresHungerPattern }>(`/postgres/hunger-patterns/${encodeURIComponent(id)}`, input)
  return data.pattern
}
export async function deletePostgresHungerPattern(id: string): Promise<void> {
  await apiClient.delete(`/postgres/hunger-patterns/${encodeURIComponent(id)}`)
}
