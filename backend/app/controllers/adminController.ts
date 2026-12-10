import type { Request, RequestHandler } from 'express'
import type { AppConfig } from '../config/env.js'
import { createAdminFoodItem, deleteAdminFoodItem, getAdminFoodItem, listAdminFoodItems, updateAdminFoodItem } from '../repositories/postgres/adminFoodItemsRepository.js'
import {
  changeAdminUserRole,
  changeAdminUserStatus,
  createAdminActivity,
  deleteAdminUser,
  getAdminDashboard,
  getAdminSystemHealth,
  getAdminUser,
  listAdminActivity,
  listAdminUsers,
  requireValidObjectId,
} from '../services/adminService.js'
import { AppError, ValidationAppError } from '../utils/AppError.js'
import { createFoodItemSchema, updateFoodItemSchema, type CreateFoodItemInput, type UpdateFoodItemInput } from '../validators/postgres.js'
import {
  adminDeleteUserSchema,
  adminFoodIdSchema,
  adminFoodListQuerySchema,
  adminRoleSchema,
  adminStatusSchema,
  adminUserIdSchema,
  adminUserListQuerySchema,
} from '../validators/admin.js'

function authenticatedAdminId(request: Pick<Request, 'auth'>): string {
  if (!request.auth) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.')
  return request.auth.userId
}

function parse<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } }, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new ValidationAppError(result.error.issues.map((issue) => ({ field: issue.path.map(String).join('.'), message: issue.message })))
  return result.data
}

function objectIdParam(value: string) {
  const { id } = parse(adminUserIdSchema, { id: value })
  requireValidObjectId(id)
  return id
}

function publicFoodIdParam(value: string) {
  return parse(adminFoodIdSchema, { id: value }).id
}

function requirePostgres(config: AppConfig): void {
  if (!config.postgres) throw new AppError(503, 'POSTGRESQL_UNAVAILABLE', 'The relational food catalog is not configured for this environment.')
}

export function createAdminControllers(config: AppConfig) {
  return {
    dashboard: (async (request, response) => {
      const dashboard = await getAdminDashboard(config)
      await createAdminActivity(authenticatedAdminId(request), 'dashboard.viewed', 'dashboard', 'overview')
      response.status(200).json({ dashboard })
    }) as RequestHandler,
    users: (async (request, response) => {
      const filters = parse(adminUserListQuerySchema, request.query)
      const result = await listAdminUsers(filters)
      await createAdminActivity(
        authenticatedAdminId(request),
        filters.search ? 'user.search_performed' : 'user.list_viewed',
        'user_collection',
        'users',
        {
          page: filters.page,
          limit: filters.limit,
          resultCount: result.users.length,
          searchTermProvided: Boolean(filters.search),
          ...(filters.role ? { roleFilter: filters.role } : {}),
          ...(filters.status ? { statusFilter: filters.status } : {}),
        },
      )
      response.status(200).json(result)
    }) as RequestHandler,
    user: (async (request, response) => {
      const id = objectIdParam(request.params.id!)
      const user = await getAdminUser(id)
      await createAdminActivity(authenticatedAdminId(request), 'user.viewed', 'user', id)
      response.status(200).json({ user })
    }) as RequestHandler<{ id: string }>,
    userRole: (async (request, response) => {
      const id = objectIdParam(request.params.id!)
      const { role } = parse(adminRoleSchema, request.body)
      response.status(200).json({ user: await changeAdminUserRole(authenticatedAdminId(request), id, role) })
    }) as RequestHandler<{ id: string }, unknown, { role: 'user' | 'admin' }>,
    userStatus: (async (request, response) => {
      const id = objectIdParam(request.params.id!)
      const { status } = parse(adminStatusSchema, request.body)
      response.status(200).json({ user: await changeAdminUserStatus(authenticatedAdminId(request), id, status) })
    }) as RequestHandler<{ id: string }, unknown, { status: 'active' | 'disabled' }>,
    deleteUser: (async (request, response) => {
      const id = objectIdParam(request.params.id!)
      const input = parse(adminDeleteUserSchema, request.body)
      await deleteAdminUser(authenticatedAdminId(request), id, input.expectedEmail, Boolean(config.postgres))
      response.status(200).json({ message: 'User account and associated records were deleted.' })
    }) as RequestHandler<{ id: string }>,
    foodItems: (async (request, response) => {
      requirePostgres(config)
      const filters = parse(adminFoodListQuerySchema, request.query)
      const result = await listAdminFoodItems(filters)
      await createAdminActivity(
        authenticatedAdminId(request),
        filters.search ? 'food_catalog.search_performed' : 'food_catalog.viewed',
        'food_catalog',
        'food_items',
        {
          page: filters.page,
          limit: filters.limit,
          resultCount: result.foodItems.length,
          searchTermProvided: Boolean(filters.search),
          scope: filters.scope,
          ...(filters.category ? { categoryFilter: filters.category } : {}),
        },
      )
      response.status(200).json(result)
    }) as RequestHandler,
    createFoodItem: (async (request, response) => {
      requirePostgres(config)
      const input = parse(createFoodItemSchema, request.body) as CreateFoodItemInput
      const foodItem = await createAdminFoodItem(input)
      await createAdminActivity(authenticatedAdminId(request), 'food_item.created', 'food_item', foodItem.publicId, {
        name: foodItem.name, category: foodItem.category,
      })
      response.status(201).json({ foodItem })
    }) as RequestHandler<unknown, unknown, CreateFoodItemInput>,
    updateFoodItem: (async (request, response) => {
      requirePostgres(config)
      const publicId = publicFoodIdParam(request.params.id!)
      const input = parse(updateFoodItemSchema, request.body) as UpdateFoodItemInput
      const foodItem = await updateAdminFoodItem(publicId, input)
      await createAdminActivity(authenticatedAdminId(request), 'food_item.updated', 'food_item', publicId, {
        name: foodItem.name, category: foodItem.category,
      })
      response.status(200).json({ foodItem })
    }) as RequestHandler<{ id: string }, unknown, UpdateFoodItemInput>,
    deleteFoodItem: (async (request, response) => {
      requirePostgres(config)
      const publicId = publicFoodIdParam(request.params.id!)
      const foodItem = await getAdminFoodItem(publicId)
      await deleteAdminFoodItem(publicId)
      await createAdminActivity(authenticatedAdminId(request), 'food_item.deleted', 'food_item', publicId, {
        name: foodItem.name, category: foodItem.category,
      })
      response.status(200).json({ message: 'Food catalog item deleted.' })
    }) as RequestHandler<{ id: string }>,
    systemHealth: (async (request, response) => {
      const health = await getAdminSystemHealth(config)
      await createAdminActivity(authenticatedAdminId(request), 'system.health_viewed', 'system', 'health', {
        mongodb: health.mongodb.status,
        postgresql: health.postgresql.status,
        aiService: health.aiService.status,
      })
      response.status(200).json({ health })
    }) as RequestHandler,
    activity: (async (request, response) => {
      const query = parse(adminUserListQuerySchema.pick({ page: true, limit: true }), request.query)
      response.status(200).json(await listAdminActivity(query.page, query.limit))
    }) as RequestHandler,
  }
}
