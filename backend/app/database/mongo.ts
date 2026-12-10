import mongoose from 'mongoose'
import type { AppConfig } from '../config/env.js'
import { logger } from '../config/logger.js'
import { validateMongoConnectionConfig } from './safety.js'

let connectPromise: Promise<void> | undefined
let disconnectPromise: Promise<void> | undefined
let lifecycleListenersRegistered = false
let hasConnectedBefore = mongoose.connection.readyState === 1
let intentionalDisconnect = false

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

function registerLifecycleListeners(): void {
  if (lifecycleListenersRegistered) return
  lifecycleListenersRegistered = true

  const connection = mongoose.connection
  hasConnectedBefore ||= connection.readyState === 1
  connection.on('connected', () => {
    const message = hasConnectedBefore ? 'MongoDB connection restored' : 'MongoDB connection established'
    hasConnectedBefore = true
    logger.info({ database: connection.name }, message)
  })
  connection.on('disconnected', () => {
    const log = intentionalDisconnect ? logger.info.bind(logger) : logger.warn.bind(logger)
    log({ database: connection.name }, intentionalDisconnect
      ? 'MongoDB connection closed'
      : 'MongoDB disconnected; database-backed API requests will be unavailable until reconnection')
  })
  connection.on('error', (error: unknown) => {
    // Initial connection failures are logged by connectToMongo's rejected promise.
    // After startup, this listener records only sanitized metadata.
    if (hasConnectedBefore) {
      logger.error({ ...safeErrorFields(error), database: connection.name }, 'MongoDB connection error')
    }
  })
}

export async function connectToMongo(config: Pick<AppConfig, 'mongoUri' | 'mongoDatabase' | 'mongoServerSelectionTimeoutMs' | 'appEnv'>): Promise<void> {
  validateMongoConnectionConfig(config)
  registerLifecycleListeners()
  if (mongoose.connection.readyState === 1) return
  if (connectPromise) return connectPromise

  const attempt = mongoose.connect(config.mongoUri, {
    dbName: config.mongoDatabase,
    serverSelectionTimeoutMS: config.mongoServerSelectionTimeoutMs,
    autoIndex: config.appEnv !== 'production',
    bufferCommands: false,
  }).then(() => undefined).catch((error: unknown) => {
    logger.error({ ...safeErrorFields(error), database: config.mongoDatabase }, 'Initial MongoDB connection failed')
    throw error
  }).finally(() => {
    if (connectPromise === attempt) connectPromise = undefined
  })
  connectPromise = attempt
  return attempt
}

export async function disconnectFromMongo(): Promise<void> {
  if (disconnectPromise) return disconnectPromise
  if (mongoose.connection.readyState === 0) return

  intentionalDisconnect = true
  const attempt = mongoose.disconnect().then(() => undefined).finally(() => {
    intentionalDisconnect = false
    if (disconnectPromise === attempt) disconnectPromise = undefined
  })
  disconnectPromise = attempt
  return attempt
}

export function isMongoConnected(): boolean {
  return mongoose.connection.readyState === 1
}
