import type { Request, RequestHandler } from 'express'
import { deleteFoodItem, getFoodItem, listFoodItems, createFoodItem, updateFoodItem } from '../repositories/postgres/foodItemsRepository.js'
import { deleteCurrentHealthGoal, getCurrentHealthGoal, listHealthGoals, upsertCurrentHealthGoal } from '../repositories/postgres/healthGoalsRepository.js'
import { createPostgresMeal, deletePostgresMeal, getPostgresMeal, listPostgresMeals, replacePostgresMeal } from '../repositories/postgres/mealLogsRepository.js'
import { createExerciseLog, deleteExerciseLog, getExerciseLog, listExerciseLogs, updateExerciseLog } from '../repositories/postgres/exerciseLogsRepository.js'
import { createBodyMetric, deleteBodyMetric, getBodyMetric, listBodyMetrics, updateBodyMetric } from '../repositories/postgres/bodyMetricsRepository.js'
import { listNutrientAlerts, updateNutrientAlertStatus } from '../repositories/postgres/nutrientAlertsRepository.js'
import { createHungerPattern, deleteHungerPattern, getHungerPattern, listHungerPatterns, updateHungerPattern } from '../repositories/postgres/hungerPatternsRepository.js'
import { getPostgresNutritionDetails } from '../repositories/postgres/nutritionDetailsRepository.js'
import { createWaterIntake, deleteWaterIntake, getWaterIntake, listWaterIntake, updateWaterIntake } from '../repositories/postgres/waterIntakeRepository.js'
import { createMealPlan, deleteMealPlan, getMealPlan, listMealPlans, updateMealPlan } from '../repositories/postgres/mealPlansRepository.js'
import { ensureAuthenticatedRelationalUser, getAuthenticatedMongoIdentity } from '../services/postgresIdentityService.js'
import { AppError, ValidationAppError } from '../utils/AppError.js'
import {
  foodItemQuerySchema,
  healthGoalPatchSchema,
  postgresMealQuerySchema,
  exerciseLogWriteSchema,
  exerciseLogPatchSchema,
  exerciseLogQuerySchema,
  bodyMetricWriteSchema,
  bodyMetricPatchSchema,
  bodyMetricQuerySchema,
  nutrientAlertQuerySchema,
  nutrientAlertStatusSchema,
  hungerPatternWriteSchema,
  hungerPatternPatchSchema,
  hungerPatternQuerySchema,
  nutritionDetailsQuerySchema,
  waterIntakeQuerySchema,
  mealPlanQuerySchema,
  type CreateFoodItemInput,
  type CreatePostgresMealInput,
  type HealthGoalPatchInput,
  type PostgresMealQuery,
  type UpdateFoodItemInput,
  type ExerciseLogWriteInput,
  type ExerciseLogPatchInput,
  type ExerciseLogQuery,
  type BodyMetricWriteInput,
  type BodyMetricPatchInput,
  type BodyMetricQuery,
  type NutrientAlertQuery,
  type HungerPatternWriteInput,
  type HungerPatternPatchInput,
  type HungerPatternQuery,
  type NutritionDetailsQuery,
  type WaterIntakePatchInput,
  type WaterIntakeQuery,
  type WaterIntakeWriteInput,
  type MealPlanPatchInput,
  type MealPlanQuery,
  type MealPlanWriteInput,
} from '../validators/postgres.js'

function authenticatedMongoId(request: Pick<Request, 'auth'>): string {
  if (!request.auth) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.')
  return request.auth.userId
}

function parseQuery<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } }, query: unknown): T {
  const result = schema.safeParse(query)
  if (!result.success) throw new ValidationAppError(result.error.issues.map((issue) => ({ field: issue.path.map(String).join('.'), message: issue.message })))
  return result.data
}

function positiveId(value: string, kind: 'food' | 'meal' | 'exercise' | 'metric' | 'alert' | 'pattern'): string {
  if (!/^[1-9]\d*$/.test(value)) {
    const label = { food: 'Food item', meal: 'Meal', exercise: 'Exercise record', metric: 'Body measurement', alert: 'Nutrient alert', pattern: 'Hunger pattern' }[kind]
    throw new AppError(400, `INVALID_${kind.toUpperCase()}_ID`, `${label} ID is invalid.`)
  }
  return value
}

