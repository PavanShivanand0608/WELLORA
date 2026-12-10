import mongoose, { Schema, type InferSchemaType } from 'mongoose'

const adminSetupStateSchema = new Schema({
  _id: { type: String, required: true },
  status: { type: String, enum: ['in_progress', 'completed'], required: true },
  adminUserId: { type: Schema.Types.ObjectId, ref: 'User' },
  startedAt: { type: Date, required: true },
  completedAt: { type: Date },
}, { versionKey: false, collection: 'admin_setup_state' })

export type AdminSetupStateRecord = InferSchemaType<typeof adminSetupStateSchema>
export const AdminSetupState = (mongoose.models.AdminSetupState as mongoose.Model<AdminSetupStateRecord> | undefined)
  ?? mongoose.model<AdminSetupStateRecord>('AdminSetupState', adminSetupStateSchema)
