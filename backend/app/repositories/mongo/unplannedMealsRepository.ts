import { UnplannedMeal } from '../../models/UnplannedMeal.js'
import type { UnplannedSupplementPayload } from '../postgres/unplannedMealsRepository.js'

export class UnplannedMealLinkConflictError extends Error {
  readonly code = 'UNPLANNED_MEAL_LINK_CONFLICT'

  constructor() {
    super('A PostgreSQL meal link is already associated with a different MongoDB owner or public ID.')
    this.name = 'UnplannedMealLinkConflictError'
  }
}

function mongoValues(payload: UnplannedSupplementPayload) {
  return {
    public_meal_id: payload.mealPublicId,
    linked_meal_log_id: BigInt(payload.mealId),
    user_id: BigInt(payload.userId),
    cue: payload.cue,
    cue_detail: payload.cueDetail,
    context: payload.context,
    hunger_level: payload.hungerLevel,
    mood_before: payload.moodBefore,
    mood_after: payload.moodAfter,
    revision: payload.revision,
    sync_state: 'ACTIVE' as const,
  }
}

function sameIdentity(existing: { user_id: bigint; public_meal_id: string }, payload: UnplannedSupplementPayload): boolean {
  return existing.user_id === BigInt(payload.userId) && existing.public_meal_id === payload.mealPublicId
}

export async function upsertUnplannedMealSupplement(payload: UnplannedSupplementPayload): Promise<'created' | 'updated' | 'already-current' | 'stale'> {
  const linkedId = BigInt(payload.mealId)
  const existing = await UnplannedMeal.findOne({ linked_meal_log_id: linkedId }).setOptions({ useBigInt64: true }).lean()
  if (existing && !sameIdentity(existing as unknown as { user_id: bigint; public_meal_id: string }, payload)) {
    throw new UnplannedMealLinkConflictError()
  }
  if (existing && (existing.revision > payload.revision || existing.sync_state === 'DELETED')) return 'stale'
  if (existing && existing.revision === payload.revision && existing.sync_state === 'ACTIVE') return 'already-current'

  const query = {
    linked_meal_log_id: linkedId,
    user_id: BigInt(payload.userId),
    public_meal_id: payload.mealPublicId,
  }
  try {
    const result = await UnplannedMeal.updateOne(
      existing ? { ...query, revision: { $lt: payload.revision } } : query,
      { $set: mongoValues(payload), $setOnInsert: { raw_text: null, nlp_metadata: { keywords: [], mood: null } } },
      { upsert: !existing, runValidators: true, setDefaultsOnInsert: true },
    )
    if (!existing && result.upsertedCount === 1) return 'created'
    if (result.modifiedCount === 1) return 'updated'
    return 'stale'
  } catch (error) {
    const duplicate = typeof error === 'object' && error !== null && 'code' in error && error.code === 11000
    if (!duplicate) throw error
    const raced = await UnplannedMeal.findOne({ linked_meal_log_id: linkedId }).setOptions({ useBigInt64: true }).lean()
    if (!raced || !sameIdentity(raced as unknown as { user_id: bigint; public_meal_id: string }, payload)) {
      throw new UnplannedMealLinkConflictError()
    }
    if (raced.revision >= payload.revision || raced.sync_state === 'DELETED') return 'already-current'
    const updated = await UnplannedMeal.updateOne(
      { linked_meal_log_id: linkedId, user_id: BigInt(payload.userId), public_meal_id: payload.mealPublicId, revision: { $lt: payload.revision } },
      { $set: mongoValues(payload) },
      { runValidators: true },
    )
    return updated.modifiedCount ? 'updated' : 'stale'
  }
}

export async function tombstoneUnplannedMealSupplement(payload: Pick<UnplannedSupplementPayload, 'mealId' | 'mealPublicId' | 'userId' | 'revision'>): Promise<boolean> {
  const result = await UnplannedMeal.updateOne(
    {
      linked_meal_log_id: BigInt(payload.mealId),
      user_id: BigInt(payload.userId),
      public_meal_id: payload.mealPublicId,
      revision: { $lt: payload.revision },
    },
    { $set: { revision: payload.revision, sync_state: 'DELETED' } },
    { runValidators: true },
  )
  return result.modifiedCount > 0
}

export async function listUnplannedSupplementsForLinks(linkedMealIds: string[]) {
  if (!linkedMealIds.length) return []
  return UnplannedMeal.find().setOptions({ useBigInt64: true }).where('linked_meal_log_id').in(linkedMealIds.map(BigInt))
    .select('linked_meal_log_id user_id public_meal_id revision sync_state')
    .lean()
}

export async function listUnplannedSupplementPage(afterLinkedMealId: string, limit: number) {
  // Mongoose's Query#gt declaration only accepts number even when the schema
  // path is BSON int64. Keep the value as bigint at runtime to avoid precision
  // loss for PostgreSQL BIGINT identifiers.
  const filter = { linked_meal_log_id: { $gt: BigInt(afterLinkedMealId) } } as unknown as Parameters<typeof UnplannedMeal.find>[0]
  return UnplannedMeal.find(filter).setOptions({ useBigInt64: true })
    .select('linked_meal_log_id user_id public_meal_id revision sync_state')
    .sort({ linked_meal_log_id: 1 })
    .limit(limit)
    .lean()
}

export async function countDuplicateUnplannedSupplementLinks(): Promise<number> {
  const duplicates = await UnplannedMeal.aggregate<{ _id: unknown; count: number }>([
    { $group: { _id: '$linked_meal_log_id', count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $count: 'count' },
  ])
  return duplicates[0]?.count ?? 0
}
