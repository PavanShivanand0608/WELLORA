import type { RequestHandler } from 'express'
import type { AppConfig } from '../config/env.js'
import type { z } from 'zod'
import { getDashboardAnalytics, getNutritionTrends, getPatternsAnalytics } from '../services/analyticsService.js'
import { getPersonalizedNutritionReport } from '../services/personalizedNutritionTrackingService.js'
import { AppError, ValidationAppError } from '../utils/AppError.js'
import { dashboardAnalyticsQuerySchema, nutritionTrendsQuerySchema, patternsAnalyticsQuerySchema, personalizedNutritionQuerySchema } from '../validators/analytics.js'

function getUserId(request: { auth?: { userId: string } }): string {
  if (!request.auth) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.')
  return request.auth.userId
}

function parseQuery<T>(schema: z.ZodType<T>, query: unknown): T {
  const result = schema.safeParse(query)
  if (!result.success) throw new ValidationAppError(result.error.issues.map((issue) => ({ field: issue.path.map(String).join('.'), message: issue.message })))
  return result.data
}

export const dashboardAnalyticsController: RequestHandler = async (request, response) => {
  const query = parseQuery(dashboardAnalyticsQuerySchema, request.query)
  const config = request.app.locals.config as AppConfig | undefined
  const result = await getDashboardAnalytics(getUserId(request), query.date, query.timezone, Boolean(config?.postgres))
  response.status(200).json(result)
}

export const nutritionTrendsController: RequestHandler = async (request, response) => {
  const query = parseQuery(nutritionTrendsQuerySchema, request.query)
  const config = request.app.locals.config as AppConfig | undefined
  response.status(200).json(await getNutritionTrends(getUserId(request), query, Boolean(config?.postgres)))
}

export const patternsAnalyticsController: RequestHandler = async (request, response) => {
  const query = parseQuery(patternsAnalyticsQuerySchema, request.query)
  const config = request.app.locals.config as AppConfig | undefined
  response.status(200).json(await getPatternsAnalytics(getUserId(request), query, Boolean(config?.postgres)))
}

export const personalizedNutritionController: RequestHandler = async (request, response) => {
  const query = parseQuery(personalizedNutritionQuerySchema, request.query)
  const config = request.app.locals.config as AppConfig | undefined
  response.status(200).json(await getPersonalizedNutritionReport(getUserId(request), {
    date: query.date,
    rangeDays: query.rangeDays,
    postgresEnabled: Boolean(config?.postgres),
  }))
}
