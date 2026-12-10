import { randomUUID } from 'node:crypto'
import { AdminOperationLock } from '../models/AdminOperationLock.js'
import { AppError } from '../utils/AppError.js'

const lockId = 'admin-privilege-change'

export async function withAdminMutationLock<T>(operation: () => Promise<T>): Promise<T> {
  const leaseToken = randomUUID()
  const now = new Date()
  try {
    const acquired = await AdminOperationLock.findOneAndUpdate(
      { _id: lockId, lockedUntil: { $lte: now } },
      { $set: { leaseToken, lockedUntil: new Date(now.getTime() + 5 * 60_000) } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    )
    if (!acquired || acquired.leaseToken !== leaseToken) {
      throw new AppError(409, 'ADMIN_MUTATION_IN_PROGRESS', 'Another administrator change is in progress. Try again shortly.')
    }
  } catch (error) {
    if (error instanceof AppError) throw error
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      throw new AppError(409, 'ADMIN_MUTATION_IN_PROGRESS', 'Another administrator change is in progress. Try again shortly.')
    }
    throw error
  }

  try {
    return await operation()
  } finally {
    await AdminOperationLock.deleteOne({ _id: lockId, leaseToken }).catch(() => undefined)
  }
}
