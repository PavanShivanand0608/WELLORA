import { useQuery } from '@tanstack/react-query'
import { fetchSmartMealAnalytics, fetchSmartMeals } from '../api/smartMeals'
import { useAuth } from '../context/AuthContext'
import { getDateTimeBoundsInTimezone } from '../lib/date'

export function useSmartMealAnalytics(startDate: string, endDate: string, timezone: string, enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['smart-meal-analytics', user?.id, startDate, endDate, timezone],
    queryFn: () => fetchSmartMealAnalytics({ startDate, endDate, timezone }),
    enabled: Boolean(user) && enabled,
    staleTime: 15_000,
  })
}

export function useSmartMealsForDate(dateKey: string, timeZone: string, enabled = true) {
  const { user } = useAuth()
  const bounds = getDateTimeBoundsInTimezone(dateKey, timeZone)
  return useQuery({
    queryKey: ['smart-meal-groups', user?.id, dateKey, 'ALL', ''],
    queryFn: () => fetchSmartMeals({ ...bounds, page: 1, limit: 100 }),
    enabled: Boolean(user) && enabled,
    staleTime: 10_000,
  })
}
