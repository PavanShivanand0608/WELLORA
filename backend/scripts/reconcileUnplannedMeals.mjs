import 'dotenv/config'
import { loadConfig } from '../dist/config/env.js'
import { closePostgresPool, connectToPostgres } from '../dist/database/postgres.js'
import { connectToMongo, disconnectFromMongo } from '../dist/database/mongo.js'
import { cleanupExpiredUnplannedMealIdempotencyKeys, reconcileUnplannedMealState, retryFailedUnplannedMealOutboxEvent } from '../dist/services/unplannedMealReconciliationService.js'
import { processPendingMealSyncEvents } from '../dist/services/unplannedMealOutboxService.js'

function safeError(error) {
  const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : 'UnknownError'
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined
  return code ? `${name} (${code})` : name
}

const [command = '--report', argument] = process.argv.slice(2)
const apply = process.argv.includes('--apply')
const confirmation = process.argv.find((value) => value.startsWith('--confirm-database='))?.slice('--confirm-database='.length)
const eventIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
let connectedToMongo = false

try {
  const config = loadConfig()
  if (!config.postgres) throw new Error('PostgreSQL is not configured.')
  if (!['--report', '--repair-missing', '--retry-failed', '--cleanup-expired'].includes(command)) {
    throw new Error('Usage: npm run db:reconcile:unplanned -- [--report|--repair-missing|--retry-failed UUID|--cleanup-expired] [--apply --confirm-database=NAME]')
  }
  if (command === '--retry-failed' && (!argument || !eventIdPattern.test(argument))) {
    throw new Error('--retry-failed requires an outbox event UUID.')
  }
  if (command !== '--report' && (!apply || confirmation !== config.postgres.database)) {
    throw new Error('Mutating reconciliation requires --apply and --confirm-database matching the configured database name.')
  }

  await connectToPostgres(config.postgres)
  await connectToMongo(config)
  connectedToMongo = true

  if (command === '--retry-failed') {
    const retried = await retryFailedUnplannedMealOutboxEvent(argument)
    console.log(JSON.stringify({ database: config.postgres.database, retried }))
  } else if (command === '--cleanup-expired') {
    const removedIdempotencyKeys = await cleanupExpiredUnplannedMealIdempotencyKeys()
    console.log(JSON.stringify({ database: config.postgres.database, removedIdempotencyKeys }))
  } else {
    const report = await reconcileUnplannedMealState({ repairMissing: command === '--repair-missing' && apply })
    if (command === '--repair-missing' && report.repairsQueued > 0) {
      await processPendingMealSyncEvents()
    }
    console.log(JSON.stringify({ database: config.postgres.database, mode: command, report }, null, 2))
  }
} catch (error) {
  console.error(`Unplanned-meal reconciliation failed (${safeError(error)}). No credentials or meal details were logged.`)
  process.exitCode = 1
} finally {
  if (connectedToMongo) await disconnectFromMongo().catch(() => { process.exitCode = 1 })
  await closePostgresPool().catch(() => { process.exitCode = 1 })
}
