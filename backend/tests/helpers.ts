import { randomUUID } from 'node:crypto'
import { DEFAULT_OPENROUTER_MODEL, type AppConfig } from '../app/config/env.js'
import {
  assertIsolatedTestDatabaseName,
  dropIsolatedMongoDatabase,
  dropIsolatedPostgresDatabase,
  validateMongoConnectionConfig,
} from '../app/database/safety.js'

export {
  assertIsolatedTestDatabaseName,
  dropIsolatedMongoDatabase,
  dropIsolatedPostgresDatabase,
}

function localMongoTestUri(): string {
  const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017'
  let parsed: URL
  try { parsed = new URL(uri) } catch { throw new Error('MONGODB_TEST_URI must be a local mongodb:// URI.') }
  if (parsed.protocol !== 'mongodb:' || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) {
    throw new Error('MONGODB_TEST_URI must target loopback; tests refuse remote or production MongoDB servers.')
  }
  return uri
}

export const testConfig: AppConfig = {
  mongoUri: localMongoTestUri(),
  mongoDatabase: 'wellora_phase32_test',
  mongoServerSelectionTimeoutMs: 500,
  host: '127.0.0.1',
  port: 8000,
  appEnv: 'test',
  frontendOrigin: 'http://localhost:5173',
  aiServiceTimeoutMs: 20_000,
  aiUploadMaxBytes: 10 * 1024 * 1024,
  aiRecognitionRateLimitWindowMs: 60_000,
  aiRecognitionRateLimitMax: 10,
  openRouterBaseUrl: 'https://openrouter.ai/api/v1',
  openRouterModel: DEFAULT_OPENROUTER_MODEL,
  openRouterTimeoutMs: 20_000,
  nutritionAnalysisRateLimitWindowMs: 900_000,
  nutritionAnalysisRateLimitMax: 3,
  logLevel: 'silent',
  jwtSecret: 'test-secret-value-for-local-automated-checks-only',
  jwtAlgorithm: 'HS256',
  jwtAccessTokenExpireMinutes: 5,
  authRateLimitWindowMs: 900_000,
  authLoginRateLimitMax: 10,
  authRegisterRateLimitMax: 100,
  authResetRateLimitMax: 5,
  passwordResetTokenExpireMinutes: 15,
  postgres: undefined,
}

export function isolatedTestConfig(prefix: string): AppConfig {
  // MongoDB limits database names to 63 characters. Keep the readable prefix
  // within that limit even after adding the per-run UUID and `_test` suffix.
  const safePrefix = prefix.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 16)
  const mongoDatabase = assertIsolatedTestDatabaseName(
    `wellora_${safePrefix}_${randomUUID().replaceAll('-', '')}_test`,
    'MongoDB',
  )
  const config: AppConfig = {
    ...testConfig,
    mongoDatabase,
  }
  validateMongoConnectionConfig(config, { requireIsolatedTestDatabase: true })
  return config
}
