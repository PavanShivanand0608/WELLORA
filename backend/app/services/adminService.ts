import mongoose from 'mongoose'
import type { AppConfig } from '../config/env.js'
import { isMongoConnected } from '../database/mongo.js'
import { isPostgresReachable, getPostgresPool } from '../database/postgres.js'
import { AdminActivity } from '../models/AdminActivity.js'
import { EatingPattern } from '../models/EatingPattern.js'
import { Meal } from '../models/Meal.js'
import { Nutrition } from '../models/Nutrition.js'
import { RecommendationFeedback } from '../models/RecommendationFeedback.js'
import { UnplannedMeal } from '../models/UnplannedMeal.js'
import { User } from '../models/User.js'
import { UserSettings } from '../models/UserSettings.js'
import { deleteRelationalUserByMongoIdentity, getRelationalUserIdByMongoIdentity } from '../repositories/postgres/usersRepository.js'
import type { AdminUserListQuery } from '../validators/admin.js'
import { AppError } from '../utils/AppError.js'
import { withAdminMutationLock } from './adminOperationLockService.js'

type AdminRole = 'user' | 'admin'
type AdminMetadata = Record<string, string | number | boolean | null>

function safeRole(value: unknown): AdminRole {
  return value === 'admin' ? 'admin' : 'user'
}

function toAdminUser(user: InstanceType<typeof User>) {
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    email: user.email,
    role: safeRole(user.role),
    status: user.deletionPending === true ? 'deletion_pending' : user.isActive === false ? 'disabled' : 'active',
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    profile: {
      ...(user.age == null ? {} : { age: user.age }),
      ...(user.gender == null ? {} : { gender: user.gender }),
      ...(user.heightCm == null ? {} : { heightCm: user.heightCm }),
      ...(user.weightKg == null ? {} : { weightKg: user.weightKg }),
      ...(user.activityLevel == null ? {} : { activityLevel: user.activityLevel }),
    },
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function writeActivity(actorUserId: string, action: string, resourceType: string, resourceId: string, metadata: AdminMetadata = {}) {
  await AdminActivity.create({ actorUserId, action, resourceType, resourceId, metadata })
}

async function assertAnotherActiveAdmin(targetId: mongoose.Types.ObjectId): Promise<void> {
  const otherAdmins = await User.countDocuments({
    _id: { $ne: targetId },
    role: 'admin',
    isActive: { $ne: false },
    deletionPending: { $ne: true },
  })
  if (otherAdmins < 1) {
    throw new AppError(409, 'LAST_ACTIVE_ADMIN', 'This action would remove the last active administrator.')
  }
}

export async function listAdminUsers(filters: AdminUserListQuery) {
  const query: Record<string, unknown> = {}
  if (filters.search) {
    const safeSearch = new RegExp(escapeRegex(filters.search), 'i')
    query.$or = [{ fullName: safeSearch }, { email: safeSearch }]
  }
  if (filters.role === 'admin') query.role = 'admin'
  if (filters.role === 'user') {
    query.$and = [...(Array.isArray(query.$and) ? query.$and : []), { $or: [{ role: 'user' }, { role: { $exists: false } }] }]
  }
  if (filters.status === 'active') {
    query.isActive = { $ne: false }
    query.deletionPending = { $ne: true }
  } else if (filters.status === 'disabled') {
    query.isActive = false
    query.deletionPending = { $ne: true }
  } else if (filters.status === 'deletion_pending') {
    query.deletionPending = true
  }

  const sortFields = { createdAt: 'createdAt', fullName: 'fullName', email: 'email' } as const
  const sort = { [sortFields[filters.sort]]: filters.direction === 'asc' ? 1 as const : -1 as const, _id: 1 as const }
  const [total, users] = await Promise.all([
    User.countDocuments(query),
    User.find(query)
      .select('fullName email role isActive deletionPending createdAt updatedAt age gender heightCm weightKg activityLevel')
      .sort(sort)
      .skip((filters.page - 1) * filters.limit)
      .limit(filters.limit),
  ])
  return { users: users.map(toAdminUser), pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) } }
}

export async function getAdminUser(userId: string) {
  const user = await User.findById(userId)
    .select('fullName email role isActive deletionPending createdAt updatedAt age gender heightCm weightKg activityLevel')
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
  return toAdminUser(user)
}

