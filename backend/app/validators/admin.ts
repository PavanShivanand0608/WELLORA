import { z } from 'zod'

const page = z.coerce.number().int().min(1).max(1_000_000).default(1)
const limit = z.coerce.number().int().min(1).max(100).default(25)
const mongoId = z.string().regex(/^[a-f\d]{24}$/i, 'User identifier is invalid.')

export const adminUserListQuerySchema = z.strictObject({
  search: z.string().trim().max(200).optional(),
  role: z.enum(['user', 'admin']).optional(),
  status: z.enum(['active', 'disabled', 'deletion_pending']).optional(),
  sort: z.enum(['createdAt', 'fullName', 'email']).default('createdAt'),
  direction: z.enum(['asc', 'desc']).default('desc'),
  page,
  limit,
})

export const adminUserIdSchema = z.strictObject({ id: mongoId })
export const adminRoleSchema = z.strictObject({ role: z.enum(['user', 'admin']) })
export const adminStatusSchema = z.strictObject({ status: z.enum(['active', 'disabled']) })
export const adminDeleteUserSchema = z.strictObject({
  expectedEmail: z.string().trim().email().max(254),
  confirmation: z.literal('DELETE'),
})

export const adminFoodListQuerySchema = z.strictObject({
  search: z.string().trim().max(180).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  scope: z.enum(['all', 'shared', 'user']).default('all'),
  sort: z.enum(['asc', 'desc']).default('asc'),
  page,
  limit,
})

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
export const adminFoodIdSchema = z.strictObject({ id: z.string().regex(new RegExp(`^food_${uuid}$`), 'Food item identifier is invalid.') })

export type AdminUserListQuery = z.infer<typeof adminUserListQuerySchema>
export type AdminFoodListQuery = z.infer<typeof adminFoodListQuerySchema>
export type AdminRoleInput = z.infer<typeof adminRoleSchema>
export type AdminStatusInput = z.infer<typeof adminStatusSchema>
export type AdminDeleteUserInput = z.infer<typeof adminDeleteUserSchema>
