import mongoose, { Schema, type InferSchemaType } from 'mongoose'

const adminOperationLockSchema = new Schema({
  _id: { type: String, required: true },
  leaseToken: { type: String, required: true },
  lockedUntil: { type: Date, required: true },
}, { versionKey: false, collection: 'admin_operation_locks' })

export type AdminOperationLockRecord = InferSchemaType<typeof adminOperationLockSchema>
export const AdminOperationLock = (mongoose.models.AdminOperationLock as mongoose.Model<AdminOperationLockRecord> | undefined)
  ?? mongoose.model<AdminOperationLockRecord>('AdminOperationLock', adminOperationLockSchema)
