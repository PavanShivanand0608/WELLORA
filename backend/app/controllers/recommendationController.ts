import type { RequestHandler } from 'express'
import type { AppConfig } from '../config/env.js'
import {
  getRecommendation,
  getRecommendations,
  getSavedRecommendations,
  isRecommendationId,
  saveRecommendation,
  unsaveRecommendation,
  updateRecommendationFeedback,
} from '../services/recommendationService.js'
import { generateWeeklyPersonalizedPlan, getPersonalizedMealPlan } from '../services/personalizedMealPlanService.js'
import { AppError } from '../utils/AppError.js'

function getUserId(request: { auth?: { userId: string } }) {
  if (!request.auth) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.')
  return request.auth.userId
}

function getRecommendationId(id: string) {
  if (!isRecommendationId(id)) throw new AppError(400, 'INVALID_RECOMMENDATION_ID', 'Recommendation ID is invalid.')
  return id
}

function routeId(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
}

function postgresGoalsEnabled(request: Parameters<RequestHandler>[0]): boolean {
  const config = request.app.locals.config as AppConfig | undefined
  return Boolean(config?.postgres)
}

function parsePreviousIdsQuery(raw: unknown): string[] | undefined {
  if (typeof raw !== 'string') return undefined
  const items = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item.length <= 120)
    .slice(0, 50)
  return items.length > 0 ? items : undefined
}

export const recommendationsController: RequestHandler = async (request, response) => {
  const config = request.app.locals.config as AppConfig | undefined
  const refresh = request.query.refresh === 'true'
  const refreshRequestId = typeof request.query.refreshId === 'string' ? request.query.refreshId.trim().slice(0, 100) : undefined
  const date = typeof request.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(request.query.date) ? request.query.date : undefined
  const previousIds = parsePreviousIdsQuery(request.query.previousIds)
  response.status(200).json({
    plan: await getRecommendations(getUserId(request), postgresGoalsEnabled(request), config, {
      refresh,
      refreshRequestId,
      previousIds,
      date,
    }),
  })
}

export const refreshRecommendationsController: RequestHandler = async (request, response) => {
  const config = request.app.locals.config as AppConfig | undefined
  const body = (request.body ?? {}) as { date?: string; refreshRequestId?: string; previousIds?: string[] }
  response.status(200).json({
    plan: await getRecommendations(getUserId(request), postgresGoalsEnabled(request), config, {
      refresh: true,
      refreshRequestId: body.refreshRequestId,
      previousIds: body.previousIds,
      date: body.date,
    }),
  })
}

export const recommendationController: RequestHandler = async (request, response) => {
  response.status(200).json({ recommendation: await getRecommendation(getUserId(request), getRecommendationId(routeId(request.params.id)), postgresGoalsEnabled(request)) })
}

export const recommendationFeedbackController: RequestHandler = async (request, response) => {
  response.status(200).json({ recommendation: await updateRecommendationFeedback(getUserId(request), getRecommendationId(routeId(request.params.id)), request.body, postgresGoalsEnabled(request)) })
}

export const savedRecommendationsController: RequestHandler = async (request, response) => {
  response.status(200).json({ recommendations: await getSavedRecommendations(getUserId(request)) })
}

export const saveRecommendationController: RequestHandler = async (request, response) => {
  response.status(200).json({ recommendation: await saveRecommendation(getUserId(request), getRecommendationId(routeId(request.params.id)), postgresGoalsEnabled(request)) })
}

export const unsaveRecommendationController: RequestHandler = async (request, response) => {
  response.status(200).json(await unsaveRecommendation(getUserId(request), getRecommendationId(routeId(request.params.id))))
}

export const personalizedMealPlanController: RequestHandler = async (request, response) => {
  response.status(200).json(await getPersonalizedMealPlan(getUserId(request), postgresGoalsEnabled(request)))
}

export const weeklyPersonalizedMealPlanController: RequestHandler = async (request, response) => {
  const { startDate, offset } = (request.body ?? {}) as { startDate?: string; offset?: number }
  response.status(200).json(await generateWeeklyPersonalizedPlan(getUserId(request), postgresGoalsEnabled(request), { startDate, offset }))
}
