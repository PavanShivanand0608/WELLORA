import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { logger } from '../config/logger.js'
import { applySmartMealSupplement } from '../repositories/mongo/smartMealSupplementsRepository.js'
import { claimSmartMealGroupEvents, completeSmartMealGroupEvent, failSmartMealGroupEvent, type ClaimedSmartMealGroupEvent } from '../repositories/postgres/smartMealGroupOutboxRepository.js'

const batchSize = 4
const maxAttempts = 8
const claimLeaseMs = 30_000
const pollIntervalMs = 1_500
const payloadSchema = z.strictObject({
  groupId: z.string().regex(/^[1-9]\d*$/), groupPublicId: z.string().uuid(), userId: z.string().regex(/^[1-9]\d*$/),
  cue: z.enum(['HUNGRY', 'CRAVING', 'OVERATE', 'JUST_BECAUSE']),
  cueDetail: z.enum(['PHYSICAL_HUNGER', 'CRAVINGS', 'STRESS', 'BOREDOM', 'EMOTIONAL_EATING', 'SOCIAL_OCCASION', 'CONVENIENCE', 'OTHER']).nullable(),
  context: z.string().max(1_000).nullable(), hungerLevel: z.number().int().min(1).max(5).nullable(),
  moodBefore: z.string().max(80).nullable(), moodAfter: z.string().max(80).nullable(), revision: z.number().int().positive(),
})

async function processEvent(event: ClaimedSmartMealGroupEvent) {
  try {
    const payload = payloadSchema.parse(event.payload)
    if (payload.groupId !== event.groupId || payload.groupPublicId !== event.groupPublicId || payload.userId !== event.userId || payload.revision !== event.revision) {
      throw new Error('Smart Meal group outbox envelope mismatch.')
    }
    await applySmartMealSupplement(payload, event.operation === 'DELETE')
    await completeSmartMealGroupEvent(event)
  } catch (error) {
    const retryable = !(error instanceof z.ZodError) && !(error instanceof Error && error.message.includes('envelope mismatch'))
    const code = error instanceof z.ZodError ? 'INVALID_GROUP_OUTBOX_PAYLOAD' : retryable ? 'MONGO_GROUP_SYNC_FAILED' : 'GROUP_OUTBOX_ENVELOPE_MISMATCH'
    await failSmartMealGroupEvent(event, code, retryable, maxAttempts)
    if (!retryable || event.attemptCount >= maxAttempts) logger.error({ eventId: event.eventId, errorCode: code }, 'Smart Meal group supplement synchronization requires review')
  }
}

export async function processSmartMealGroupOutbox(limit = batchSize): Promise<number> {
  const events = await claimSmartMealGroupEvents(randomUUID(), limit, claimLeaseMs)
  for (const event of events) await processEvent(event)
  return events.length
}

let activeStop: (() => Promise<void>) | undefined
export function startSmartMealGroupOutboxWorker(): () => Promise<void> {
  if (activeStop) return activeStop
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight: Promise<void> | undefined
  let lastErrorName: string | undefined
  const schedule = () => {
    if (stopped) return
    timer = setTimeout(() => {
      inFlight = processSmartMealGroupOutbox().then(() => { lastErrorName = undefined }).catch((error: unknown) => {
        const errorName = error instanceof Error ? error.name : 'UnknownError'
        if (lastErrorName !== errorName) logger.warn({ errorName }, 'Smart Meal group outbox poll failed; next poll will retry')
        lastErrorName = errorName
      }).finally(() => { inFlight = undefined; schedule() })
    }, pollIntervalMs)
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
