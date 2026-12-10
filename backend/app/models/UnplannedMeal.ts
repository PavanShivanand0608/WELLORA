import mongoose, { Schema, type InferSchemaType } from 'mongoose'

const nlpMetadataSchema = new Schema({
  keywords: { type: [String], default: [] },
  mood: { type: String, default: null, maxlength: 80 },
}, { _id: false, versionKey: false })

const unplannedMealSchema = new Schema({
  public_meal_id: { type: String, required: true, immutable: true, match: /^[0-9a-f-]{36}$/i },
  linked_meal_log_id: { type: Schema.Types.BigInt, required: true, immutable: true },
  user_id: { type: Schema.Types.BigInt, required: true, immutable: true },
  cue: { type: String, enum: ['HUNGRY', 'CRAVING', 'OVERATE', 'JUST_BECAUSE'], required: true },
  cue_detail: { type: String, enum: ['PHYSICAL_HUNGER', 'CRAVINGS', 'STRESS', 'BOREDOM', 'EMOTIONAL_EATING', 'SOCIAL_OCCASION', 'CONVENIENCE', 'OTHER'], default: null },
  context: { type: String, default: null, maxlength: 1_000 },
  hunger_level: { type: Number, min: 1, max: 5, validate: (value: number | null | undefined) => value == null || Number.isInteger(value), default: null },
  mood_before: { type: String, default: null, maxlength: 80 },
  mood_after: { type: String, default: null, maxlength: 80 },
  raw_text: { type: String, default: null, maxlength: 2_000 },
  nlp_metadata: { type: nlpMetadataSchema, default: () => ({}) },
  revision: { type: Number, required: true, min: 1, default: 1 },
  sync_state: { type: String, enum: ['PENDING', 'ACTIVE', 'DELETED'], required: true, default: 'PENDING' },
}, {
  collection: 'unplanned_meals',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: 'throw',
})

unplannedMealSchema.index({ linked_meal_log_id: 1 }, { unique: true, name: 'unplanned_meals_linked_meal_log_id_key' })
unplannedMealSchema.index({ user_id: 1, created_at: -1 }, { name: 'unplanned_meals_user_created_at_idx' })

export type UnplannedMealRecord = InferSchemaType<typeof unplannedMealSchema>
export const UnplannedMeal = (mongoose.models.UnplannedMeal as mongoose.Model<UnplannedMealRecord> | undefined)
  ?? mongoose.model<UnplannedMealRecord>('UnplannedMeal', unplannedMealSchema)
