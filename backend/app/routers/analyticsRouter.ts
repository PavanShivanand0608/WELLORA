import { Router } from 'express'
import type { AppConfig } from '../config/env.js'
import { dashboardAnalyticsController, nutritionTrendsController, patternsAnalyticsController, personalizedNutritionController } from '../controllers/analyticsController.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { requireActiveUser } from '../middleware/requireActiveUser.js'
import { requireUser } from '../middleware/requireUser.js'

export function createAnalyticsRouter(config: AppConfig) {
  const router = Router()
  router.use(requireAuth(config), requireActiveUser, requireUser)
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store')
    next()
  })
  router.get('/dashboard', dashboardAnalyticsController)
  router.get('/trends', nutritionTrendsController)
  router.get('/patterns', patternsAnalyticsController)
  router.get('/personalized-nutrition', personalizedNutritionController)
  return router
}
