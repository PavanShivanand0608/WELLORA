import apiClient from './client'
import { mapApiMeal, type MealApiRecord } from './meals'
import type { MealEntry } from '../types/meal'
import type { CountItem, DailyPatternPoint, PatternRange } from '../lib/patternAnalytics'
import type { MealNutritionSummary } from './meals'

export interface DashboardAnalytics {
  date: string
  timezone: string
  dataSources?: { meals: 'MONGODB' | 'POSTGRESQL'; nutritionGoals: 'MONGODB' | 'POSTGRESQL' }
  summary: MealNutritionSummary & {
    regularMealCount: number
    unplannedMealCount: number
    remaining: { calories: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null }
  }
  meals: MealEntry[]
}

export interface NutritionTrendDay {
  date: string
  mealCount: number
  caloriesTotal: number | null
  proteinGTotal: number | null
  carbsGTotal: number | null
  fatGTotal: number | null
  recorded: { calories: number; proteinG: number; carbsG: number; fatG: number }
}

export interface NutritionTrends {
  period: { startDate: string; endDate: string; timezone: string; dayCount: number }
  goals: { calories?: number; proteinG?: number; carbsG?: number; fatG?: number }
  dataSources?: { meals: 'MONGODB' | 'POSTGRESQL'; nutritionGoals: 'MONGODB' | 'POSTGRESQL' }
  days: NutritionTrendDay[]
}

export interface PatternAnalyticsResponse {
  range: number
  startDate: string
  endDate: string
  previousStartDate: string
  previousEndDate: string
  timezone: string
  mealCount: number
  previousMealCount: number
  unplannedCount: number
  previousUnplannedCount: number
  cueTaggedCount: number
  previousCueTaggedCount: number
  hungerCount: number
  averageHunger: number | null
  mostCommonHunger: string | null
  dailyHungerRange: { first: number | null; last: number | null; change: number | null }
  cueDistribution: CountItem[]
  hungerDistribution: CountItem[]
  mealCategoryDistribution: CountItem[]
  unplannedCategoryDistribution: CountItem[]
  daypartDistribution: CountItem[]
  unplannedDaypartDistribution: CountItem[]
  commonHours: Array<{ hour: number; label: string; count: number }>
  moodBeforeDistribution: CountItem[]
  moodAfterDistribution: CountItem[]
  moodTransitionCount: number
  moodSameCount: number
  moodDifferentCount: number
  cueMoodAssociations: Array<{ cue: string; cueLabel: string; mood: string; count: number }>
  dailyTrend: DailyPatternPoint[]
}

export interface AnalyticsRangeParams {
  timezone: string
  range?: PatternRange
  startDate?: string
  endDate?: string
}

export async function fetchDashboardAnalytics(date: string, timezone: string): Promise<DashboardAnalytics> {
  const { data } = await apiClient.get<Omit<DashboardAnalytics, 'meals'> & { meals: MealApiRecord[] }>('/analytics/dashboard', { params: { date, timezone } })
  return { ...data, meals: data.meals.map(mapApiMeal) }
}

export async function fetchNutritionTrends(params: AnalyticsRangeParams): Promise<NutritionTrends> {
  const { data } = await apiClient.get<NutritionTrends>('/analytics/trends', { params })
  return data
}

export interface PersonalizedNutrientItem {
  key: string
  name: string
  unit: string
  category: 'MACRO' | 'MICRO'
  dailyTarget: number | null
  upperLimit: number | null
  referenceType: 'RDA' | 'AI' | 'ENERGY_TARGET' | 'UPPER_LIMIT_ONLY'
  source: string
  availability: 'AVAILABLE' | 'UNAVAILABLE' | 'SAFETY_REVIEW'
  note: string | null
  consumed: number | null
  remaining: number | null
  exceededBy: number | null
  percentage: number | null
  recordedMeals: number
  status: 'LOW' | 'ON_TRACK' | 'NEAR_UPPER_LIMIT' | 'ABOVE_UPPER_LIMIT' | 'NO_DATA' | 'TARGET_UNAVAILABLE'
}

export interface PersonalizedNutritionResponse {
  dateKey: string
  timezone: string
  rangeDays: 1 | 7 | 30
  isHistoricalSnapshot: boolean
  referenceStandard: string
  referenceVersion: string
  calculationMethod: string
  medicalDisclaimer: string | null
  mealCount: number
  itemCount: number
  sourceCounts: { verified: number; estimated: number; unknown: number }
  nutrients: PersonalizedNutrientItem[]
  overallSummary: {
    targetsAvailableCount: number
    recordedCount: number
    onTrackCount: number
    belowTargetCount: number
    nearOrAboveUpperLimitCount: number
  }
  macroSummary: PersonalizedNutrientItem[]
  microSummary: PersonalizedNutrientItem[]
  nutrientsNeedingAttention: PersonalizedNutrientItem[]
  dailySeries: Array<{
    date: string
    mealCount: number
    calories: number | null
    proteinG: number | null
    carbsG: number | null
    fatG: number | null
    fiberG: number | null
  }>
}

export async function fetchPatternAnalytics(params: AnalyticsRangeParams): Promise<PatternAnalyticsResponse> {
  const { data } = await apiClient.get<PatternAnalyticsResponse>('/analytics/patterns', { params })
  return data
}

export async function fetchPersonalizedNutrition(date: string, rangeDays: 1 | 7 | 30 = 1): Promise<PersonalizedNutritionResponse> {
  const { data } = await apiClient.get<PersonalizedNutritionResponse>('/analytics/personalized-nutrition', {
    params: { date, rangeDays },
  })
  return data
}
