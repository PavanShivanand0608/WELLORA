import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import request, { type SuperAgentTest } from 'supertest'
import { after, before, test } from 'node:test'
import { createApp } from '../app/app.js'
import { connectToMongo, disconnectFromMongo } from '../app/database/mongo.js'
import { AdminActivity } from '../app/models/AdminActivity.js'
import { AdminOperationLock } from '../app/models/AdminOperationLock.js'
import { AdminSetupState } from '../app/models/AdminSetupState.js'
import { Meal } from '../app/models/Meal.js'
import { Nutrition } from '../app/models/Nutrition.js'
import { RecommendationFeedback } from '../app/models/RecommendationFeedback.js'
import { User } from '../app/models/User.js'
import { UserSettings } from '../app/models/UserSettings.js'
import { verifyPassword } from '../app/services/passwordService.js'
import { dropIsolatedMongoDatabase, isolatedTestConfig } from './helpers.js'

const adminSetupSecret = 'one-time-admin-setup-secret-for-integration-tests'
const adminTestConfig = { ...isolatedTestConfig('admin_rbac'), adminSetupSecret }
if (!adminTestConfig.mongoDatabase.endsWith('_test')) throw new Error('Admin integration tests require an isolated *_test database.')
const app = createApp(adminTestConfig)
const origin = adminTestConfig.frontendOrigin
const password = 'Wellora-Admin-Test-Password-2026!'

async function csrf(client: SuperAgentTest): Promise<string> {
  const response = await client.get('/api/auth/csrf').set('Origin', origin)
  assert.equal(response.status, 200)
  return response.body.csrfToken as string
}

async function sendJson(client: SuperAgentTest, method: 'post' | 'patch' | 'put' | 'delete', path: string, body: unknown) {
  const token = await csrf(client)
  return client[method](path).set('Origin', origin).set('X-CSRF-Token', token).send(body)
}

async function setupFirstAdmin(client: SuperAgentTest, email: string, secret = adminSetupSecret) {
  const token = await csrf(client)
  return client.post('/api/auth/first-admin')
    .set('Origin', origin)
    .set('X-CSRF-Token', token)
    .set('X-Admin-Setup-Secret', secret)
    .send({ fullName: 'Site Administrator', email, password, confirmPassword: password })
}

async function register(client: SuperAgentTest, email: string, fullName: string) {
  const response = await sendJson(client, 'post', '/api/auth/register', { fullName, email, password, confirmPassword: password })
  assert.equal(response.status, 201)
  const login = await sendJson(client, 'post', '/api/auth/login', { email, password })
  assert.equal(login.status, 200)
  return login.body.user as { id: string; email: string; role: string }
}

before(async () => {
  await connectToMongo(adminTestConfig)
  await Promise.all([User, UserSettings, Meal, Nutrition, RecommendationFeedback, AdminActivity, AdminOperationLock, AdminSetupState].map((model) => model.syncIndexes()))
})

after(async () => {
  if (User.db.readyState === 1) {
    await dropIsolatedMongoDatabase(User.db, adminTestConfig.mongoDatabase)
  }
  await disconnectFromMongo()
})

