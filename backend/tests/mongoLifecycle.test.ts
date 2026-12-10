import assert from 'node:assert/strict'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import { createApp } from '../app/app.js'
import { connectToMongo, disconnectFromMongo, isMongoConnected } from '../app/database/mongo.js'
import { dropIsolatedMongoDatabase, isolatedTestConfig } from './helpers.js'

const backendDirectory = process.cwd()
const serverEntry = resolve(backendDirectory, 'app/server.ts')
const testJwtSecret = 'pnwms-isolated-lifecycle-test-secret-001'

async function getUnusedPort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Could not reserve a local test port.')
  const port = address.port
  await new Promise<void>((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()))
  return port
}

function isolatedServerEnvironment(options: {
  mongoPort: number
  database: string
  apiPort: number
  timeoutMs: number
}): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env, DOTENV_CONFIG_PATH: '/dev/null' }
  for (const key of Object.keys(environment)) {
    if (key.startsWith('MONGODB_') || key.startsWith('POSTGRES_') || key.startsWith('JWT_')) delete environment[key]
  }
  Object.assign(environment, {
    MONGODB_URI: `mongodb://127.0.0.1:${options.mongoPort}`,
    MONGODB_DATABASE: options.database,
    MONGODB_SERVER_SELECTION_TIMEOUT_MS: String(options.timeoutMs),
    BACKEND_HOST: '127.0.0.1',
    BACKEND_PORT: String(options.apiPort),
    APP_ENV: 'test',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    LOG_LEVEL: 'info',
    JWT_SECRET: testJwtSecret,
    JWT_ALGORITHM: 'HS256',
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: '5',
  })
  return environment
}

