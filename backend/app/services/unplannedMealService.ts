import { logger } from '../config/logger.js'
import { createUnplannedMeal as createUnplannedMealRecord, type UnplannedMealInput } from '../repositories/postgres/unplannedMealsRepository.js'
import type { AuthenticatedMongoIdentity } from './postgresIdentityService.js'
import { processMealSyncEvent, readMealSyncState } from './unplannedMealOutboxService.js'

export async function createHybridUnplannedMeal(
  identity: AuthenticatedMongoIdentity,
  idempotencyKey: string,
  input: UnplannedMealInput,
) {
  const result = await createUnplannedMealRecord(identity, idempotencyKey, input)
  if (result.meal.syncStatus === 'PENDING' && result.outboxEventId) {
    try {
      await processMealSyncEvent(result.outboxEventId)
    } catch (error) {
      const errorCode = typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code).replace(/[^A-Za-z0-9_]/g, '').slice(0, 32)
        : undefined
      logger.warn({ errorName: error instanceof Error ? error.name : 'UnknownError', errorCode }, 'Synchronous outbox attempt failed; the committed event remains queued')
    }
  }

  try {
    const state = await readMealSyncState(result.relationalUserId, result.meal.eventId)
    if (state === 'READY') result.meal.syncStatus = 'READY'
    else if (state === 'FAILED') result.meal.syncStatus = 'FAILED'
  } catch (error) {
    logger.warn({ errorName: error instanceof Error ? error.name : 'UnknownError' }, 'Could not refresh hybrid meal synchronization status after commit')
  }

  result.meal.eatingCueDetail = input.eatingCueDetail
  if (input.hungerLevel !== undefined) result.meal.hungerLevel = input.hungerLevel
  if (input.moodBefore) result.meal.moodBefore = input.moodBefore
  if (input.moodAfter) result.meal.moodAfter = input.moodAfter
  return result
}