export async function changeAdminUserRole(actorUserId: string, targetId: string, role: AdminRole) {
  return withAdminMutationLock(async () => {
    const target = await User.findById(targetId).select('+deletionPending')
    if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
    if (target.deletionPending === true) throw new AppError(409, 'ACCOUNT_DELETION_PENDING', 'Finish or retry the pending account deletion before changing this account.')
    if (targetId === actorUserId && target.role === 'admin' && role !== 'admin') {
      throw new AppError(409, 'CANNOT_CHANGE_OWN_ADMIN_ROLE', 'You cannot remove administrator access from your own account.')
    }
    const previousRole = safeRole(target.role)
    if (previousRole === role) return toAdminUser(target)
    if (previousRole === 'admin' && role !== 'admin' && target.isActive !== false) {
      await assertAnotherActiveAdmin(target._id)
    }
    target.role = role
    await target.save()
    await writeActivity(actorUserId, role === 'admin' ? 'user.promoted' : 'user.demoted', 'user', targetId, {
      previousRole, role,
    })
    return toAdminUser(target)
  })
}

export async function changeAdminUserStatus(actorUserId: string, targetId: string, status: 'active' | 'disabled') {
  return withAdminMutationLock(async () => {
    const target = await User.findById(targetId).select('+deletionPending')
    if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
    if (target.deletionPending === true) throw new AppError(409, 'ACCOUNT_DELETION_PENDING', 'Finish or retry the pending account deletion before changing this account.')
    const shouldBeActive = status === 'active'
    if (targetId === actorUserId && !shouldBeActive) {
      throw new AppError(409, 'CANNOT_DISABLE_OWN_ACCOUNT', 'You cannot deactivate your own account.')
    }
    const wasActive = target.isActive !== false
    if (wasActive === shouldBeActive) return toAdminUser(target)
    if (target.role === 'admin' && wasActive && !shouldBeActive) await assertAnotherActiveAdmin(target._id)
    target.isActive = shouldBeActive
    await target.save()
    await writeActivity(actorUserId, shouldBeActive ? 'user.activated' : 'user.deactivated', 'user', targetId, {
      status,
    })
    return toAdminUser(target)
  })
}

export async function deleteAdminUser(actorUserId: string, targetId: string, expectedEmail: string, postgresConfigured: boolean) {
  return withAdminMutationLock(async () => {
    const target = await User.findById(targetId).select('+pendingRelationalUserId')
    if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.')
    if (targetId === actorUserId) throw new AppError(409, 'CANNOT_DELETE_OWN_ACCOUNT', 'You cannot delete your own account.')
    if (target.email !== expectedEmail.trim().toLowerCase()) {
      throw new AppError(409, 'USER_CONFIRMATION_MISMATCH', 'The confirmation email does not match this account.')
    }
    if (!postgresConfigured) {
      throw new AppError(503, 'POSTGRESQL_REQUIRED_FOR_ACCOUNT_DELETION', 'Configure PostgreSQL before deleting an account so relational records can be removed safely. No account data was changed.')
    }

    const wasActiveAdmin = target.role === 'admin' && target.isActive !== false && target.deletionPending !== true
    if (wasActiveAdmin) await assertAnotherActiveAdmin(target._id)

    let relationalUserId = target.pendingRelationalUserId
    if (!relationalUserId) {
      relationalUserId = await getRelationalUserIdByMongoIdentity(targetId, target.email) ?? undefined
    }

    // Deactivate first so extant JWT cookies cannot continue to use the account
    // if a cross-database deletion step must be retried.
    target.isActive = false
    target.deletionPending = true
    target.pendingRelationalUserId = relationalUserId
    await target.save()

    try {
      if (postgresConfigured) await deleteRelationalUserByMongoIdentity(targetId, target.email)
      const mongoUserId = target._id
      const removals = [
        UserSettings.deleteMany({ userId: mongoUserId }),
        RecommendationFeedback.deleteMany({ userId: mongoUserId }),
        Nutrition.deleteMany({ userId: mongoUserId }),
        Meal.deleteMany({ userId: mongoUserId }),
        EatingPattern.deleteMany({ userId: mongoUserId }),
        ...(relationalUserId ? [UnplannedMeal.deleteMany({ user_id: relationalUserId })] : []),
      ]
      await Promise.all(removals)
      await User.deleteOne({ _id: mongoUserId })
    } catch (error) {
      if (error instanceof AppError && ['USER_HAS_PENDING_MEAL_SYNC', 'RELATIONAL_IDENTITY_CONFLICT'].includes(error.code)) throw error
      throw new AppError(503, 'USER_DELETION_PENDING', 'The account has been disabled, but cleanup is incomplete. Retry this operation after database services recover.')
    }

    await writeActivity(actorUserId, 'user.deleted', 'user', targetId, { previousRole: safeRole(target.role) })
  })
}

