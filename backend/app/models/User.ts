import mongoose, { Schema, type InferSchemaType } from 'mongoose'

const userSchema = new Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['user', 'admin'], required: true, default: 'user' },
  isActive: { type: Boolean, required: true, default: true },
  deletionPending: { type: Boolean, required: true, default: false, select: false },
  pendingRelationalUserId: { type: String, select: false },
  passwordResetTokenHash: { type: String, select: false },
  passwordResetExpiresAt: { type: Date, select: false },
  // Date-only string avoids timezone shifts for a calendar date of birth.
  dateOfBirth: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  age: { type: Number, min: 1, max: 120 },
  gender: { type: String, trim: true, maxlength: 80 },
  sexForEquation: { type: String, enum: ['FEMALE', 'MALE', 'PREFER_NOT_TO_SAY'] },
  heightCm: { type: Number, min: 50, max: 250 },
  weightKg: { type: Number, min: 1, max: 500 },
  activityLevel: { type: String, enum: ['LOW', 'MODERATE', 'HIGH', 'SEDENTARY', 'LIGHTLY_ACTIVE', 'MODERATELY_ACTIVE', 'VERY_ACTIVE', 'EXTRA_ACTIVE'] },
}, { timestamps: true, versionKey: false })

userSchema.index({ email: 1 }, { unique: true })
userSchema.index({ passwordResetTokenHash: 1 }, { unique: true, sparse: true })
userSchema.index({ role: 1, isActive: 1 })

export type UserRecord = InferSchemaType<typeof userSchema>
export const User = (mongoose.models.User as mongoose.Model<UserRecord> | undefined) ?? mongoose.model<UserRecord>('User', userSchema)
