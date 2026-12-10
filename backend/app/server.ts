import 'dotenv/config'
import { createApp } from './app.js'
import { loadConfig } from './config/env.js'
import { logger } from './config/logger.js'
import { connectToMongo, disconnectFromMongo } from './database/mongo.js'
import { closePostgresPool, connectToPostgres } from './database/postgres.js'
import { startUnplannedMealOutboxWorker } from './services/unplannedMealOutboxService.js'
import { startSmartMealGroupOutboxWorker } from './services/smartMealGroupOutboxService.js'

function safeErrorFields(error: unknown): { errorName: string; errorCode?: string | number } {
  if (!(error instanceof Error)) return { errorName: 'UnknownError' }
  const candidate = error as Error & { code?: unknown }
  return {
    errorName: error.name || 'Error',
    ...(typeof candidate.code === 'string' || typeof candidate.code === 'number'
      ? { errorCode: candidate.code }
      : {}),
  }
}

function listenAfterDatabaseReady(app: ReturnType<typeof createApp>, host: string, port: number) {
  const server = app.listen(port, host)
  return new Promise<typeof server>((resolve, reject) => {
    let listening = false
    server.once('listening', () => {
      listening = true
      resolve(server)
    })
    server.on('error', (error: Error & { code?: unknown }) => {
      if (!listening) {
        reject(error)
        return
      }
      logger.error({ ...safeErrorFields(error) }, 'HTTP server error')
    })
  })
}

async function main(): Promise<void> {
  const config = loadConfig()
  // MongoDB is required for authentication and the user-scoped API. Do not open
  // the HTTP listener until its first connection has completed successfully.
  await connectToMongo(config)

  const app = createApp(config)
  const server = await listenAfterDatabaseReady(app, config.host, config.port)
  logger.info({ host: config.host, port: config.port, environment: config.appEnv }, 'WELLORA API listening')
  const stopOutboxWorkers = config.postgres
    ? [startUnplannedMealOutboxWorker(), startSmartMealGroupOutboxWorker()]
    : []

  if (config.postgres) {
    void connectToPostgres(config.postgres).then(() => {
      logger.info({ database: config.postgres?.database }, 'PostgreSQL connection established')
    }).catch((error: unknown) => {
      logger.error({ ...safeErrorFields(error) }, 'PostgreSQL connection failed; MongoDB-backed features remain available')
    })
  }

  let shutdownPromise: Promise<void> | undefined
  const shutdown = (signal: string) => {
    if (shutdownPromise) return shutdownPromise
    shutdownPromise = (async () => {
      logger.info({ signal }, 'Graceful shutdown started')
      let shutdownFailed = false

      try {
        await Promise.all(stopOutboxWorkers.map((stopWorker) => stopWorker()))
      } catch (error) {
        shutdownFailed = true
        logger.error({ ...safeErrorFields(error) }, 'Outbox worker shutdown failed')
      }

      const serverError = await new Promise<Error | undefined>((resolve) => {
        server.close((error) => resolve(error))
      })
      if (serverError) {
        shutdownFailed = true
        logger.error({ ...safeErrorFields(serverError) }, 'HTTP server shutdown failed')
      }

      const databaseResults = await Promise.allSettled([disconnectFromMongo(), closePostgresPool()])
      if (databaseResults.some((result) => result.status === 'rejected')) {
        shutdownFailed = true
        logger.error('A database connection failed to close cleanly')
      }
      if (shutdownFailed) process.exitCode = 1
    })()
    return shutdownPromise
  }
  process.once('SIGINT', () => shutdown('SIGINT'))
  process.once('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch(async (error: unknown) => {
  logger.fatal({ ...safeErrorFields(error) }, 'WELLORA API failed to start; required MongoDB connection or HTTP listener is unavailable')
  await Promise.allSettled([disconnectFromMongo(), closePostgresPool()])
  process.exitCode = 1
})
