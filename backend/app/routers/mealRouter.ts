import { Router } from 'express'
import type { AppConfig } from '../config/env.js'
import { createMealController, deleteMealController, getMealController, listMealsController, mealSummaryController, replaceMealController } from '../controllers/mealController.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { requireActiveUser } from '../middleware/requireActiveUser.js'
import { requireCsrf } from '../middleware/requireCsrf.js'
import { requireUser } from '../middleware/requireUser.js'
import { validateBody } from '../middleware/validateRequest.js'
import { createMealSchema, replaceMealSchema } from '../validators/meal.js'
import { createUnplannedMealController, listHybridUnplannedMealsController } from '../controllers/unplannedMealController.js'
import rateLimit from 'express-rate-limit'
import { createNutritionAnalysisController, deleteSmartMealController, getSmartMealController, listSmartMealSyncFailuresController, listSmartMealsController, retrySmartMealSyncController, saveSmartMealController, smartMealAnalyticsController, updateSmartMealController } from '../controllers/smartMealController.js'
import { validateBody as validateSmartBody } from '../middleware/validateRequest.js'
import { analyzeNutritionSchema, smartMealMutationBodySchema, smartMealUpdateSchema, smartMealWriteSchema } from '../validators/smartMeal.js'
import { AppError } from '../utils/AppError.js'

export function createMealRouter(config: AppConfig): Router {
  const router = Router()
  const nutritionLimit = rateLimit({
    windowMs: config.nutritionAnalysisRateLimitWindowMs,
    limit: config.nutritionAnalysisRateLimitMax,
    keyGenerator: (request) => request.auth?.userId ?? 'anonymous',
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (request, response) => response.status(429).json({
      error: { code: 'NUTRITION_ANALYSIS_RATE_LIMITED', message: 'Too many nutrition-analysis requests. Please try later.', requestId: request.id },
    }),
  })
  router.use(requireAuth(config), requireActiveUser, requireUser)
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store')
    next()
  })
  router.get('/summary', mealSummaryController)
  router.post('/analyze-nutrition', requireCsrf(config), validateSmartBody(analyzeNutritionSchema), nutritionLimit, (request, response, next) => {
    if (!config.postgres) { next(new AppError(503, 'POSTGRESQL_UNAVAILABLE', 'Nutrition analysis is not available because relational storage is not configured.')); return }
    next()
  }, createNutritionAnalysisController(config))
  router.get('/smart', listSmartMealsController)
  router.post('/smart', requireCsrf(config), validateSmartBody(smartMealWriteSchema), (request, response, next) => {
    if (!config.postgres) { next(new AppError(503, 'POSTGRESQL_UNAVAILABLE', 'Relational meal storage is not configured for this environment.')); return }
    next()
  }, saveSmartMealController)
  router.get('/smart/analytics', smartMealAnalyticsController)
  router.get('/smart/sync-failures', listSmartMealSyncFailuresController)
  router.get('/smart/:publicId', getSmartMealController)
  router.put('/smart/:publicId', requireCsrf(config), validateSmartBody(smartMealUpdateSchema), (request, response, next) => {
    if (!config.postgres) { next(new AppError(503, 'POSTGRESQL_UNAVAILABLE', 'Relational meal storage is not configured for this environment.')); return }
    next()
  }, updateSmartMealController)
  router.delete('/smart/:publicId', requireCsrf(config), validateSmartBody(smartMealMutationBodySchema), (request, response, next) => {
    if (!config.postgres) { next(new AppError(503, 'POSTGRESQL_UNAVAILABLE', 'Relational meal storage is not configured for this environment.')); return }
    next()
  }, deleteSmartMealController)
  router.post('/smart/:publicId/retry-sync', requireCsrf(config), retrySmartMealSyncController)
  router.get('/unplanned', listHybridUnplannedMealsController)
  router.post('/unplanned', requireCsrf(config), createUnplannedMealController)
  router.get('/', listMealsController)
  router.post('/', requireCsrf(config), validateBody(createMealSchema), createMealController)
  router.get('/:id', getMealController)
  router.put('/:id', requireCsrf(config), validateBody(replaceMealSchema), replaceMealController)
  router.delete('/:id', requireCsrf(config), deleteMealController)
  return router
}
