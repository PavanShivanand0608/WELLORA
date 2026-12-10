import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import type { AppConfig } from '../config/env.js'
import { AdminActivity } from '../models/AdminActivity.js'
import { AdminSetupState } from '../models/AdminSetupState.js'
import { User, UserSettings } from '../models/index.js'
import { hashPassword, verifyPassword } from './passwordService.js'
import { createAccessToken } from './tokenService.js'
import { reconcileRelationalIdentity } from './relationalIdentityReconciliationService.js'
import { ensureFirstAdminRelationalIdentity } from './postgresIdentityService.js'
import { withAdminMutationLock } from './adminOperationLockService.js'
import { AppError, DuplicateEmailError } from '../utils/AppError.js'
import type { LoginInput, RegisterInput, ResetPasswordInput } from '../validators/auth.js'

const dummyPasswordHash = bcrypt.hashSync('WELLORA timing check only - not a user password', 12)

export interface PublicUser {
  id: string
  fullName: string
  email: string
  role: 'user' | 'admin'
  createdAt: string
  profile: {
    age?: number
    gender?: string
    heightCm?: number
    weightKg?: number
    activityLevel?: 'LOW' | 'MODERATE' | 'HIGH' | 'SEDENTARY' | 'LIGHTLY_ACTIVE' | 'MODERATELY_ACTIVE' | 'VERY_ACTIVE' | 'EXTRA_ACTIVE'
  }
}

export interface AuthResult {
  accessToken: string
  user: PublicUser
}

