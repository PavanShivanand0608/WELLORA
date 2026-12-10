import type { RequestHandler } from 'express'
import { isMongoConnected } from '../database/mongo.js'
import { AppError } from '../utils/AppError.js'

const mongoBackedApiPrefixes = [
  '/auth',
  '/meals',
  '/analytics',
  '/settings',
  '/profile',
  '/recommendations',
  '/postgres',
]

export function requireMongoConnection(isConnected: () => boolean = isMongoConnected): RequestHandler {
  return (request, _response, next) => {
    // Keep liveness/readiness routes reachable so they can report MongoDB state.
    if (request.path === '/health' || request.path.startsWith('/health/')) {
      next()
      return
    }

    // Unknown API paths should still reach the normal 404 handler while MongoDB
    // is down. These prefixes are the registered user/data APIs that depend on it.
    if (!mongoBackedApiPrefixes.some((prefix) => request.path === prefix || request.path.startsWith(`${prefix}/`))) {
      next()
      return
    }

    if (!isConnected()) {
      next(new AppError(503, 'MONGODB_UNAVAILABLE', 'MongoDB is temporarily unavailable. Please retry shortly.'))
      return
    }
    next()
  }
}
