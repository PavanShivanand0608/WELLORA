import type { RequestHandler } from 'express'
import { ensureAuthenticatedRelationalUser, getAuthenticatedMongoIdentity } from '../services/postgresIdentityService.js'
import { listHybridUnplannedMeals } from '../repositories/postgres/unplannedMealsRepository.js'
import { createHybridUnplannedMeal } from '../services/unplannedMealService.js'
import { AppError, ValidationAppError } from '../utils/AppError.js'
import { createUnplannedMealSchema, hybridUnplannedMealListQuerySchema, idempotencyKeySchema } from '../validators/unplannedMeal.js'

export const listHybridUnplannedMealsController: RequestHandler = async (request, response) => {
  if (!request.auth) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.')
  const parsed = hybridUnplannedMealListQuerySchema.safeParse(request.query)
  if (!parsed.success) {
    throw new ValidationAppError(parsed.error.issues.map((issue) => ({
      field: issue.path.map(String).join('.'),
      message: issue.message,
    })))
  }
  const relationalUserId = await ensureAuthenticatedRelationalUser(request.auth.userId)
  response.status(200).json({
    source: 'HYBRID',
    ...(await listHybridUnplannedMeals(relationalUserId, parsed.data)),
  })
}

export const createUnplannedMealController: RequestHandler = async (request, response) => {
  if (!request.auth) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.')

  const parsedKey = idempotencyKeySchema.safeParse(request.get('Idempotency-Key'))
  if (!parsedKey.success) {
    throw new ValidationAppError([{ field: 'Idempotency-Key', message: 'Provide a valid UUID idempotency key.' }])
  }

  const parsedBody = createUnplannedMealSchema.safeParse(request.body)
  if (!parsedBody.success) {
    throw new ValidationAppError(parsedBody.error.issues.map((issue) => ({
      field: issue.path.map(String).join('.'),
      message: issue.message,
    })))
  }

  const identity = await getAuthenticatedMongoIdentity(request.auth.userId)
  const result = await createHybridUnplannedMeal(identity, parsedKey.data, parsedBody.data)
  const body = {
    meal: result.meal,
    syncStatus: result.meal.syncStatus,
    ...(result.meal.syncStatus === 'PENDING' ? { code: 'SYNC_PENDING' } : {}),
    ...(result.meal.syncStatus === 'FAILED' ? { code: 'SYNC_REPAIR_REQUIRED' } : {}),
  }

  if (result.meal.syncStatus !== 'READY') {
    response.status(202).json(body)
    return
  }
  response.status(result.replayed ? 200 : 201).json(body)
}
