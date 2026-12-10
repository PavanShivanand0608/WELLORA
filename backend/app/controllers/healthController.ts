import type { RequestHandler } from 'express'
import mongoose from 'mongoose'
import type { AppConfig } from '../config/env.js'
import { isPostgresReachable } from '../database/postgres.js'

export function createHealthController(config: Pick<AppConfig, 'appEnv'>): RequestHandler {
  return (_request, response) => {
    response.status(200).json({
      status: 'ok',
      service: 'wellora-api',
      environment: config.appEnv,
      timestamp: new Date().toISOString(),
    })
  }
}

export function createDatabaseHealthController(
  config: Pick<AppConfig, 'postgres'>,
): RequestHandler {
  return async (request, response) => {
    let mongodb: 'connected' | 'disconnected' | 'unavailable' = 'disconnected'

    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      try {
        await mongoose.connection.db.admin().ping()
        mongodb = 'connected'
      } catch {
        mongodb = 'unavailable'
        request.log.warn({ requestId: request.id }, 'MongoDB health probe failed')
      }
    }

    const postgresql = !config.postgres
      ? 'not_configured'
      : await isPostgresReachable()
        ? 'connected'
        : 'unavailable'
    const ready = mongodb === 'connected' && (postgresql === 'connected' || postgresql === 'not_configured')

    response.status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'degraded',
      dependencies: { mongodb, postgresql },
      timestamp: new Date().toISOString(),
    })
  }
}
