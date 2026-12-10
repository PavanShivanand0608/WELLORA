import { useMutation, useQuery } from '@tanstack/react-query'
import { fetchPersonalizedMealPlan, generateWeeklyMealPlan } from '../api/personalizedMealPlan'
import { useAuth } from '../context/AuthContext'

export function usePersonalizedMealPlan(enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['personalized-meal-plan', user?.id],
    queryFn: fetchPersonalizedMealPlan,
    enabled: Boolean(user) && user?.role !== 'admin' && enabled,
    staleTime: 30_000,
  })
}

export function useGenerateWeeklyMealPlan() {
  return useMutation({
    mutationFn: generateWeeklyMealPlan,
  })
}
