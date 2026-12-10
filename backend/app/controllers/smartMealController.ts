import type { RequestHandler } from 'express'
import type { AppConfig } from '../config/env.js'
import { deleteSmartMeal, getSmartMeal, getSmartMealAnalytics, listSmartMeals, saveSmartMeal, updateSmartMeal } from '../repositories/postgres/smartMealsRepository.js'
import { listSmartMealGroupSyncFailures, retrySmartMealGroupSync } from '../repositories/postgres/smartMealGroupOutboxRepository.js'
import { analyzeNutrition } from '../services/nutritionEstimationService.js'
import { ensureAuthenticatedRelationalUser, getAuthenticatedMongoIdentity } from '../services/postgresIdentityService.js'
import { AppError, ValidationAppError } from '../utils/AppError.js'
import { analyzeNutritionSchema, smartMealAnalyticsQuerySchema, smartMealListQuerySchema, smartMealMutationBodySchema, smartMealUpdateSchema, smartMealWriteSchema } from '../validators/smartMeal.js'
import { idempotencyKeySchema } from '../validators/unplannedMeal.js'

function issues(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return error.issues.map((issue) => ({ field: issue.path.map(String).join('.'), message: issue.message }))
}

function authenticatedId(request: Parameters<RequestHandler>[0]) {
  if (!request.auth) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.')
  return request.auth.userId
}

function mealPublicId(value: string | string[] | undefined): string {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw new ValidationAppError([{ field: 'publicId', message: 'Provide a valid meal identifier.' }])
  return value
}

export function createNutritionAnalysisController(config: AppConfig): RequestHandler {
  return async (request, response) => {
    const userId = authenticatedId(request)
    const key = idempotencyKeySchema.safeParse(request.get('Idempotency-Key'))
    if (!key.success) throw new ValidationAppError([{ field: 'Idempotency-Key', message: 'Provide a valid UUID idempotency key.' }])
    const input = analyzeNutritionSchema.safeParse(request.body)
    if (!input.success) throw new ValidationAppError(issues(input.error))
    const identity = await getAuthenticatedMongoIdentity(userId)
    const result = await analyzeNutrition(config, identity, key.data, input.data)
    response.status(200).json(result)
  }
}

export const listSmartMealsController: RequestHandler = async (request, response) => {
  const userId = authenticatedId(request)
  const filters = smartMealListQuerySchema.safeParse(request.query)
  if (!filters.success) throw new ValidationAppError(issues(filters.error))
  const relationalUserId = await ensureAuthenticatedRelationalUser(userId)
  response.status(200).json({ source: 'POSTGRESQL', ...(await listSmartMeals(relationalUserId, filters.data)) })
}

export const saveSmartMealController: RequestHandler = async (request, response) => {
  const userId = authenticatedId(request)
  const key = idempotencyKeySchema.safeParse(request.get('Idempotency-Key'))
  if (!key.success) throw new ValidationAppError([{ field: 'Idempotency-Key', message: 'Provide a valid UUID idempotency key.' }])
  const input = smartMealWriteSchema.safeParse(request.body)
  if (!input.success) throw new ValidationAppError(issues(input.error))
  const identity = await getAuthenticatedMongoIdentity(userId)
  const result = await saveSmartMeal(identity, key.data, input.data)
  response.status(result.replayed ? 200 : 201).json(result)
}

export const getSmartMealController: RequestHandler = async (request, response) => {
  const userId = await ensureAuthenticatedRelationalUser(authenticatedId(request))
  response.status(200).json(await getSmartMeal(userId, mealPublicId(request.params.publicId)))
}

export const updateSmartMealController: RequestHandler = async (request, response) => {
  const userId = authenticatedId(request)
  const publicId = mealPublicId(request.params.publicId)
  const key = idempotencyKeySchema.safeParse(request.get('Idempotency-Key'))
  if (!key.success) throw new ValidationAppError([{ field: 'Idempotency-Key', message: 'Provide a valid UUID idempotency key.' }])
  const input = smartMealUpdateSchema.safeParse(request.body)
  if (!input.success) throw new ValidationAppError(issues(input.error))
  const identity = await getAuthenticatedMongoIdentity(userId)
  const { expectedRevision, ...meal } = input.data
  const result = await updateSmartMeal(identity, publicId, key.data, { ...meal, expectedRevision })
  response.status(200).json(result)
}

export const deleteSmartMealController: RequestHandler = async (request, response) => {
  const userId = authenticatedId(request)
  const publicId = mealPublicId(request.params.publicId)
  const key = idempotencyKeySchema.safeParse(request.get('Idempotency-Key'))
  if (!key.success) throw new ValidationAppError([{ field: 'Idempotency-Key', message: 'Provide a valid UUID idempotency key.' }])
  const input = smartMealMutationBodySchema.safeParse(request.body)
  if (!input.success) throw new ValidationAppError(issues(input.error))
  const identity = await getAuthenticatedMongoIdentity(userId)
  response.status(200).json(await deleteSmartMeal(identity, publicId, key.data, input.data.expectedRevision))
}

export const retrySmartMealSyncController: RequestHandler = async (request, response) => {
  const userId = await ensureAuthenticatedRelationalUser(authenticatedId(request))
  const publicId = mealPublicId(request.params.publicId)
  const queued = await retrySmartMealGroupSync(userId, publicId)
  if (!queued) throw new AppError(409, 'SMART_MEAL_SYNC_NOT_RETRYABLE', 'This meal does not have a failed group synchronization to retry.')
  response.status(202).json({ publicId, syncStatus: 'PENDING' })
}

export const listSmartMealSyncFailuresController: RequestHandler = async (request, response) => {
  const userId = await ensureAuthenticatedRelationalUser(authenticatedId(request))
  response.status(200).json({ source: 'POSTGRESQL_GROUP_OUTBOX', failures: await listSmartMealGroupSyncFailures(userId) })
}

export const smartMealAnalyticsController: RequestHandler = async (request, response) => {
  const query = smartMealAnalyticsQuerySchema.safeParse(request.query)
  if (!query.success) throw new ValidationAppError(issues(query.error))
  const userId = await ensureAuthenticatedRelationalUser(authenticatedId(request))
  response.status(200).json(await getSmartMealAnalytics(userId, query.data))
}
