import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchHealthAssessment, saveHealthAssessment } from '../api/healthAssessment'
import { useAuth } from '../context/AuthContext'
import { analyticsQueryKeys } from './useAnalytics'
import { recommendationQueryKeys } from './useRecommendations'
import { settingsQueryKeys } from './useSettings'
import type { HealthAssessmentInput, HealthAssessmentResponse } from '../types/healthAssessment'

export const healthAssessmentQueryKeys = {
  all: ['health-assessment'] as const,
  user: (userId: string | undefined) => ['health-assessment', userId] as const,
}

export function useHealthAssessment() {
  const { user } = useAuth()
  return useQuery({
    queryKey: healthAssessmentQueryKeys.user(user?.id),
    queryFn: fetchHealthAssessment,
    enabled: Boolean(user) && user?.role !== 'admin',
    staleTime: 20_000,
  })
}

export function useSaveHealthAssessment() {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  return useMutation({
    mutationFn: (input: HealthAssessmentInput) => saveHealthAssessment(input),
    onSuccess: async (response: HealthAssessmentResponse) => {
      queryClient.setQueryData(healthAssessmentQueryKeys.user(user?.id), response)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: settingsQueryKeys.user(user?.id) }),
        queryClient.invalidateQueries({ queryKey: analyticsQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: recommendationQueryKeys.all }),
      ])
    },
  })
}
