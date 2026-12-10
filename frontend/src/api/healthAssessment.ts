import apiClient from './client'
import type { HealthAssessmentInput, HealthAssessmentResponse } from '../types/healthAssessment'

export async function fetchHealthAssessment(): Promise<HealthAssessmentResponse> {
  const { data } = await apiClient.get<{ assessment: HealthAssessmentResponse }>('/settings/health-assessment')
  return data.assessment
}

export async function saveHealthAssessment(input: HealthAssessmentInput): Promise<HealthAssessmentResponse> {
  const { data } = await apiClient.put<{ assessment: HealthAssessmentResponse }>('/settings/health-assessment', input)
  return data.assessment
}

export async function saveMaintenanceGoal(calories: number): Promise<void> {
  await apiClient.put('/postgres/health-goals/current', { goalType: 'MAINTAIN', dailyCalories: calories })
}
