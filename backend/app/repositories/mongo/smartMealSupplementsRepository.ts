import { SmartMealSupplement } from '../../models/SmartMealSupplement.js'

export interface SmartMealSupplementPayload {
  groupId: string
  groupPublicId: string
  userId: string
  cue: 'HUNGRY' | 'CRAVING' | 'OVERATE' | 'JUST_BECAUSE'
  cueDetail: 'PHYSICAL_HUNGER' | 'CRAVINGS' | 'STRESS' | 'BOREDOM' | 'EMOTIONAL_EATING' | 'SOCIAL_OCCASION' | 'CONVENIENCE' | 'OTHER' | null
  context: string | null
  hungerLevel: number | null
  moodBefore: string | null
  moodAfter: string | null
  revision: number
}

export async function applySmartMealSupplement(payload: SmartMealSupplementPayload, deleted = false): Promise<void> {
  const groupId = BigInt(payload.groupId)
  const ownerId = BigInt(payload.userId)
  const filter = { public_group_id: payload.groupPublicId }
  const existing = await SmartMealSupplement.findOne(filter).setOptions({ useBigInt64: true }).lean()
  if (existing && (BigInt(String(existing.linked_meal_group_id)) !== groupId || BigInt(String(existing.user_id)) !== ownerId)) {
    throw new Error('Smart Meal supplement identity conflict.')
  }
  if (existing && (existing.revision > payload.revision || (existing.revision === payload.revision && existing.sync_state === (deleted ? 'DELETED' : 'ACTIVE')))) return
  const values = {
    public_group_id: payload.groupPublicId,
    linked_meal_group_id: groupId,
    user_id: ownerId,
    cue: payload.cue,
    cue_detail: payload.cueDetail,
    context: payload.context,
    hunger_level: payload.hungerLevel,
    mood_before: payload.moodBefore,
    mood_after: payload.moodAfter,
    revision: payload.revision,
    sync_state: deleted ? 'DELETED' as const : 'ACTIVE' as const,
  }
  await SmartMealSupplement.updateOne(
    existing ? { ...filter, revision: { $lt: payload.revision } } : filter,
    { $set: values },
    { upsert: !existing, runValidators: true, setDefaultsOnInsert: true },
  )
}
