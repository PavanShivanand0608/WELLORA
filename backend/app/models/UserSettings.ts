import mongoose, { Schema, type InferSchemaType } from 'mongoose'

const goalsSchema = new Schema({
  calories: { type: Number, min: 1 },
  proteinG: { type: Number, min: 1 },
  carbsG: { type: Number, min: 1 },
  fatG: { type: Number, min: 1 },
  fiberG: { type: Number, min: 1 },
  waterGoalMl: { type: Number, min: 250, max: 10000 },
  waterGoalCustomized: { type: Boolean, default: false },
  objectives: { type: [String], default: [] },
}, { _id: false })

const foodPreferencesSchema = new Schema({
  foodStyle: { type: String, enum: ['NOT_SET', 'VEGETARIAN', 'NON_VEGETARIAN', 'VEGAN'], default: 'NOT_SET' },
  allergies: { type: [String], default: [] },
  dietaryPreferences: { type: [String], default: [] },
  foodsToAvoid: { type: [String], default: [] },
  favouriteCategories: { type: [String], default: [] },
}, { _id: false })

const healthAssessmentSchema = new Schema({
  foodPreferencesReviewed: { type: Boolean, default: false },
  pregnancyStatus: { type: String, enum: ['NO', 'YES', 'PREFER_NOT_TO_SAY'] },
  relevantConditionStatus: { type: String, enum: ['NO', 'YES', 'PREFER_NOT_TO_SAY'] },
  bodyGoal: { type: String, enum: ['LEAN', 'BULK', 'MAINTAIN', 'IMPROVE_FITNESS'] },
  workoutDuration: { type: String, enum: ['NONE', 'UNDER_30_MIN', '30_TO_60_MIN', '1_TO_2_HOURS', '2_TO_3_HOURS', 'OVER_3_HOURS'] },
  workoutDaysPerWeek: { type: Number, min: 0, max: 7, validate: Number.isInteger },
  goalType: { type: String, enum: ['LOSE', 'MAINTAIN', 'GAIN'] },
  targetWeightKg: { type: Number, min: 1, max: 500 },
  targetTimelineWeeks: { type: Number, min: 1, max: 520 },
}, { _id: false })

const reminderPreferencesSchema = new Schema({
  notificationsEnabled: { type: Boolean, default: true },
  mealReminderEnabled: { type: Boolean, default: false },
  mealReminderTime: { type: String, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  hydrationReminderEnabled: { type: Boolean, default: false },
  hydrationReminderTime: { type: String, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  timezone: { type: String, trim: true, default: 'UTC', maxlength: 80 },
  theme: { type: String, enum: ['LIGHT'], default: 'LIGHT' },
}, { _id: false })

const userSettingsSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  goals: { type: goalsSchema, default: () => ({}) },
  foodPreferences: { type: foodPreferencesSchema, default: () => ({}) },
  healthAssessment: { type: healthAssessmentSchema, default: () => ({}) },
  applicationPreferences: { type: reminderPreferencesSchema, default: () => ({}) },
}, { timestamps: true, versionKey: false })

userSettingsSchema.index({ userId: 1 }, { unique: true })

export type UserSettingsRecord = InferSchemaType<typeof userSettingsSchema>
export const UserSettings = (mongoose.models.UserSettings as mongoose.Model<UserSettingsRecord> | undefined) ?? mongoose.model<UserSettingsRecord>('UserSettings', userSettingsSchema)
