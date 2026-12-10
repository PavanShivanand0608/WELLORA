import type { RequestHandler } from 'express'
import mongoose from 'mongoose'
import { User } from '../models/User.js'
import { AppError } from '../utils/AppError.js'

/** Resolves the current role from MongoDB; JWT claims and client-supplied roles are ignored. */
export const requireAdmin: RequestHandler = async (request, _response, next) => {
  if (!request.auth) {
    next(new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.'))
    return
  }
  if (!mongoose.isValidObjectId(request.auth.userId)) {
    next(new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.'))
    return
  }
  try {
    const user = await User.findById(request.auth.userId).select('role isActive +deletionPending')
    if (!user) {
      next(new AppError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.'))
      return
    }
    if (user.isActive === false || user.deletionPending === true) {
      next(new AppError(403, 'ACCOUNT_INACTIVE', 'This account is not currently active.'))
      return
    }
    request.auth.role = user.role === 'admin' ? 'admin' : 'user'
    if (request.auth.role === 'admin') {
      next()
      return
    }
    next(new AppError(403, 'ADMIN_ACCESS_REQUIRED', 'Administrator access is required.'))
  } catch (error) {
    next(error)
  }
}
