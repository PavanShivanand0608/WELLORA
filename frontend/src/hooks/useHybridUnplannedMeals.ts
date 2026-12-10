import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchPostgresFoodItems } from '../api/postgres'
import { createHybridUnplannedMeal, fetchHybridUnplannedMeals, type CreateHybridUnplannedMealInput, type HybridUnplannedMealFilters } from '../api/unplannedMeals'
import { useAuth } from '../context/AuthContext'

export const hybridUnplannedMealQueryKeys = {
  all: ['hybrid-unplanned-meals'] as const,
  list: (userId: string | undefined, filters: HybridUnplannedMealFilters) => ['hybrid-unplanned-meals', userId, 'list', filters] as const,
  catalog: (userId: string | undefined, search: string) => ['postgres-food-catalog', userId, search] as const,
}

export function useFoodCatalogSearch(search: string, enabled: boolean) {
  const { user } = useAuth()
  return useQuery({
    queryKey: hybridUnplannedMealQueryKeys.catalog(user?.id, search),
    queryFn: () => fetchPostgresFoodItems(search),
    enabled: Boolean(user) && enabled,
    staleTime: 30_000,
  })
}

export function useHybridUnplannedMeals(filters: HybridUnplannedMealFilters) {
  const { user } = useAuth()
  return useQuery({
    queryKey: hybridUnplannedMealQueryKeys.list(user?.id, filters),
    queryFn: () => fetchHybridUnplannedMeals(filters),
    enabled: Boolean(user),
    staleTime: 15_000,
  })
}

export function useCreateHybridUnplannedMeal() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CreateHybridUnplannedMealInput; idempotencyKey: string }) => createHybridUnplannedMeal(input, idempotencyKey),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: hybridUnplannedMealQueryKeys.all }),
  })
}