export function toPublicUser(user: InstanceType<typeof User>): PublicUser {
  const profile: PublicUser['profile'] = {}
  if (user.age != null) profile.age = user.age
  if (user.gender != null) profile.gender = user.gender
  if (user.heightCm != null) profile.heightCm = user.heightCm
  if (user.weightKg != null) profile.weightKg = user.weightKg
  if (user.activityLevel != null) profile.activityLevel = user.activityLevel

  return {
    id: user._id.toString(),
    fullName: user.fullName,
    email: user.email,
    role: user.role ?? 'user',
    createdAt: user.createdAt.toISOString(),
    profile,
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000
}

async function createUserAccount(input: RegisterInput, role: 'user' | 'admin'): Promise<InstanceType<typeof User>> {
  const email = input.email.trim().toLowerCase()
  if (await User.exists({ email })) throw new DuplicateEmailError()

  const passwordHash = await hashPassword(input.password)
  let user: InstanceType<typeof User> | undefined
  try {
    user = await User.create({ fullName: input.fullName.trim(), email, passwordHash, role, isActive: true })
    await UserSettings.create({ userId: user._id })
  } catch (error) {
    if (user) {
      try {
        await UserSettings.deleteOne({ userId: user._id })
        await User.deleteOne({ _id: user._id })
      } catch {
        throw new AppError(500, 'ACCOUNT_CREATION_CLEANUP_FAILED', 'Account creation could not be completed safely.')
      }
    }
    if (isDuplicateKeyError(error)) throw new DuplicateEmailError()
    throw error
  }

  return user
}

export async function registerUser(input: RegisterInput, config: AppConfig): Promise<void> {
  const user = await createUserAccount(input, 'user')
  await reconcileRelationalIdentity(user._id.toString(), config)
}

const firstAdminSetupId = 'initial-administrator'

export interface FirstAdminSetupStatus {
  setupConfigured: boolean
  setupCompleted: boolean
  setupInProgress: boolean
  setupAvailable: boolean
  message: string
}

export async function getFirstAdminSetupStatus(config: AppConfig): Promise<FirstAdminSetupStatus> {
  const [state, existingAdmin] = await Promise.all([
    AdminSetupState.findById(firstAdminSetupId).select('status'),
    User.exists({ role: 'admin' }),
  ])
  const setupConfigured = Boolean(config.adminSetupSecret)
  const setupCompleted = state?.status === 'completed' || Boolean(existingAdmin)
  const setupInProgress = state?.status === 'in_progress' && !setupCompleted
  const setupAvailable = setupConfigured && !setupCompleted && !setupInProgress

  return {
    setupConfigured,
    setupCompleted,
    setupInProgress,
    setupAvailable,
    message: setupCompleted
      ? 'First administrator setup has already been completed.'
      : setupInProgress
        ? 'First administrator setup is already in progress.'
        : !setupConfigured
          ? 'First administrator setup is not configured.'
          : 'First administrator setup is available.',
  }
}

function assertAdminSetupSecret(providedSecret: string | undefined, expectedSecret: string | undefined): void {
  if (!expectedSecret) {
    throw new AppError(503, 'ADMIN_SETUP_NOT_CONFIGURED', 'First administrator setup is not configured.')
  }

  if (!providedSecret || providedSecret.length > 512) {
    throw new AppError(403, 'ADMIN_SETUP_SECRET_INVALID', 'The administrator setup key is invalid.')
  }

  const providedDigest = createHash('sha256').update(providedSecret).digest()
  const expectedDigest = createHash('sha256').update(expectedSecret).digest()
  if (!timingSafeEqual(providedDigest, expectedDigest)) {
    throw new AppError(403, 'ADMIN_SETUP_SECRET_INVALID', 'The administrator setup key is invalid.')
  }
}

async function completeFirstAdminSetup(adminId: InstanceType<typeof User>['_id']): Promise<void> {
  const completedAt = new Date()
  const result = await AdminSetupState.updateOne(
    { _id: firstAdminSetupId, status: 'in_progress' },
    { $set: { status: 'completed', adminUserId: adminId, completedAt } },
  )
  if (result.modifiedCount !== 1) {
    const state = await AdminSetupState.findById(firstAdminSetupId).select('status adminUserId')
    if (state?.status === 'completed' && state.adminUserId?.toString() === adminId.toString()) return
    throw new AppError(503, 'ADMIN_SETUP_FINALIZATION_FAILED', 'Administrator setup could not be finalized. Try signing in or contact your system administrator.')
  }
}

async function claimFirstAdminSetup(): Promise<void> {
  try {
    await AdminSetupState.create({
      _id: firstAdminSetupId,
      status: 'in_progress',
      startedAt: new Date(),
    })
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error

    const existingAdmin = await User.findOne({ role: 'admin' }).select('_id')
    if (existingAdmin) {
      await completeFirstAdminSetup(existingAdmin._id)
      throw new AppError(409, 'ADMIN_SETUP_ALREADY_COMPLETED', 'First administrator setup has already been completed.')
    }

    const state = await AdminSetupState.findById(firstAdminSetupId).select('status')
    if (state?.status === 'completed') {
      throw new AppError(409, 'ADMIN_SETUP_ALREADY_COMPLETED', 'First administrator setup has already been completed.')
    }
    throw new AppError(409, 'ADMIN_SETUP_IN_PROGRESS', 'First administrator setup is already in progress. Try again shortly.')
  }
}

async function releaseFirstAdminSetup(): Promise<void> {
  await AdminSetupState.deleteOne({ _id: firstAdminSetupId, status: 'in_progress' })
}

export async function setupFirstAdmin(
  input: RegisterInput,
  config: AppConfig,
  providedSecret: string | undefined,
): Promise<void> {
  assertAdminSetupSecret(providedSecret, config.adminSetupSecret)
  await withAdminMutationLock(async () => {
    await claimFirstAdminSetup()

    const existingAdmin = await User.findOne({ role: 'admin' }).select('_id')
    if (existingAdmin) {
      await completeFirstAdminSetup(existingAdmin._id)
      throw new AppError(409, 'ADMIN_SETUP_ALREADY_COMPLETED', 'First administrator setup has already been completed.')
    }

    let user: InstanceType<typeof User> | undefined
    try {
      user = await createUserAccount(input, 'admin')
      if (config.postgres) await ensureFirstAdminRelationalIdentity(user._id.toString())
    } catch (error) {
      try {
        if (user) {
          await UserSettings.deleteOne({ userId: user._id })
          await User.deleteOne({ _id: user._id })
        }
        await releaseFirstAdminSetup()
      } catch {
        throw new AppError(500, 'ADMIN_SETUP_RECOVERY_REQUIRED', 'Administrator setup could not be completed safely. Please contact your system administrator.')
      }
      throw error
    }

    await completeFirstAdminSetup(user._id)
  })
}

export async function loginUser(
  input: LoginInput,
  config: AppConfig,
  options: { adminOnly?: boolean; requiredRole?: 'user' | 'admin' } = {},
): Promise<AuthResult> {
  const email = input.email.trim().toLowerCase()
  const user = await User.findOne({ email }).select('+passwordHash')
  const passwordHash = user?.passwordHash ?? dummyPasswordHash
  const passwordMatches = await verifyPassword(input.password, passwordHash)
  if (!user || !passwordMatches || user.isActive === false || user.deletionPending === true) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.')
  }

  const accountRole: 'user' | 'admin' = user.role === 'admin' ? 'admin' : 'user'
  const requiredRole = options.requiredRole ?? (options.adminOnly ? 'admin' : undefined)
  if (requiredRole === 'admin' && accountRole !== 'admin') {
    throw new AppError(403, 'ADMIN_ACCESS_REQUIRED', 'This account is not authorized to access the administrator portal.')
  }
  if (requiredRole === 'user' && accountRole !== 'user') {
    throw new AppError(403, 'USER_ACCESS_REQUIRED', 'Administrator accounts must sign in through the administrator login page.')
  }

  await reconcileRelationalIdentity(user._id.toString(), config)

  if (user.role === 'admin') {
    await AdminActivity.create({
      actorUserId: user._id,
      action: 'admin.logged_in',
      resourceType: 'session',
      resourceId: user._id.toString(),
      metadata: { method: 'password' },
    })
  }

  return {
    accessToken: createAccessToken(user._id.toString(), config),
    user: toPublicUser(user),
  }
}

export async function findAuthenticatedUser(userId: string, config: AppConfig): Promise<PublicUser> {
  if (!mongoose.isValidObjectId(userId)) {
    throw new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.')
  }
  const user = await User.findById(userId)
  if (!user) throw new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.')
  await reconcileRelationalIdentity(user._id.toString(), config)
  return toPublicUser(user)
}

function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Returns the raw token only to the caller. Controllers must never include it in a response. */
export async function createPasswordResetToken(email: string, config: AppConfig): Promise<string | undefined> {
  const user = await User.findOne({ email: email.trim().toLowerCase() })
  if (!user) return undefined

  const token = randomBytes(32).toString('base64url')
  user.passwordResetTokenHash = hashResetToken(token)
  user.passwordResetExpiresAt = new Date(Date.now() + config.passwordResetTokenExpireMinutes * 60_000)
  await user.save()
  return token
}

export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  const user = await User.findOne({
    passwordResetTokenHash: hashResetToken(input.token),
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+passwordHash +passwordResetTokenHash +passwordResetExpiresAt')
  if (!user) throw new AppError(400, 'INVALID_RESET_TOKEN', 'The password reset link is invalid or expired.')

  user.passwordHash = await hashPassword(input.password)
  user.passwordResetTokenHash = undefined
  user.passwordResetExpiresAt = undefined
  await user.save()
}
