import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext'
import { createMealPlan, deleteMealPlan, fetchMealPlans, updateMealPlan, type MealPlanFilters, type MealPlanInput } from '../api/mealPlans'

const mealPlanKeys = {
  all: (userId?: string) => ['meal-plans', userId] as const,
  list: (userId: string | undefined, filters: MealPlanFilters) => ['meal-plans', userId, filters] as const,
}

export function useMealPlans(filters: MealPlanFilters, enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: mealPlanKeys.list(user?.id, filters),
    queryFn: () => fetchMealPlans(filters),
    enabled: Boolean(user) && enabled,
    staleTime: 20_000,
  })
}

export function useMealPlanMutations() {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const invalidate = async () => queryClient.invalidateQueries({ queryKey: mealPlanKeys.all(user?.id) })
  return {
    create: useMutation({ mutationFn: createMealPlan, onSuccess: invalidate }),
    update: useMutation({ mutationFn: ({ id, input }: { id: string; input: Partial<MealPlanInput> }) => updateMealPlan(id, input), onSuccess: invalidate }),
    remove: useMutation({ mutationFn: deleteMealPlan, onSuccess: invalidate }),
  }
}
