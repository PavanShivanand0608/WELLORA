import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import type { AppConfig } from '../config/env.js'
import { createAdminControllers } from '../controllers/adminController.js'
import { requireAdmin } from '../middleware/requireAdmin.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { requireCsrf } from '../middleware/requireCsrf.js'

export function createAdminRouter(config: AppConfig): Router {
  const router = Router()
  router.use(requireAuth(config), requireAdmin)
  router.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
  const controllers = createAdminControllers(config)
  const csrf = requireCsrf(config)
  const adminWriteLimit = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (request, response) => response.status(429).json({
      error: { code: 'ADMIN_RATE_LIMITED', message: 'Too many administrative changes. Try again shortly.' },
      requestId: request.id,
    }),
  })

  router.get('/dashboard', controllers.dashboard)
  router.get('/users', controllers.users)
  router.get('/users/:id', controllers.user)
  router.patch('/users/:id/role', adminWriteLimit, csrf, controllers.userRole)
  router.patch('/users/:id/status', adminWriteLimit, csrf, controllers.userStatus)
  router.delete('/users/:id', adminWriteLimit, csrf, controllers.deleteUser)
  router.get('/food-items', controllers.foodItems)
  router.post('/food-items', adminWriteLimit, csrf, controllers.createFoodItem)
  router.patch('/food-items/:id', adminWriteLimit, csrf, controllers.updateFoodItem)
  router.delete('/food-items/:id', adminWriteLimit, csrf, controllers.deleteFoodItem)
  router.get('/system/health', controllers.systemHealth)
  router.get('/activity-logs', controllers.activity)
  return router
}
