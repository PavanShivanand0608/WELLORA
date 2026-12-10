import { Router } from 'express'
import type { AppConfig } from '../config/env.js'
import { createPostgresFoodItemControllers, createPostgresHealthGoalsController, createPostgresHealthTrackingControllers, createPostgresMealControllers } from '../controllers/postgresController.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { requireActiveUser } from '../middleware/requireActiveUser.js'
import { requireCsrf } from '../middleware/requireCsrf.js'
import { requireUser } from '../middleware/requireUser.js'
import { validateBody } from '../middleware/validateRequest.js'
import {
  bodyMetricPatchSchema,
  bodyMetricWriteSchema,
  createFoodItemSchema,
  createPostgresMealSchema,
  exerciseLogPatchSchema,
  exerciseLogWriteSchema,
  healthGoalPatchSchema,
  hungerPatternPatchSchema,
  hungerPatternWriteSchema,
  nutrientAlertStatusSchema,
  updateFoodItemSchema,
  waterIntakePatchSchema,
  waterIntakeWriteSchema,
  mealPlanPatchSchema,
  mealPlanWriteSchema,
} from '../validators/postgres.js'
import { AppError } from '../utils/AppError.js'

export function createPostgresRouter(config: AppConfig): Router {
  const router = Router()
  router.use(requireAuth(config), requireActiveUser, requireUser)
  router.use((_request, response, next) => { response.set('Cache-Control', 'no-store'); next() })
  router.use((_request, _response, next) => {
    if (!config.postgres) {
      next(new AppError(503, 'POSTGRESQL_UNAVAILABLE', 'Relational data is not configured for this environment.'))
      return
    }
    next()
  })

  const csrf = requireCsrf(config)
  const goals = createPostgresHealthGoalsController()
  const foods = createPostgresFoodItemControllers()
  const meals = createPostgresMealControllers()
  const healthTracking = createPostgresHealthTrackingControllers()

  router.get('/health-goals', goals.list)
  router.get('/health-goals/current', goals.current)
  router.put('/health-goals/current', csrf, validateBody(healthGoalPatchSchema), goals.upsert)
  router.delete('/health-goals/current', csrf, goals.remove)

  router.get('/food-items', foods.list)
  router.post('/food-items', csrf, validateBody(createFoodItemSchema), foods.create)
  router.get('/food-items/:id', foods.get)
  router.put('/food-items/:id', csrf, validateBody(updateFoodItemSchema), foods.update)
  router.delete('/food-items/:id', csrf, foods.remove)

  router.get('/meals', meals.list)
  router.post('/meals', csrf, validateBody(createPostgresMealSchema), meals.create)
  router.get('/meals/:id', meals.get)
  router.put('/meals/:id', csrf, validateBody(createPostgresMealSchema), meals.replace)
  router.delete('/meals/:id', csrf, meals.remove)
  router.get('/nutrition-details', healthTracking.nutritionDetails.list)

  router.get('/exercise-logs', healthTracking.exercise.list)
  router.post('/exercise-logs', csrf, validateBody(exerciseLogWriteSchema), healthTracking.exercise.create)
  router.get('/exercise-logs/:id', healthTracking.exercise.get)
  router.put('/exercise-logs/:id', csrf, validateBody(exerciseLogPatchSchema), healthTracking.exercise.update)
  router.delete('/exercise-logs/:id', csrf, healthTracking.exercise.remove)

  router.get('/body-metrics', healthTracking.metrics.list)
  router.post('/body-metrics', csrf, validateBody(bodyMetricWriteSchema), healthTracking.metrics.create)
  router.get('/body-metrics/:id', healthTracking.metrics.get)
  router.put('/body-metrics/:id', csrf, validateBody(bodyMetricPatchSchema), healthTracking.metrics.update)
  router.delete('/body-metrics/:id', csrf, healthTracking.metrics.remove)

  router.get('/water-intake', healthTracking.water.list)
  router.post('/water-intake', csrf, validateBody(waterIntakeWriteSchema), healthTracking.water.create)
  router.get('/water-intake/:id', healthTracking.water.get)
  router.put('/water-intake/:id', csrf, validateBody(waterIntakePatchSchema), healthTracking.water.update)
  router.delete('/water-intake/:id', csrf, healthTracking.water.remove)

  router.get('/meal-plans', healthTracking.mealPlans.list)
  router.post('/meal-plans', csrf, validateBody(mealPlanWriteSchema), healthTracking.mealPlans.create)
  router.get('/meal-plans/:id', healthTracking.mealPlans.get)
  router.put('/meal-plans/:id', csrf, validateBody(mealPlanPatchSchema), healthTracking.mealPlans.update)
  router.delete('/meal-plans/:id', csrf, healthTracking.mealPlans.remove)

  router.get('/nutrient-alerts', healthTracking.alerts.list)
  router.patch('/nutrient-alerts/:id', csrf, validateBody(nutrientAlertStatusSchema), healthTracking.alerts.acknowledge)

  router.get('/hunger-patterns', healthTracking.patterns.list)
  router.post('/hunger-patterns', csrf, validateBody(hungerPatternWriteSchema), healthTracking.patterns.create)
  router.get('/hunger-patterns/:id', healthTracking.patterns.get)
  router.put('/hunger-patterns/:id', csrf, validateBody(hungerPatternPatchSchema), healthTracking.patterns.update)
  router.delete('/hunger-patterns/:id', csrf, healthTracking.patterns.remove)
  return router
}
