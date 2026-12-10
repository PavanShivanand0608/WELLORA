import mongoose, { Schema, type InferSchemaType } from 'mongoose'

const smartMealSupplementSchema = new Schema({
  public_group_id: { type: String, required: true, immutable: true, match: /^[0-9a-f-]{36}$/i },
  linked_meal_group_id: { type: Schema.Types.BigInt, required: true, immutable: true },
  user_id: { type: Schema.Types.BigInt, required: true, immutable: true },
  cue: { type: String, enum: ['HUNGRY', 'CRAVING', 'OVERATE', 'JUST_BECAUSE'], required: true },
  cue_detail: { type: String, enum: ['PHYSICAL_HUNGER', 'CRAVINGS', 'STRESS', 'BOREDOM', 'EMOTIONAL_EATING', 'SOCIAL_OCCASION', 'CONVENIENCE', 'OTHER'], default: null },
  context: { type: String, default: null, maxlength: 1_000 },
  hunger_level: { type: Number, min: 1, max: 5, validate: (value: number | null | undefined) => value == null || Number.isInteger(value), default: null },
  mood_before: { type: String, default: null, maxlength: 80 },
  mood_after: { type: String, default: null, maxlength: 80 },
  revision: { type: Number, required: true, min: 1 },
  sync_state: { type: String, enum: ['ACTIVE', 'DELETED'], required: true },
}, {
  collection: 'smart_meal_supplements',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: 'throw',
})

smartMealSupplementSchema.index({ public_group_id: 1 }, { unique: true, name: 'smart_meal_supplements_public_group_id_key' })
smartMealSupplementSchema.index({ user_id: 1, updated_at: -1 }, { name: 'smart_meal_supplements_user_updated_at_idx' })

export type SmartMealSupplementRecord = InferSchemaType<typeof smartMealSupplementSchema>
export const SmartMealSupplement = (mongoose.models.SmartMealSupplement as mongoose.Model<SmartMealSupplementRecord> | undefined)
  ?? mongoose.model<SmartMealSupplementRecord>('SmartMealSupplement', smartMealSupplementSchema)