export async function createAdminActivity(actorUserId: string, action: string, resourceType: string, resourceId: string, metadata: AdminMetadata = {}) {
  await writeActivity(actorUserId, action, resourceType, resourceId, metadata)
}

export async function listAdminActivity(page: number, limit: number) {
  const [total, rows] = await Promise.all([
    AdminActivity.countDocuments(),
    AdminActivity.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)
      .populate({ path: 'actorUserId', select: 'fullName email' }).lean(),
  ])
  const activity = rows.map((row) => {
    const actor = row.actorUserId && typeof row.actorUserId === 'object' && '_id' in row.actorUserId
      ? row.actorUserId as { _id: mongoose.Types.ObjectId; fullName?: string; email?: string }
      : undefined
    return {
      id: row._id.toString(),
      administrator: actor ? { id: actor._id.toString(), fullName: actor.fullName ?? 'Unavailable administrator', email: actor.email ?? '' } : null,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      metadata: row.metadata ?? {},
      createdAt: row.createdAt.toISOString(),
    }
  })
  return { activity, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } }
}

async function getAiServiceStatus(config: AppConfig) {
  if (!config.aiServiceUrl) return { configured: false, status: 'not_configured', model: null, numClasses: null }
  try {
    const healthUrl = new URL('/health', config.aiServiceUrl)
    const response = await fetch(healthUrl, { signal: AbortSignal.timeout(2_000) })
    if (!response.ok) return { configured: true, status: 'unavailable', model: null, numClasses: null }
    const payload: unknown = await response.json()
    if (typeof payload !== 'object' || payload === null) return { configured: true, status: 'unavailable', model: null, numClasses: null }
    const data = payload as Record<string, unknown>
    const ready = data.status === 'ready' && data.model_ready === true
    return {
      configured: true,
      status: ready ? 'ready' : 'not_ready',
      model: typeof data.model === 'string' ? data.model : null,
      numClasses: typeof data.num_classes === 'number' && Number.isInteger(data.num_classes) ? data.num_classes : null,
    }
  } catch {
    return { configured: true, status: 'unavailable', model: null, numClasses: null }
  }
}

export async function getAdminSystemHealth(config: AppConfig) {
  const [postgresConnected, ai] = await Promise.all([
    config.postgres ? isPostgresReachable() : Promise.resolve(false),
    getAiServiceStatus(config),
  ])
  return {
    backend: { status: 'ok', uptimeSeconds: Math.floor(process.uptime()) },
    mongodb: { status: isMongoConnected() ? 'connected' : 'disconnected' },
    postgresql: { configured: Boolean(config.postgres), status: config.postgres ? (postgresConnected ? 'connected' : 'unavailable') : 'not_configured' },
    aiService: ai,
    telemetry: { recognitionRequests: 'not_tracked', apiErrorMetrics: 'not_available' },
    checkedAt: new Date().toISOString(),
  }
}

export async function getAdminDashboard(config: AppConfig) {
  const [totalUsers, activeAccounts, recentUsers, recentActivity, postgresConnected] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isActive: { $ne: false }, deletionPending: { $ne: true } }),
    User.find().select('fullName email role isActive +deletionPending createdAt updatedAt').sort({ createdAt: -1 }).limit(6),
    listAdminActivity(1, 6),
    config.postgres ? isPostgresReachable() : Promise.resolve(false),
  ])

  let foodCatalog: { status: string; totalItems: number | null }
  if (!config.postgres) {
    foodCatalog = { status: 'not_configured', totalItems: null }
  } else if (!postgresConnected) {
    foodCatalog = { status: 'unavailable', totalItems: null }
  } else {
    try {
      const result = await getPostgresPool().query<{ total: string }>('SELECT COUNT(*)::text AS total FROM public.food_items')
      foodCatalog = { status: 'available', totalItems: Number(result.rows[0]?.total ?? 0) }
    } catch {
      foodCatalog = { status: 'unavailable', totalItems: null }
    }
  }

  return {
    totals: { registeredUsers: totalUsers, activeAccounts, activeUsers: null as number | null, activeUsersReason: 'Login activity is not currently tracked.' },
    foodCatalog,
    foodRecognition: { requestsTracked: false, totalRequests: null as number | null },
    recentRegistrations: recentUsers.map(toAdminUser),
    recentAdministrativeActivity: recentActivity.activity,
    services: await getAdminSystemHealth(config),
  }
}

export function requireValidObjectId(value: string): void {
  if (!mongoose.isValidObjectId(value)) throw new AppError(400, 'INVALID_USER_ID', 'User identifier is invalid.')
}