function publicUuid(value: string, kind: 'water' | 'meal plan' = 'water'): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError(400, kind === 'water' ? 'INVALID_WATER_LOG_ID' : 'INVALID_MEAL_PLAN_ID', `${kind === 'water' ? 'Water-intake record' : 'Planned meal'} ID is invalid.`)
  }
  return value.toLowerCase()
}

function publicHealthGoal<T extends { goalId: string }>(goal: T) {
  const { goalId: _internalId, ...publicFields } = goal
  return publicFields
}

export function createPostgresHealthGoalsController() {
  return {
    list: (async (request, response) => {
      const userId = await ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
      response.status(200).json({ source: 'POSTGRESQL', healthGoals: (await listHealthGoals(userId)).map(publicHealthGoal) })
    }) as RequestHandler,
    current: (async (request, response) => {
      const userId = await ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
      const goal = await getCurrentHealthGoal(userId)
      response.status(200).json({ source: 'POSTGRESQL', goal: goal ? publicHealthGoal(goal) : null })
    }) as RequestHandler,
    upsert: (async (request, response) => {
      const input = request.body as HealthGoalPatchInput
      const userId = await ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
      response.status(200).json({ source: 'POSTGRESQL', goal: publicHealthGoal(await upsertCurrentHealthGoal(userId, input)) })
    }) as RequestHandler<unknown, unknown, HealthGoalPatchInput>,
    remove: (async (request, response) => {
      const userId = await ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
      const deleted = await deleteCurrentHealthGoal(userId)
      response.status(200).json({ source: 'POSTGRESQL', deleted })
    }) as RequestHandler,
  }
}

export function createPostgresFoodItemControllers() {
  return {
    list: (async (request, response) => {
      const filters = parseQuery(foodItemQuerySchema, request.query)
      const ownerUserId = await ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
      response.status(200).json({ source: 'POSTGRESQL', ...(await listFoodItems(ownerUserId, filters)) })
    }) as RequestHandler,
    get: (async (request, response) => {
      const ownerUserId = await ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
      response.status(200).json({ source: 'POSTGRESQL', foodItem: await getFoodItem(positiveId(request.params.id!, 'food'), ownerUserId) })
    }) as RequestHandler<{ id: string }>,
    create: (async (request, response) => {
      const ownerUserId = await ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
      response.status(201).json({ source: 'POSTGRESQL', foodItem: await createFoodItem(request.body as CreateFoodItemInput, ownerUserId) })
    }) as RequestHandler<unknown, unknown, CreateFoodItemInput>,
    update: (async (request, response) => {
      const ownerUserId = await ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
      response.status(200).json({ source: 'POSTGRESQL', foodItem: await updateFoodItem(positiveId(request.params.id!, 'food'), ownerUserId, request.body as UpdateFoodItemInput) })
    }) as RequestHandler<{ id: string }, unknown, UpdateFoodItemInput>,
    remove: (async (request, response) => {
      const ownerUserId = await ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
      await deleteFoodItem(positiveId(request.params.id!, 'food'), ownerUserId)
      response.status(200).json({ source: 'POSTGRESQL', message: 'Food item deleted.' })
    }) as RequestHandler<{ id: string }>,
  }
}

export function createPostgresMealControllers() {
  const identity = (request: Pick<Request, 'auth'>) => getAuthenticatedMongoIdentity(authenticatedMongoId(request))
  return {
    list: (async (request, response) => {
      const filters = parseQuery<PostgresMealQuery>(postgresMealQuerySchema, request.query)
      response.status(200).json({ source: 'POSTGRESQL', ...(await listPostgresMeals(await identity(request), filters)) })
    }) as RequestHandler,
    get: (async (request, response) => {
      response.status(200).json({ source: 'POSTGRESQL', meal: await getPostgresMeal(await identity(request), positiveId(request.params.id!, 'meal')) })
    }) as RequestHandler<{ id: string }>,
    create: (async (request, response) => {
      response.status(201).json({ source: 'POSTGRESQL', meal: await createPostgresMeal(await identity(request), request.body as CreatePostgresMealInput) })
    }) as RequestHandler<unknown, unknown, CreatePostgresMealInput>,
    replace: (async (request, response) => {
      response.status(200).json({ source: 'POSTGRESQL', meal: await replacePostgresMeal(await identity(request), positiveId(request.params.id!, 'meal'), request.body as CreatePostgresMealInput) })
    }) as RequestHandler<{ id: string }, unknown, CreatePostgresMealInput>,
    remove: (async (request, response) => {
      await deletePostgresMeal(await identity(request), positiveId(request.params.id!, 'meal'))
      response.status(200).json({ source: 'POSTGRESQL', message: 'Meal deleted.' })
    }) as RequestHandler<{ id: string }>,
  }
}

