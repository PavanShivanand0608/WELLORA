import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { logger } from '../config/logger.js'
import { tombstoneUnplannedMealSupplement, UnplannedMealLinkConflictError, upsertUnplannedMealSupplement } from '../repositories/mongo/unplannedMealsRepository.js'
import {
  claimPendingMealSyncEvents,
  completeMealSyncEvent,
  failMealSyncEvent,
  getMealSyncState,
  retryFailedMealSyncEvent,
  type ClaimedOutboxEvent,
} from '../repositories/postgres/mealSyncOutboxRepository.js'
import type { UnplannedSupplementPayload } from '../repositories/postgres/unplannedMealsRepository.js'

const MAX_ATTEMPTS = 8
const CLAIM_LEASE_MS = 30_000
const WORKER_INTERVAL_MS = 1_500
const BATCH_SIZE = 4

class InvalidOutboxEnvelopeError extends Error {
  constructor() {
    super('The outbox payload does not match its relational event envelope.')
    this.name = 'InvalidOutboxEnvelopeError'
  }
}

const payloadSchema = z.strictObject({
  mealId: z.string().regex(/^[1-9]\d*$/),
  mealPublicId: z.string().uuid(),
  userId: z.string().regex(/^[1-9]\d*$/),
  cue: z.enum(['HUNGRY', 'CRAVING', 'OVERATE', 'JUST_BECAUSE']),
  cueDetail: z.enum(['PHYSICAL_HUNGER', 'CRAVINGS', 'STRESS', 'BOREDOM', 'EMOTIONAL_EATING', 'SOCIAL_OCCASION', 'CONVENIENCE', 'OTHER']).nullable(),
  context: z.string().max(1_000).nullable(),
  hungerLevel: z.number().int().min(1).max(5).nullable(),
  moodBefore: z.string().max(80).nullable(),
  moodAfter: z.string().max(80).nullable(),
  revision: z.number().int().positive(),
})

function failureCode(error: unknown): { code: string; retryable: boolean } {
  if (error instanceof UnplannedMealLinkConflictError) return { code: 'LINK_CONFLICT', retryable: false }
  if (error instanceof InvalidOutboxEnvelopeError) return { code: 'OUTBOX_ENVELOPE_MISMATCH', retryable: false }
  if (error instanceof z.ZodError) return { code: 'INVALID_OUTBOX_PAYLOAD', retryable: false }
  if (error instanceof Error && error.name === 'ValidationError') return { code: 'SUPPLEMENT_VALIDATION_FAILED', retryable: false }
  if (error instanceof Error && ['MongoNetworkError', 'MongoServerSelectionError', 'MongoNetworkTimeoutError'].includes(error.name)) {
    return { code: 'MONGO_UNAVAILABLE', retryable: true }
  }
  return { code: 'MONGO_SYNC_FAILED', retryable: true }
}

async function handleClaimedEvent(event: ClaimedOutboxEvent): Promise<void> {
  try {
    const payload = payloadSchema.parse(event.payload) as UnplannedSupplementPayload
    if (payload.mealId !== event.mealId || payload.mealPublicId !== event.mealPublicId || payload.userId !== event.userId || payload.revision !== event.revision) {
      throw new InvalidOutboxEnvelopeError()
    }
    if (event.operation === 'UPSERT') await upsertUnplannedMealSupplement(payload)
    else await tombstoneUnplannedMealSupplement(payload)
    const completed = await completeMealSyncEvent(event)
    if (!completed) {
      logger.warn({ eventId: event.eventId }, 'Meal synchronization result arrived after its outbox claim expired')
    }
  } catch (error) {
    const failure = failureCode(error)
    try {
      const result = await failMealSyncEvent(event, failure.code, failure.retryable, MAX_ATTEMPTS)
      if (result === 'failed') {
        logger.error({ eventId: event.eventId, errorCode: failure.code, attempts: event.attemptCount }, 'Meal supplement synchronization requires operator review')
      } else if (result === 'retry') {
        logger.warn({ eventId: event.eventId, errorCode: failure.code, attempts: event.attemptCount }, 'Meal supplement synchronization will be retried')
      }
    } catch (stateError) {
      logger.error({ eventId: event.eventId, errorName: stateError instanceof Error ? stateError.name : 'UnknownError' }, 'Could not update meal outbox retry state')
    }
  }
}

export async function processPendingMealSyncEvents(limit = BATCH_SIZE): Promise<number> {
  const workerId = randomUUID()
  const events = await claimPendingMealSyncEvents(workerId, limit, CLAIM_LEASE_MS)
  for (const event of events) await handleClaimedEvent(event)
  return events.length
}

export async function processMealSyncEvent(eventId: string): Promise<void> {
  const workerId = randomUUID()
  const events = await claimPendingMealSyncEvents(workerId, 1, CLAIM_LEASE_MS, eventId)
  if (events[0]) await handleClaimedEvent(events[0])
}

export async function readMealSyncState(userId: string, mealPublicId: string) {
  return getMealSyncState(userId, mealPublicId)
}

export async function retryFailedMealSync(eventId: string): Promise<boolean> {
  return retryFailedMealSyncEvent(eventId)
}

let activeStop: (() => Promise<void>) | undefined

export function startUnplannedMealOutboxWorker(): () => Promise<void> {
  if (activeStop) return activeStop

  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight: Promise<void> | undefined
  let lastPollErrorName: string | undefined

  const schedule = () => {
    if (stopped) return
    timer = setTimeout(() => {
      inFlight = processPendingMealSyncEvents()
        .then(() => { lastPollErrorName = undefined })
        .catch((error: unknown) => {
          const errorName = error instanceof Error ? error.name : 'UnknownError'
          if (lastPollErrorName !== errorName) logger.warn({ errorName }, 'Meal outbox poll failed; the next poll will retry')
          lastPollErrorName = errorName
        })
        .finally(() => {
          inFlight = undefined
          schedule()
        })
    }, WORKER_INTERVAL_MS)
  }

  schedule()
  const stop = async () => {
    stopped = true
    if (timer) clearTimeout(timer)
    if (inFlight) await inFlight
    if (activeStop === stop) activeStop = undefined
  }
  activeStop = stop
  return stop
}
