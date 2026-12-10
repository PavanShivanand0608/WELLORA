import mongoose, { Schema, type InferSchemaType } from 'mongoose'

const adminActivitySchema = new Schema({
  actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  action: { type: String, required: true, trim: true, maxlength: 80 },
  resourceType: { type: String, required: true, trim: true, maxlength: 60 },
  resourceId: { type: String, required: true, trim: true, maxlength: 160 },
  metadata: { type: Schema.Types.Mixed, default: () => ({}) },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false })

adminActivitySchema.index({ createdAt: -1, _id: -1 })
adminActivitySchema.index({ actorUserId: 1, createdAt: -1 })

export type AdminActivityRecord = InferSchemaType<typeof adminActivitySchema>
export const AdminActivity = (mongoose.models.AdminActivity as mongoose.Model<AdminActivityRecord> | undefined)
  ?? mongoose.model<AdminActivityRecord>('AdminActivity', adminActivitySchema)