function startBackend(environment: NodeJS.ProcessEnv): { child: ChildProcessWithoutNullStreams; output: () => string } {
  const child = spawn(process.execPath, ['--import', 'tsx', serverEntry], {
    cwd: backendDirectory,
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let outputText = ''
  child.stdout.on('data', (chunk: Buffer) => { outputText += chunk.toString() })
  child.stderr.on('data', (chunk: Buffer) => { outputText += chunk.toString() })
  return { child, output: () => outputText }
}

async function waitForExit(child: ChildProcessWithoutNullStreams, timeoutMs: number): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  let timer: NodeJS.Timeout | undefined
  try {
    const result = await Promise.race([
      once(child, 'exit').then(([code, signal]) => ({ code: code as number | null, signal: signal as NodeJS.Signals | null })),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Backend child did not exit within ${timeoutMs}ms.`)), timeoutMs)
      }),
    ])
    return result
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function waitForHttp(url: string, child: ChildProcessWithoutNullStreams, getOutput: () => string): Promise<Response> {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Backend exited before readiness: ${getOutput()}`)
    try {
      const response = await fetch(url)
      if (response.ok) return response
    } catch {
      // The listener is expected to be unavailable while startup is connecting.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 50))
  }
  throw new Error(`Backend did not become ready: ${getOutput()}`)
}

test('Mongo connection is shared, API readiness follows disconnect/reconnect, and only the isolated DB is cleaned', { timeout: 30_000 }, async () => {
  const config = isolatedTestConfig('mongo_lifecycle')
  try {
    await Promise.all([connectToMongo(config), connectToMongo(config)])
    assert.equal(isMongoConnected(), true)
    assert.equal(mongoose.connection.name, config.mongoDatabase)

    const app = createApp(config)
    assert.equal((await request(app).get('/api/health/db')).status, 200)
    assert.equal((await request(app).get('/api/auth/me')).status, 401)

    await disconnectFromMongo()
    assert.equal(isMongoConnected(), false)
    assert.equal((await request(app).get('/api/health')).status, 200)
    assert.equal((await request(app).get('/api/health/db')).status, 503)
    const disconnectedRequest = await request(app).get('/api/auth/me')
    assert.equal(disconnectedRequest.status, 503)
    assert.equal(disconnectedRequest.body.error.code, 'MONGODB_UNAVAILABLE')

    await connectToMongo(config)
    assert.equal(isMongoConnected(), true)
    assert.equal((await request(app).get('/api/health/db')).status, 200)
    assert.equal((await request(app).get('/api/auth/me')).status, 401)
  } finally {
    if (mongoose.connection.readyState === 1) {
      const db = mongoose.connection.db
      assert.ok(db)
      const userCount = await db.collection('users').countDocuments({})
      assert.equal(userCount, 0, 'lifecycle tests must not create user records')
      await dropIsolatedMongoDatabase(db, config.mongoDatabase)
    }
    await disconnectFromMongo()
  }
})

test('backend does not listen when its initial MongoDB connection fails', { timeout: 20_000 }, async () => {
  const mongoPort = await getUnusedPort()
  const apiPort = await getUnusedPort()
  const database = isolatedTestConfig('startup_failure').mongoDatabase
  const { child, output } = startBackend(isolatedServerEnvironment({ mongoPort, database, apiPort, timeoutMs: 2_500 }))

  try {
    let apiRespondedBeforeMongo = false
    const startupObservationEnd = Date.now() + 1_200
    while (Date.now() < startupObservationEnd && child.exitCode === null) {
      try {
        await fetch(`http://127.0.0.1:${apiPort}/api/health`, { signal: AbortSignal.timeout(100) })
        apiRespondedBeforeMongo = true
        break
      } catch {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 25))
      }
    }
    assert.equal(apiRespondedBeforeMongo, false, 'HTTP must remain unavailable during initial database connection')

    const exit = await waitForExit(child, 10_000)
    assert.equal(exit.code, 1)
    assert.match(output(), /Initial MongoDB connection failed/)
    assert.match(output(), /WELLORA API failed to start/)
    assert.equal(output().includes(`mongodb://127.0.0.1:${mongoPort}`), false)
    assert.equal(output().includes(testJwtSecret), false)
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL')
  }
})

test('backend starts after isolated MongoDB connects and shuts down cleanly on SIGTERM', { timeout: 30_000 }, async () => {
  const apiPort = await getUnusedPort()
  const config = isolatedTestConfig('mongo_shutdown')
  const mongoPort = Number(new URL(config.mongoUri).port || 27017)
  const { child, output } = startBackend(isolatedServerEnvironment({ mongoPort, database: config.mongoDatabase, apiPort, timeoutMs: 3_000 }))

  try {
    const healthResponse = await waitForHttp(`http://127.0.0.1:${apiPort}/api/health/db`, child, output)
    const health = await healthResponse.json() as { status: string; dependencies: { mongodb: string } }
    assert.equal(health.status, 'ok')
    assert.equal(health.dependencies.mongodb, 'connected')

    const unauthenticated = await fetch(`http://127.0.0.1:${apiPort}/api/auth/me`)
    assert.equal(unauthenticated.status, 401, 'Mongo-backed routes should proceed after MongoDB is ready')

    child.kill('SIGTERM')
    const exit = await waitForExit(child, 15_000)
    assert.equal(exit.code, 0, output())
    assert.match(output(), /Graceful shutdown started/)
    assert.match(output(), /MongoDB connection closed/)
    assert.equal(output().includes(testJwtSecret), false)

    await mongoose.connect(config.mongoUri, {
      dbName: config.mongoDatabase,
      serverSelectionTimeoutMS: config.mongoServerSelectionTimeoutMs,
      autoIndex: false,
      bufferCommands: false,
    })
    assert.equal(mongoose.connection.name, config.mongoDatabase)
    assert.equal(await mongoose.connection.db!.collection('users').countDocuments({}), 0)
    await dropIsolatedMongoDatabase(mongoose.connection.db!, config.mongoDatabase)
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL')
    await mongoose.disconnect().catch(() => {})
  }
})
