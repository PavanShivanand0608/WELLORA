import apiClient from './client'

export interface FoodClassPrediction {
  class_index: number
  food_name: string
  confidence_percent: number
}

export interface FoodRecognitionResponse {
  success: true
  prediction: FoodClassPrediction
  topPredictions: FoodClassPrediction[]
  notice: string
}

export async function recognizeFoodImage(file: File): Promise<FoodRecognitionResponse> {
  const { data } = await apiClient.post<FoodRecognitionResponse>('/recognition/predict', file, {
    headers: { 'Content-Type': file.type },
    timeout: 45_000,
  })
  return data
}
