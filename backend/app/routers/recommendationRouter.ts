import { Router } from 'express'
import { z } from 'zod'
import type { AppConfig } from '../config/env.js'
import {
  personalizedMealPlanController,
  recommendationController,
  recommendationFeedbackController,
  recommendationsController,
  refreshRecommendationsController,
  saveRecommendationController,
  savedRecommendationsController,
  unsaveRecommendationController,
  weeklyPersonalizedMealPlanController,
} from '../controllers/recommendationController.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { requireActiveUser } from '../middleware/requireActiveUser.js'
import { requireCsrf } from '../middleware/requireCsrf.js'
import { requireUser } from '../middleware/requireUser.js'
import { validateBody } from '../middleware/validateRequest.js'
import { recommendationFeedbackSchema } from '../validators/settings.js'

const weeklyPlanSchema = z.strictObject({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  offset: z.number().int().min(0).max(1000).optional(),
})

const refreshRecommendationsSchema = z.strictObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  refreshRequestId: z.string().trim().min(1).max(100).optional(),
  previousIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
})

export function createRecommendationRouter(config: AppConfig) {
  const router = Router()
  router.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
  const auth = [requireAuth(config), requireActiveUser, requireUser]
  const csrf = requireCsrf(config)
  router.get('/meal-plan', auth, personalizedMealPlanController)
  router.post('/meal-plan/weekly', auth, csrf, validateBody(weeklyPlanSchema), weeklyPersonalizedMealPlanController)
  router.get('/saved', auth, savedRecommendationsController)
  router.post('/refresh', auth, csrf, validateBody(refreshRecommendationsSchema), refreshRecommendationsController)
  router.get('/', auth, recommendationsController)
  router.get('/:id', auth, recommendationController)
  router.post('/:id/feedback', auth, csrf, validateBody(recommendationFeedbackSchema), recommendationFeedbackController)
  router.post('/:id/save', auth, csrf, saveRecommendationController)
  router.delete('/:id/save', auth, csrf, unsaveRecommendationController)
  return router
}
