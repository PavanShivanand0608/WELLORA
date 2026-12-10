import mongoose, { Schema, type InferSchemaType } from 'mongoose'

const nutrientGoalItemSchema = new Schema({
  key: { type: String, required: true },
  name: { type: String, required: true },
  dailyTarget: { type: Number, default: null },
  unit: { type: String, required: true },
  referenceType: { type: String, enum: ['RDA', 'AI', 'ENERGY_TARGET', 'UPPER_LIMIT_ONLY'], required: true },
  upperLimit: { type: Number, default: null },
  source: { type: String, required: true },
  availability: { type: String, enum: ['AVAILABLE', 'UNAVAILABLE', 'SAFETY_REVIEW'], required: true },
  note: { type: String, default: null },
}, { _id: false })

const userGoalSnapshotSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  dateKey: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  timezone: { type: String, default: 'UTC' },
  referenceStandard: { type: String, required: true },
  referenceVersion: { type: String, required: true },
  calculationMethod: { type: String, required: true },
  medicalDisclaimer: { type: String, default: null },
  assessmentInputs: { type: Schema.Types.Mixed, default: {} },
  goals: { type: [nutrientGoalItemSchema], default: [] },
}, { timestamps: true, versionKey: false })

userGoalSnapshotSchema.index({ userId: 1, dateKey: 1 }, { unique: true })

export type UserGoalSnapshotRecord = InferSchemaType<typeof userGoalSnapshotSchema>
export const UserGoalSnapshot = (mongoose.models.UserGoalSnapshot as mongoose.Model<UserGoalSnapshotRecord> | undefined)
  ?? mongoose.model<UserGoalSnapshotRecord>('UserGoalSnapshot', userGoalSnapshotSchema)
