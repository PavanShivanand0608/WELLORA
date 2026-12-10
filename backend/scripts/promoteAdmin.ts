import 'dotenv/config'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { loadConfig } from '../app/config/env.js'
import { connectToMongo, disconnectFromMongo } from '../app/database/mongo.js'
import { AdminActivity } from '../app/models/AdminActivity.js'
import { User } from '../app/models/User.js'
import { withAdminMutationLock } from '../app/services/adminOperationLockService.js'

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

async function main(): Promise<void> {
  const email = normalizeEmail(process.argv[2] ?? '')
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Usage: npm run admin:promote -- registered.user@example.com')
  }

  await connectToMongo(loadConfig())
  try {
    const user = await User.findOne({ email }).select('email role isActive')
    if (!user) throw new Error('No registered user was found for that email.')
    if (user.role === 'admin') {
      stdout.write('This account is already an administrator; no changes were made.\n')
      return
    }
    if (user.isActive === false) throw new Error('The account is disabled. Activate it before administrator promotion.')

    const readline = createInterface({ input: stdin, output: stdout })
    let confirmation: string
    try {
      confirmation = await readline.question(`Type PROMOTE ${email} TO ADMIN to continue: `)
    } finally {
      readline.close()
    }
    if (confirmation.trim() !== `PROMOTE ${email} TO ADMIN`) {
      throw new Error('Confirmation did not match; no changes were made.')
    }

    await withAdminMutationLock(async () => {
      const result = await User.updateOne({ _id: user._id, role: { $ne: 'admin' }, isActive: true }, { $set: { role: 'admin' } })
      if (result.modifiedCount !== 1) throw new Error('The account changed during confirmation. Review its current role and try again.')
      await AdminActivity.create({
        actorUserId: user._id,
        action: 'user.promoted',
        resourceType: 'user',
        resourceId: user._id.toString(),
        metadata: { email, previousRole: 'user', role: 'admin', source: 'cli' },
      })
    })
    stdout.write(`Administrator role granted to ${email}.\n`)
  } finally {
    await disconnectFromMongo()
  }
}

main().catch((error: unknown) => {
  const safeMessages = new Set([
    'Usage: npm run admin:promote -- registered.user@example.com',
    'No registered user was found for that email.',
    'This account is already an administrator; no changes were made.',
    'The account is disabled. Activate it before administrator promotion.',
    'Confirmation did not match; no changes were made.',
    'The account changed during confirmation. Review its current role and try again.',
  ])
  const message = error instanceof Error && safeMessages.has(error.message)
    ? error.message
    : 'Administrator promotion failed. Check service availability and retry; connection details were not logged.'
  console.error(message)
  process.exitCode = 1
})
