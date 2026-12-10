import type { AppConfig } from '../config/env.js'
import { logger } from '../config/logger.js'
import { ensureAuthenticatedRelationalUser } from './postgresIdentityService.js'

type ProvisionIdentity = (mongoUserId: string) => Promise<string>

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

/**
 * MongoDB remains the account authority. Relational identity provisioning is
 * best-effort on authentication paths and is retried on the next login/session
 * restoration if PostgreSQL is unavailable.
 */
export async function reconcileRelationalIdentity(
  mongoUserId: string,
  config: Pick<AppConfig, 'postgres'>,
  provision: ProvisionIdentity = ensureAuthenticatedRelationalUser,
): Promise<'not-configured' | 'ready' | 'deferred'> {
  if (!config.postgres) return 'not-configured'

  try {
    await provision(mongoUserId)
    return 'ready'
  } catch (error) {
    logger.warn(safeErrorFields(error), 'PostgreSQL identity mapping deferred; MongoDB account remains authoritative')
    return 'deferred'
  }
}