test('admin RBAC uses MongoDB roles, protects account operations, and preserves audit records', async (t) => {
  const publicClient = request.agent(app)
  const adminClient = request.agent(app)
  const userClient = request.agent(app)
  let adminId = ''
  let firstAdminId = ''
  let normalUserId = ''

  await t.test('first administrator setup requires the secret and is atomic under concurrent requests', async () => {
    const unauthenticatedMe = await request(app).get('/api/auth/me').set('Origin', origin)
    assert.equal(unauthenticatedMe.status, 401)
    assert.equal(unauthenticatedMe.body.error.code, 'AUTHENTICATION_REQUIRED')

    const initialStatus = await request(app).get('/api/auth/first-admin').set('Origin', origin)
    assert.equal(initialStatus.status, 200)
    assert.deepEqual(initialStatus.body, {
      setupConfigured: true,
      setupCompleted: false,
      setupInProgress: false,
      setupAvailable: true,
      message: 'First administrator setup is available.',
    })

    const unconfiguredApp = createApp({ ...adminTestConfig, adminSetupSecret: undefined })
    const unconfiguredStatus = await request(unconfiguredApp).get('/api/auth/first-admin').set('Origin', origin)
    assert.equal(unconfiguredStatus.status, 200)
    assert.equal(unconfiguredStatus.body.setupConfigured, false)
    assert.equal(unconfiguredStatus.body.setupAvailable, false)
    assert.match(unconfiguredStatus.body.message, /not configured/)
    const unconfiguredSetup = await setupFirstAdmin(request.agent(unconfiguredApp), 'unconfigured.admin@example.test')
    assert.equal(unconfiguredSetup.status, 503)
    assert.equal(unconfiguredSetup.body.error.code, 'ADMIN_SETUP_NOT_CONFIGURED')

    const invalidSecret = await setupFirstAdmin(request.agent(app), 'site.admin@example.test', 'wrong-setup-secret')
    assert.equal(invalidSecret.status, 403)
    assert.equal(invalidSecret.body.error.code, 'ADMIN_SETUP_SECRET_INVALID')
    assert.equal(await User.countDocuments({ role: 'admin' }), 0)
    assert.equal(JSON.stringify(invalidSecret.body).includes(adminSetupSecret), false)

    const strictFieldsToken = await csrf(publicClient)
    const strictRejected = await publicClient.post('/api/auth/first-admin')
      .set('Origin', origin)
      .set('X-CSRF-Token', strictFieldsToken)
      .set('X-Admin-Setup-Secret', adminSetupSecret)
      .send({ fullName: 'Site Administrator', email: 'strict.admin@example.test', password, confirmPassword: password, role: 'admin' })
    assert.equal(strictRejected.status, 400)
    assert.equal(await User.countDocuments({ role: 'admin' }), 0)

    const preflight = await request(app).options('/api/auth/first-admin')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-csrf-token,x-admin-setup-secret')
    assert.equal(preflight.status, 204)
    assert.match(preflight.headers['access-control-allow-headers'] as string, /x-admin-setup-secret/i)

    const attempts = await Promise.all([
      setupFirstAdmin(request.agent(app), 'site.admin@example.test'),
      setupFirstAdmin(request.agent(app), 'site.admin@example.test'),
    ])
    assert.deepEqual(attempts.map((response) => response.status).sort(), [201, 409])
    assert.equal(await User.countDocuments({ role: 'admin' }), 1)

    const stored = await User.findOne({ email: 'site.admin@example.test' }).select('+passwordHash')
    assert.ok(stored)
    firstAdminId = stored._id.toString()
    assert.equal(stored.role, 'admin')
    assert.notEqual(stored.passwordHash, password)
    assert.equal(await verifyPassword(password, stored.passwordHash), true)
    assert.equal((await AdminSetupState.findById('initial-administrator'))?.status, 'completed')
    const completedStatus = await request(app).get('/api/auth/first-admin').set('Origin', origin)
    assert.equal(completedStatus.status, 200)
    assert.equal(completedStatus.body.setupConfigured, true)
    assert.equal(completedStatus.body.setupCompleted, true)
    assert.equal(completedStatus.body.setupAvailable, false)

    const duplicate = await setupFirstAdmin(request.agent(app), 'second.admin@example.test')
    assert.equal(duplicate.status, 409)
    assert.equal(duplicate.body.error.code, 'ADMIN_SETUP_ALREADY_COMPLETED')
    assert.equal(await User.countDocuments({ role: 'admin' }), 1)

    const adminSession = request.agent(app)
    const login = await sendJson(adminSession, 'post', '/api/auth/admin-login', { email: stored.email, password })
    assert.equal(login.status, 200)
    assert.equal(login.body.user.role, 'admin')
    assert.equal((await adminSession.get('/api/admin/dashboard').set('Origin', origin)).status, 200)
    const logout = await sendJson(adminSession, 'post', '/api/auth/logout', {})
    assert.equal(logout.status, 200)
    assert.equal((await adminSession.get('/api/admin/dashboard').set('Origin', origin)).status, 401)
  })

  await t.test('registration forces user role and rejects role mass assignment', async () => {
    const token = await csrf(publicClient)
    const rejected = await publicClient.post('/api/auth/register').set('Origin', origin).set('X-CSRF-Token', token).send({
      fullName: 'Attempted Admin', email: 'attempt.admin@example.test', password, confirmPassword: password, role: 'admin',
    })
    assert.equal(rejected.status, 400)
    const user = await register(publicClient, 'regular.admin-test@example.test', 'Regular Test User')
    assert.equal(user.role, 'user')
    const stored = await User.findById(user.id)
    assert.equal(stored?.role, 'user')
  })

  await t.test('admin routes return 401 without a session and 403 to normal accounts', async () => {
    const unauthenticated = await request(app).get('/api/admin/dashboard').set('Origin', origin)
    assert.equal(unauthenticated.status, 401)
    assert.equal(unauthenticated.body.error.code, 'AUTHENTICATION_REQUIRED')

    await register(userClient, 'normal.user@example.test', 'Normal User')
    const forbidden = await userClient.get('/api/admin/dashboard').set('Origin', origin)
    assert.equal(forbidden.status, 403)
    assert.equal(forbidden.body.error.code, 'ADMIN_ACCESS_REQUIRED')
    const forbiddenLogs = await userClient.get('/api/admin/activity-logs').set('Origin', origin)
    assert.equal(forbiddenLogs.status, 403)
    assert.equal(forbiddenLogs.body.error.code, 'ADMIN_ACCESS_REQUIRED')

    const profileRole = await sendJson(userClient, 'put', '/api/profile', { role: 'admin' })
    assert.equal(profileRole.status, 400)

    const csrfToken = await csrf(userClient)
    const selfPromotion = await userClient.patch(`/api/admin/users/${(await User.findOne({ email: 'normal.user@example.test' }))?._id}/role`)
      .set('Origin', origin).set('X-CSRF-Token', csrfToken).send({ role: 'admin' })
    assert.equal(selfPromotion.status, 403)
  })

  await t.test('secure setup CLI promotes an existing active registered account only after exact confirmation', async () => {
    const created = await register(adminClient, 'site.admin-cli@example.test', 'CLI Administrator')
    adminId = created.id
    const command = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/promoteAdmin.ts', created.email], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      input: `PROMOTE ${created.email} TO ADMIN\n`,
      encoding: 'utf8',
      env: {
        ...process.env,
        MONGODB_URI: adminTestConfig.mongoUri,
        MONGODB_DATABASE: adminTestConfig.mongoDatabase,
        MONGODB_SERVER_SELECTION_TIMEOUT_MS: String(adminTestConfig.mongoServerSelectionTimeoutMs),
        BACKEND_HOST: adminTestConfig.host,
        BACKEND_PORT: String(adminTestConfig.port),
        APP_ENV: 'test',
        FRONTEND_ORIGIN: origin,
        JWT_SECRET: adminTestConfig.jwtSecret,
      },
    })
    assert.equal(command.status, 0, command.stderr)
    assert.match(command.stdout, /Administrator role granted/)
    assert.equal((await User.findById(adminId))?.role, 'admin')
    assert.ok(await AdminActivity.findOne({ actorUserId: adminId, action: 'user.promoted', resourceId: adminId }))
    const adminSession = await sendJson(adminClient, 'post', '/api/auth/admin-login', { email: created.email, password })
    assert.equal(adminSession.status, 200)
    const unchanged = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/promoteAdmin.ts', created.email], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      encoding: 'utf8',
      env: { ...process.env, MONGODB_URI: adminTestConfig.mongoUri, MONGODB_DATABASE: adminTestConfig.mongoDatabase, JWT_SECRET: adminTestConfig.jwtSecret },
    })
    assert.equal(unchanged.status, 0, unchanged.stderr)
    assert.match(unchanged.stdout, /already an administrator/)
    assert.equal((await User.findById(adminId))?.role, 'admin')

    const notPromoted = await register(userClient, 'not-promoted@example.test', 'Confirmation Check User')
    const rejected = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/promoteAdmin.ts', notPromoted.email], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      input: 'I confirm\n',
      encoding: 'utf8',
      env: {
        ...process.env,
        MONGODB_URI: adminTestConfig.mongoUri,
        MONGODB_DATABASE: adminTestConfig.mongoDatabase,
        JWT_SECRET: adminTestConfig.jwtSecret,
      },
    })
    assert.equal(rejected.status, 1)
    assert.match(rejected.stderr, /Confirmation did not match/)
    assert.equal((await User.findById(notPromoted.id))?.role, 'user')
  })

  await t.test('administrator login uses /api/auth/admin-login, rejects /api/auth/login, and stays isolated from member APIs', async () => {
    const loginClient = request.agent(app)
    const blockedUserLogin = await sendJson(loginClient, 'post', '/api/auth/login', {
      email: 'site.admin@example.test', password,
    })
    assert.equal(blockedUserLogin.status, 403)
    assert.equal(blockedUserLogin.body.error.code, 'USER_ACCESS_REQUIRED')
    assert.equal((blockedUserLogin.headers['set-cookie'] as string[] | undefined)?.some((value) => value.startsWith('wellora_access=')) ?? false, false)
    assert.equal((await loginClient.get('/api/auth/me').set('Origin', origin)).status, 401)

    const response = await sendJson(loginClient, 'post', '/api/auth/admin-login', {
      email: 'site.admin@example.test', password,
    })
    assert.equal(response.status, 200)
    assert.equal(response.body.user.role, 'admin')
    for (const memberPath of ['/api/settings', '/api/meals', '/api/analytics/dashboard', '/api/recommendations']) {
      const deniedMemberApi = await loginClient.get(memberPath).set('Origin', origin)
      assert.equal(deniedMemberApi.status, 403)
      assert.equal(deniedMemberApi.body.error.code, 'USER_ACCESS_REQUIRED')
    }
    const loginEvent = await AdminActivity.findOne({ actorUserId: firstAdminId, action: 'admin.logged_in' }).lean()
    assert.ok(loginEvent)
    assert.equal(loginEvent.resourceType, 'session')
    assert.equal(loginEvent.resourceId, firstAdminId)
    assert.deepEqual(loginEvent.metadata, { method: 'password' })
    assert.equal(JSON.stringify(loginEvent.metadata).includes(password), false)
  })

  await t.test('legacy MongoDB users without a role remain visible as normal users', async () => {
    await User.collection.insertOne({
      fullName: 'Legacy Account', email: 'legacy.account@example.test', passwordHash: 'not-a-real-login-hash',
      createdAt: new Date(), updatedAt: new Date(),
    })
    const response = await adminClient.get('/api/admin/users?role=user&search=Legacy%20Account').set('Origin', origin)
    assert.equal(response.status, 200)
    assert.equal(response.body.users.length, 1)
    assert.equal(response.body.users[0].role, 'user')
    assert.equal(response.body.users[0].status, 'active')
    assert.equal(JSON.stringify(response.body).includes('passwordHash'), false)
  })

  await t.test('admins can view paginated safe user records and change status and role with CSRF', async () => {
    const registered = await register(userClient, 'managed.user@example.test', 'Managed User')
    normalUserId = registered.id
    const beforeCsrf = await adminClient.get('/api/admin/users').set('Origin', origin)
    assert.equal(beforeCsrf.status, 200)
    assert.ok(beforeCsrf.body.pagination.total >= 2)
    assert.equal(JSON.stringify(beforeCsrf.body).includes('passwordHash'), false)
    assert.equal(JSON.stringify(beforeCsrf.body).includes(password), false)

    const noCsrf = await adminClient.patch(`/api/admin/users/${normalUserId}/role`).set('Origin', origin).send({ role: 'admin' })
    assert.equal(noCsrf.status, 403)
    assert.equal(noCsrf.body.error.code, 'CSRF_VALIDATION_FAILED')

    const promoted = await sendJson(adminClient, 'patch', `/api/admin/users/${normalUserId}/role`, { role: 'admin' })
    assert.equal(promoted.status, 200)
    assert.equal(promoted.body.user.role, 'admin')
    assert.equal((await User.findById(normalUserId))?.role, 'admin')
    const promotionEvent = await AdminActivity.findOne({ actorUserId: adminId, action: 'user.promoted', resourceId: normalUserId }).lean()
    assert.ok(promotionEvent)
    assert.equal(promotionEvent.metadata?.email, undefined)

    const demoted = await sendJson(adminClient, 'patch', `/api/admin/users/${normalUserId}/role`, { role: 'user' })
    assert.equal(demoted.status, 200)
    assert.equal(demoted.body.user.role, 'user')

    const disabled = await sendJson(adminClient, 'patch', `/api/admin/users/${normalUserId}/status`, { status: 'disabled' })
    assert.equal(disabled.status, 200)
    assert.equal(disabled.body.user.status, 'disabled')
    const disableEvent = await AdminActivity.findOne({ actorUserId: adminId, action: 'user.deactivated', resourceId: normalUserId }).lean()
    assert.ok(disableEvent)
    assert.equal(disableEvent.metadata?.email, undefined)
    const staleSession = await userClient.get('/api/settings').set('Origin', origin)
    assert.equal(staleSession.status, 403)
    assert.equal(staleSession.body.error.code, 'ACCOUNT_INACTIVE')

    const reactivated = await sendJson(adminClient, 'patch', `/api/admin/users/${normalUserId}/status`, { status: 'active' })
    assert.equal(reactivated.status, 200)
    assert.equal(reactivated.body.user.status, 'active')
    const restoredSession = await userClient.get('/api/auth/me').set('Origin', origin)
    assert.equal(restoredSession.status, 200)
  })

  await t.test('self-demotion, self-deletion, and mismatched deletion confirmation are blocked', async () => {
    const selfRole = await sendJson(adminClient, 'patch', `/api/admin/users/${adminId}/role`, { role: 'user' })
    assert.equal(selfRole.status, 409)
    assert.equal(selfRole.body.error.code, 'CANNOT_CHANGE_OWN_ADMIN_ROLE')
    const selfDisable = await sendJson(adminClient, 'patch', `/api/admin/users/${adminId}/status`, { status: 'disabled' })
    assert.equal(selfDisable.status, 409)
    assert.equal(selfDisable.body.error.code, 'CANNOT_DISABLE_OWN_ACCOUNT')
    assert.equal((await User.findById(adminId))?.isActive, true)
    const selfDelete = await sendJson(adminClient, 'delete', `/api/admin/users/${adminId}`, { expectedEmail: 'site.admin@example.test', confirmation: 'DELETE' })
    assert.equal(selfDelete.status, 409)
    assert.equal(selfDelete.body.error.code, 'CANNOT_DELETE_OWN_ACCOUNT')
    const wrongEmail = await sendJson(adminClient, 'delete', `/api/admin/users/${normalUserId}`, { expectedEmail: 'someone.else@example.test', confirmation: 'DELETE' })
    assert.equal(wrongEmail.status, 409)
    assert.equal(wrongEmail.body.error.code, 'USER_CONFIRMATION_MISMATCH')
  })

  await t.test('account deletion refuses to proceed if PostgreSQL is not configured, preserving all account data', async () => {
    const settingsBefore = await UserSettings.findOne({ userId: normalUserId })
    assert.ok(settingsBefore)
    const removed = await sendJson(adminClient, 'delete', `/api/admin/users/${normalUserId}`, { expectedEmail: 'managed.user@example.test', confirmation: 'DELETE' })
    assert.equal(removed.status, 503)
    assert.equal(removed.body.error.code, 'POSTGRESQL_REQUIRED_FOR_ACCOUNT_DELETION')
    assert.ok(await User.exists({ _id: normalUserId }))
    assert.ok(await UserSettings.exists({ userId: normalUserId }))
    const log = await AdminActivity.findOne({ actorUserId: adminId, action: 'user.deleted', resourceId: normalUserId })
    assert.equal(log, null)
  })

  await t.test('admin dashboard and monitoring report real values and unavailable telemetry explicitly', async () => {
    const dashboard = await adminClient.get('/api/admin/dashboard').set('Origin', origin)
    assert.equal(dashboard.status, 200)
    assert.ok(dashboard.body.dashboard.totals.registeredUsers >= 1)
    assert.equal(dashboard.body.dashboard.foodRecognition.requestsTracked, false)
    assert.equal(dashboard.body.dashboard.services.telemetry.recognitionRequests, 'not_tracked')
    assert.equal(JSON.stringify(dashboard.body).includes('passwordHash'), false)

    const health = await adminClient.get('/api/admin/system/health').set('Origin', origin)
    assert.equal(health.status, 200)
    assert.equal(health.body.health.mongodb.status, 'connected')
    assert.equal(health.body.health.aiService.status, 'not_configured')

    const detail = await adminClient.get(`/api/admin/users/${normalUserId}`).set('Origin', origin)
    assert.equal(detail.status, 200)

    const searched = await adminClient.get('/api/admin/users?search=Legacy%20Account').set('Origin', origin)
    assert.equal(searched.status, 200)

    const expectedActions = [
      'admin.logged_in', 'dashboard.viewed', 'user.list_viewed', 'user.search_performed',
      'user.viewed', 'system.health_viewed',
    ]
    const events = await AdminActivity.find({ actorUserId: adminId, action: { $in: expectedActions } }).lean()
    for (const action of expectedActions) assert.ok(events.some((event) => event.action === action), `missing ${action} audit event`)
    assert.ok(events.every((event) => event.createdAt instanceof Date))
    assert.ok(events.every((event) => !JSON.stringify(event.metadata ?? {}).includes('Legacy Account')))

    const visibleLogs = await adminClient.get('/api/admin/activity-logs').set('Origin', origin)
    assert.equal(visibleLogs.status, 200)
    for (const action of expectedActions) assert.ok(visibleLogs.body.activity.some((event: { action: string }) => event.action === action), `${action} not visible from activity API`)

    const activity = await adminClient.get('/api/admin/activity-logs').set('Origin', origin)
    assert.equal(activity.status, 200)
    assert.ok(activity.body.pagination.total >= 4)

    const firstPage = await adminClient.get('/api/admin/activity-logs?page=1&limit=2').set('Origin', origin)
    const secondPage = await adminClient.get('/api/admin/activity-logs?page=2&limit=2').set('Origin', origin)
    assert.equal(firstPage.status, 200)
    assert.equal(secondPage.status, 200)
    assert.equal(firstPage.body.activity.length, 2)
    assert.equal(secondPage.body.activity.length, 2)
    assert.notEqual(firstPage.body.activity[0].id, secondPage.body.activity[0].id)

    const unavailableCatalog = await adminClient.get('/api/admin/food-items').set('Origin', origin)
    assert.equal(unavailableCatalog.status, 503)
    assert.equal(unavailableCatalog.body.error.code, 'POSTGRESQL_UNAVAILABLE')
  })
})
