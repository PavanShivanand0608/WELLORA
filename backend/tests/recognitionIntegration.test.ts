import assert from 'node:assert/strict'
import request, { type SuperAgentTest } from 'supertest'
import { after, before, test } from 'node:test'
import { createApp } from '../app/app.js'
import { connectToMongo, disconnectFromMongo } from '../app/database/mongo.js'
import { User, UserSettings } from '../app/models/index.js'
import { dropIsolatedMongoDatabase, isolatedTestConfig } from './helpers.js'

const config = { ...isolatedTestConfig('recognition'), aiServiceUrl: 'http://127.0.0.1:8001', aiUploadMaxBytes: 1_024 }
if (!config.mongoDatabase.endsWith('_test')) throw new Error('Recognition tests require an isolated *_test database.')
const app = createApp(config)
const origin = config.frontendOrigin
const client = request.agent(app)
const password = 'PNWMS-Recognition-Test-Account-2026!'
const labels = ['idli', 'vegetable_dosa', 'dal_rice']
let originalFetch: typeof globalThis.fetch

async function csrf(agent: SuperAgentTest) {
  const response = await agent.get('/api/auth/csrf').set('Origin', origin)
  assert.equal(response.status, 200)
  return response.body.csrfToken as string
}

function predictionResponse() {
  return {
    success: true,
    prediction: { class_index: 0, food_name: labels[0], confidence_percent: 52.2 },
    top_predictions: labels.map((food_name, class_index) => ({ class_index, food_name, confidence_percent: 52.2 - class_index * 10 })),
    notice: 'Classifier notice.',
  }
}

before(async () => {
  await connectToMongo(config)
  await Promise.all([User, UserSettings].map((model) => model.syncIndexes()))
  const token = await csrf(client)
  const registered = await client.post('/api/auth/register').set('Origin', origin).set('X-CSRF-Token', token).send({
    fullName: 'Recognition Test User', email: 'recognition-test@example.test', password, confirmPassword: password,
  })
  assert.equal(registered.status, 201)
  const loginToken = await csrf(client)
  const login = await client.post('/api/auth/login').set('Origin', origin).set('X-CSRF-Token', loginToken).send({ email: 'recognition-test@example.test', password })
  assert.equal(login.status, 200)
  originalFetch = globalThis.fetch
})

after(async () => {
  if (originalFetch) globalThis.fetch = originalFetch
  if (User.db.readyState === 1) {
    await dropIsolatedMongoDatabase(User.db, config.mongoDatabase)
  }
  await disconnectFromMongo()
})

test('authenticated food recognition proxy validates upload and returns only classifier results', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3])
  let fetchCalls = 0
  globalThis.fetch = async (input, init) => {
    fetchCalls += 1
    assert.equal(String(input), 'http://127.0.0.1:8001/predict')
    assert.equal(init?.method, 'POST')
    assert.ok(init?.body instanceof FormData)
    const file = (init.body as FormData).get('file')
    assert.ok(file instanceof Blob)
    assert.equal(file.type, 'image/png')
    return Response.json(predictionResponse())
  }

  const token = await csrf(client)
  const success = await client.post('/api/recognition/predict').set('Origin', origin).set('X-CSRF-Token', token).set('Content-Type', 'image/png').send(png)
  assert.equal(success.status, 200)
  assert.deepEqual(success.body.topPredictions.map((item: { food_name: string }) => item.food_name), labels)
  assert.equal('calories' in success.body, false)
  assert.equal('nutrition' in success.body, false)
  assert.match(success.body.notice, /provisional/)

  const unsupported = await client.post('/api/recognition/predict').set('Origin', origin).set('X-CSRF-Token', token).set('Content-Type', 'image/webp').send(Buffer.from('webp'))
  assert.equal(unsupported.status, 415)
  const mismatch = await client.post('/api/recognition/predict').set('Origin', origin).set('X-CSRF-Token', token).set('Content-Type', 'image/png').send(jpeg)
  assert.equal(mismatch.status, 400)
  const tooLarge = Buffer.concat([png, Buffer.alloc(1_100)])
  const oversized = await client.post('/api/recognition/predict').set('Origin', origin).set('X-CSRF-Token', token).set('Content-Type', 'image/png').send(tooLarge)
  assert.equal(oversized.status, 413)
  assert.equal(fetchCalls, 1)
})

test('food recognition proxy rejects anonymous, CSRF-invalid, and unavailable-AI requests safely', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
  const anonymous = await request(app).post('/api/recognition/predict').set('Origin', origin).set('Content-Type', 'image/png').send(png)
  assert.equal(anonymous.status, 401)
  const noCsrf = await client.post('/api/recognition/predict').set('Origin', origin).set('Content-Type', 'image/png').send(png)
  assert.equal(noCsrf.status, 403)

  globalThis.fetch = async () => { throw new TypeError('upstream connection failed') }
  const token = await csrf(client)
  const unavailable = await client.post('/api/recognition/predict').set('Origin', origin).set('X-CSRF-Token', token).set('Content-Type', 'image/png').send(png)
  assert.equal(unavailable.status, 503)
  assert.equal(unavailable.body.error.code, 'AI_SERVICE_UNAVAILABLE')
  assert.equal(JSON.stringify(unavailable.body).includes('upstream connection failed'), false)
})
