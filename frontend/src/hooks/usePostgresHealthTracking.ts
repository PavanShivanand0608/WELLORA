import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext'
import {
  createPostgresBodyMetric,
  createPostgresExerciseLog,
  createPostgresHungerPattern,
  createPostgresWaterIntake,
  deletePostgresBodyMetric,
  deletePostgresExerciseLog,
  deletePostgresHungerPattern,
  deletePostgresWaterIntake,
  fetchPostgresAlerts,
  fetchPostgresBodyMetricHistory,
  fetchPostgresExerciseLogs,
  fetchPostgresHungerPatterns,
  fetchPostgresNutritionDetails,
  fetchPostgresWaterIntake,
  updatePostgresAlertStatus,
  updatePostgresBodyMetric,
  updatePostgresExerciseLog,
  updatePostgresHungerPattern,
  updatePostgresWaterIntake,
  type PostgresAlertFilters,
  type PostgresBodyMetricInput,
  type PostgresDateFilters,
  type PostgresExerciseInput,
  type PostgresPatternFilters,
  type PostgresHungerPatternInput,
  type PostgresNutritionDetails,
  type PostgresWaterIntakeInput,
} from '../api/postgres'

export const postgresHealthKeys = {
  all: (userId?: string) => ['postgres-health', userId] as const,
  exercise: (userId: string | undefined, filters: PostgresDateFilters) => ['postgres-health', userId, 'exercise', filters] as const,
  metrics: (userId: string | undefined, filters: PostgresDateFilters) => ['postgres-health', userId, 'metrics', filters] as const,
  alerts: (userId: string | undefined, filters: PostgresAlertFilters) => ['postgres-health', userId, 'alerts', filters] as const,
  patterns: (userId: string | undefined, filters: PostgresPatternFilters) => ['postgres-health', userId, 'patterns', filters] as const,
  waterIntake: (userId: string | undefined, filters: PostgresDateFilters) => ['postgres-health', userId, 'water-intake', filters] as const,
  nutritionDetails: (userId: string | undefined, filters: { startDate: string; endDate: string; timezone: string }) => ['postgres-health', userId, 'nutrition-details', filters] as const,
}

export function usePostgresExerciseLogs(filters: PostgresDateFilters, enabled = true) {
  const { user } = useAuth()
  return useQuery({ queryKey: postgresHealthKeys.exercise(user?.id, filters), queryFn: () => fetchPostgresExerciseLogs(filters), enabled: Boolean(user) && enabled, staleTime: 20_000 })
}

export function usePostgresBodyMetrics(filters: PostgresDateFilters, enabled = true) {
  const { user } = useAuth()
  const { page: _page, limit: _limit, sort: _sort, ...range } = filters
  return useQuery({ queryKey: postgresHealthKeys.metrics(user?.id, range), queryFn: () => fetchPostgresBodyMetricHistory(range), enabled: Boolean(user) && enabled, staleTime: 20_000 })
}

export function usePostgresNutrientAlerts(filters: PostgresAlertFilters) {
  const { user } = useAuth()
  return useQuery({ queryKey: postgresHealthKeys.alerts(user?.id, filters), queryFn: () => fetchPostgresAlerts(filters), enabled: Boolean(user), staleTime: 20_000 })
}

export function usePostgresHungerPatterns(filters: PostgresPatternFilters) {
  const { user } = useAuth()
  return useQuery({ queryKey: postgresHealthKeys.patterns(user?.id, filters), queryFn: () => fetchPostgresHungerPatterns(filters), enabled: Boolean(user), staleTime: 20_000 })
}

export function usePostgresNutritionDetails(filters: { startDate: string; endDate: string; timezone: string }, enabled = true) {
  const { user } = useAuth()
  return useQuery<PostgresNutritionDetails>({
    queryKey: postgresHealthKeys.nutritionDetails(user?.id, filters),
    queryFn: () => fetchPostgresNutritionDetails(filters),
    enabled: Boolean(user) && enabled,
    staleTime: 20_000,
  })
}

export function usePostgresWaterIntake(filters: PostgresDateFilters, enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: postgresHealthKeys.waterIntake(user?.id, filters),
    queryFn: () => fetchPostgresWaterIntake(filters),
    enabled: Boolean(user) && enabled,
    staleTime: 20_000,
  })
}

function useHealthMutation<TInput, TOutput>(mutationFn: (input: TInput) => Promise<TOutput>) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  return useMutation({
    mutationFn,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: postgresHealthKeys.all(user?.id) }),
  })
}

export function usePostgresHealthMutations() {
  const exerciseCreate = useHealthMutation(createPostgresExerciseLog)
  const exerciseUpdate = useHealthMutation(({ id, input }: { id: string; input: Partial<PostgresExerciseInput> }) => updatePostgresExerciseLog(id, input))
  const exerciseDelete = useHealthMutation(deletePostgresExerciseLog)
  const metricCreate = useHealthMutation(createPostgresBodyMetric)
  const metricUpdate = useHealthMutation(({ id, input }: { id: string; input: Partial<PostgresBodyMetricInput> }) => updatePostgresBodyMetric(id, input))
  const metricDelete = useHealthMutation(deletePostgresBodyMetric)
  const alertStatus = useHealthMutation(({ id, status }: { id: string; status: 'ACKNOWLEDGED' | 'RESOLVED' }) => updatePostgresAlertStatus(id, status))
  const patternCreate = useHealthMutation(createPostgresHungerPattern)
  const patternUpdate = useHealthMutation(({ id, input }: { id: string; input: Partial<PostgresHungerPatternInput> }) => updatePostgresHungerPattern(id, input))
  const patternDelete = useHealthMutation(deletePostgresHungerPattern)
  const waterCreate = useHealthMutation(createPostgresWaterIntake)
  const waterUpdate = useHealthMutation(({ id, input }: { id: string; input: Partial<PostgresWaterIntakeInput> }) => updatePostgresWaterIntake(id, input))
  const waterDelete = useHealthMutation(deletePostgresWaterIntake)
  return { exerciseCreate, exerciseUpdate, exerciseDelete, metricCreate, metricUpdate, metricDelete, alertStatus, patternCreate, patternUpdate, patternDelete, waterCreate, waterUpdate, waterDelete }
}