export function createPostgresHealthTrackingControllers() {
  const identity = (request: Pick<Request, 'auth'>) => ensureAuthenticatedRelationalUser(authenticatedMongoId(request))
  return {
    exercise: {
      list: (async (request, response) => {
        const filters = parseQuery<ExerciseLogQuery>(exerciseLogQuerySchema, request.query)
        response.status(200).json({ source: 'POSTGRESQL', ...(await listExerciseLogs(await identity(request), filters)) })
      }) as RequestHandler,
      get: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', exerciseLog: await getExerciseLog(await identity(request), positiveId(request.params.id!, 'exercise')),
      })) as RequestHandler<{ id: string }>,
      create: (async (request, response) => response.status(201).json({
        source: 'POSTGRESQL', exerciseLog: await createExerciseLog(await identity(request), request.body as ExerciseLogWriteInput),
      })) as RequestHandler<unknown, unknown, ExerciseLogWriteInput>,
      update: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', exerciseLog: await updateExerciseLog(await identity(request), positiveId(request.params.id!, 'exercise'), request.body as ExerciseLogPatchInput),
      })) as RequestHandler<{ id: string }, unknown, ExerciseLogPatchInput>,
      remove: (async (request, response) => {
        await deleteExerciseLog(await identity(request), positiveId(request.params.id!, 'exercise'))
        response.status(200).json({ source: 'POSTGRESQL', message: 'Exercise record deleted.' })
      }) as RequestHandler<{ id: string }>,
    },
    metrics: {
      list: (async (request, response) => {
        const filters = parseQuery<BodyMetricQuery>(bodyMetricQuerySchema, request.query)
        response.status(200).json({ source: 'POSTGRESQL', ...(await listBodyMetrics(await identity(request), filters)) })
      }) as RequestHandler,
      get: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', bodyMetric: await getBodyMetric(await identity(request), positiveId(request.params.id!, 'metric')),
      })) as RequestHandler<{ id: string }>,
      create: (async (request, response) => response.status(201).json({
        source: 'POSTGRESQL', bodyMetric: await createBodyMetric(await identity(request), request.body as BodyMetricWriteInput),
      })) as RequestHandler<unknown, unknown, BodyMetricWriteInput>,
      update: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', bodyMetric: await updateBodyMetric(await identity(request), positiveId(request.params.id!, 'metric'), request.body as BodyMetricPatchInput),
      })) as RequestHandler<{ id: string }, unknown, BodyMetricPatchInput>,
      remove: (async (request, response) => {
        await deleteBodyMetric(await identity(request), positiveId(request.params.id!, 'metric'))
        response.status(200).json({ source: 'POSTGRESQL', message: 'Body measurement deleted.' })
      }) as RequestHandler<{ id: string }>,
    },
    water: {
      list: (async (request, response) => {
        const filters = parseQuery<WaterIntakeQuery>(waterIntakeQuerySchema, request.query)
        response.status(200).json({ source: 'POSTGRESQL', ...(await listWaterIntake(await identity(request), filters)) })
      }) as RequestHandler,
      get: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', waterLog: await getWaterIntake(await identity(request), publicUuid(request.params.id!)),
      })) as RequestHandler<{ id: string }>,
      create: (async (request, response) => response.status(201).json({
        source: 'POSTGRESQL', waterLog: await createWaterIntake(await identity(request), request.body as WaterIntakeWriteInput),
      })) as RequestHandler<unknown, unknown, WaterIntakeWriteInput>,
      update: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', waterLog: await updateWaterIntake(await identity(request), publicUuid(request.params.id!), request.body as WaterIntakePatchInput),
      })) as RequestHandler<{ id: string }, unknown, WaterIntakePatchInput>,
      remove: (async (request, response) => {
        await deleteWaterIntake(await identity(request), publicUuid(request.params.id!))
        response.status(200).json({ source: 'POSTGRESQL', message: 'Water-intake record deleted.' })
      }) as RequestHandler<{ id: string }>,
    },
    alerts: {
      list: (async (request, response) => {
        const filters = parseQuery<NutrientAlertQuery>(nutrientAlertQuerySchema, request.query)
        const result = await listNutrientAlerts(await identity(request), filters)
        response.status(200).json({
          source: 'POSTGRESQL',
          alerts: result.alerts.map((alert) => ({
            ...alert,
            explanation: `The recorded ${alert.windowDays}-day average was ${alert.severity === 'LOW' ? 'below' : 'above'} the configured goal (${alert.averageValue} compared with ${alert.targetValue}). This is a recorded-value comparison, not a health diagnosis.`,
          })),
          pagination: result.pagination,
        })
      }) as RequestHandler,
      acknowledge: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', alert: await updateNutrientAlertStatus(await identity(request), positiveId(request.params.id!, 'alert'), (request.body as { status: 'ACKNOWLEDGED' | 'RESOLVED' }).status),
      })) as RequestHandler<{ id: string }, unknown, { status: 'ACKNOWLEDGED' | 'RESOLVED' }>,
    },
    patterns: {
      list: (async (request, response) => {
        const filters = parseQuery<HungerPatternQuery>(hungerPatternQuerySchema, request.query)
        response.status(200).json({ source: 'POSTGRESQL', ...(await listHungerPatterns(await identity(request), filters)) })
      }) as RequestHandler,
      get: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', pattern: await getHungerPattern(await identity(request), positiveId(request.params.id!, 'pattern')),
      })) as RequestHandler<{ id: string }>,
      create: (async (request, response) => response.status(201).json({
        source: 'POSTGRESQL', pattern: await createHungerPattern(await identity(request), request.body as HungerPatternWriteInput),
      })) as RequestHandler<unknown, unknown, HungerPatternWriteInput>,
      update: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', pattern: await updateHungerPattern(await identity(request), positiveId(request.params.id!, 'pattern'), request.body as HungerPatternPatchInput),
      })) as RequestHandler<{ id: string }, unknown, HungerPatternPatchInput>,
      remove: (async (request, response) => {
        await deleteHungerPattern(await identity(request), positiveId(request.params.id!, 'pattern'))
        response.status(200).json({ source: 'POSTGRESQL', message: 'Hunger pattern record deleted.' })
      }) as RequestHandler<{ id: string }>,
    },
    nutritionDetails: {
      list: (async (request, response) => {
        const filters = parseQuery<NutritionDetailsQuery>(nutritionDetailsQuerySchema, request.query)
        const userId = await identity(request)
        response.status(200).json(await getPostgresNutritionDetails(userId, filters))
      }) as RequestHandler,
    },
    mealPlans: {
      list: (async (request, response) => {
        const filters = parseQuery<MealPlanQuery>(mealPlanQuerySchema, request.query)
        response.status(200).json({ source: 'POSTGRESQL', ...(await listMealPlans(await identity(request), filters)) })
      }) as RequestHandler,
      get: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', mealPlan: await getMealPlan(await identity(request), publicUuid(request.params.id!, 'meal plan')),
      })) as RequestHandler<{ id: string }>,
      create: (async (request, response) => response.status(201).json({
        source: 'POSTGRESQL', mealPlan: await createMealPlan(await identity(request), request.body as MealPlanWriteInput),
      })) as RequestHandler<unknown, unknown, MealPlanWriteInput>,
      update: (async (request, response) => response.status(200).json({
        source: 'POSTGRESQL', mealPlan: await updateMealPlan(await identity(request), publicUuid(request.params.id!, 'meal plan'), request.body as MealPlanPatchInput),
      })) as RequestHandler<{ id: string }, unknown, MealPlanPatchInput>,
      remove: (async (request, response) => {
        await deleteMealPlan(await identity(request), publicUuid(request.params.id!, 'meal plan'))
        response.status(200).json({ source: 'POSTGRESQL', message: 'Planned meal deleted.' })
      }) as RequestHandler<{ id: string }>,
    },
  }
}
