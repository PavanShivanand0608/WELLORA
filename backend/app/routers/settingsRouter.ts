import { Router } from 'express'
import type { AppConfig } from '../config/env.js'
import { createSettingsControllers } from '../controllers/settingsController.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { requireActiveUser } from '../middleware/requireActiveUser.js'
import { requireCsrf } from '../middleware/requireCsrf.js'
import { requireUser } from '../middleware/requireUser.js'
import { validateBody } from '../middleware/validateRequest.js'
import { healthAssessmentSchema, updateProfileSchema, updateSettingsSchema } from '../validators/settings.js'

export function createSettingsRouter(config: AppConfig) {
  const router = Router()
  router.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
  const auth = [requireAuth(config), requireActiveUser, requireUser]
  const controllers = createSettingsControllers(config)
  router.get('/settings', auth, controllers.getSettings)
  router.put('/settings', auth, requireCsrf(config), validateBody(updateSettingsSchema), controllers.updateSettings)
  router.get('/settings/health-assessment', auth, controllers.getHealthAssessment)
  router.put('/settings/health-assessment', auth, requireCsrf(config), validateBody(healthAssessmentSchema), controllers.updateHealthAssessment)
  router.get('/profile', auth, controllers.getProfile)
  router.put('/profile', auth, requireCsrf(config), validateBody(updateProfileSchema), controllers.updateProfile)
  return router
}
