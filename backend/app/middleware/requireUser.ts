import type { RequestHandler } from 'express'
import { AppError } from '../utils/AppError.js'

/** Restricts standard user-portal APIs to `user` accounts; must follow `requireActiveUser`. */
export const requireUser: RequestHandler = (request, _response, next) => {
  if (!request.auth) {
    next(new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.'))
    return
  }
  if (request.auth.role === 'user') {
    next()
    return
  }
  next(new AppError(403, 'USER_ACCESS_REQUIRED', 'Administrator accounts must use the administrator portal.'))
}
