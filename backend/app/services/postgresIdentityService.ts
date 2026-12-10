import mongoose from 'mongoose'
import { User } from '../models/User.js'
import { AppError } from '../utils/AppError.js'
import { ensureFirstAdminRelationalUser, ensureRelationalUser } from '../repositories/postgres/usersRepository.js'

export interface AuthenticatedMongoIdentity {
  id: string
  fullName: string
  email: string
}

export async function getAuthenticatedMongoIdentity(mongoUserId: string): Promise<AuthenticatedMongoIdentity> {
  if (!mongoose.isValidObjectId(mongoUserId)) {
    throw new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.')
  }
  const user = await User.findById(mongoUserId).select('fullName email')
  if (!user) throw new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.')
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    email: user.email,
  }
}

export async function ensureAuthenticatedRelationalUser(mongoUserId: string): Promise<string> {
  const identity = await getAuthenticatedMongoIdentity(mongoUserId)
  return ensureRelationalUser({
    mongoUserId: identity.id,
    fullName: identity.fullName,
    email: identity.email,
  })
}

export async function ensureFirstAdminRelationalIdentity(mongoUserId: string): Promise<string> {
  const identity = await getAuthenticatedMongoIdentity(mongoUserId)
  return ensureFirstAdminRelationalUser({
    mongoUserId: identity.id,
    fullName: identity.fullName,
    email: identity.email,
  }, async (previousMongoUserId) => Boolean(await User.exists({ _id: previousMongoUserId })))
}
