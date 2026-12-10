import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_OPENROUTER_MODEL, EnvironmentConfigError, parseEnvironment } from '../app/config/env.js'

const requiredEnvironment = {
  MONGODB_URI: 'mongodb://127.0.0.1:27017',
  MONGODB_DATABASE: 'wellora_test',
  JWT_SECRET: 'a-test-secret-with-at-least-thirty-two-characters',
}

test('environment parser supplies documented non-secret defaults', () => {
  const config = parseEnvironment(requiredEnvironment)
  assert.equal(config.port, 8000)
  assert.equal(config.frontendOrigin, 'http://localhost:5174')
  assert.equal(config.jwtAlgorithm, 'HS256')
  assert.equal(config.aiServiceUrl, 'http://127.0.0.1:8001')
  assert.equal(config.openRouterApiKey, undefined)
  assert.equal(config.openRouterModel, DEFAULT_OPENROUTER_MODEL)
  assert.equal(config.openRouterBaseUrl, 'https://openrouter.ai/api/v1')
  assert.equal(config.nutritionAnalysisRateLimitMax, 3)
  assert.equal(config.adminSetupSecret, undefined)
  assert.equal(parseEnvironment({ ...requiredEnvironment, ADMIN_SETUP_SECRET: '' }).adminSetupSecret, undefined)
  assert.equal(parseEnvironment({ ...requiredEnvironment, OPENROUTER_API_KEY: '', OPENROUTER_MODEL: '' }).openRouterApiKey, undefined)
  assert.equal(parseEnvironment({ ...requiredEnvironment, OPENROUTER_API_KEY: '', OPENROUTER_MODEL: '' }).openRouterModel, DEFAULT_OPENROUTER_MODEL)
  assert.throws(() => parseEnvironment({ ...requiredEnvironment, OPENROUTER_MODEL: 'invalid-model-id' }), EnvironmentConfigError)
})

test('administrator setup secret is optional but must be strong when configured', () => {
  const secret = 'one-time-admin-setup-secret-for-tests-2026'
  assert.equal(parseEnvironment({ ...requiredEnvironment, ADMIN_SETUP_SECRET: secret }).adminSetupSecret, secret)
  assert.throws(() => parseEnvironment({ ...requiredEnvironment, ADMIN_SETUP_SECRET: 'too-short' }), EnvironmentConfigError)
  assert.throws(() => parseEnvironment({ ...requiredEnvironment, ADMIN_SETUP_SECRET: 'a secret with spaces and sufficient length' }), EnvironmentConfigError)
})

test('OpenRouter API base URL must use HTTPS and an explicitly configured model has no fallback', () => {
  const configured = parseEnvironment({ ...requiredEnvironment, OPENROUTER_MODEL: 'provider/model-id' })
  assert.equal(configured.openRouterModel, 'provider/model-id')
  assert.equal(configured.openRouterApiKey, undefined)
  assert.throws(() => parseEnvironment({ ...requiredEnvironment, OPENROUTER_BASE_URL: 'http://127.0.0.1:9090/v1' }), EnvironmentConfigError)
})

test('production environment does not silently enable a local AI service', () => {
  const config = parseEnvironment({ ...requiredEnvironment, APP_ENV: 'production' })
  assert.equal(config.aiServiceUrl, undefined)
})

test('environment parser rejects missing required values without echoing secrets', () => {
  assert.throws(() => parseEnvironment({}), (error: unknown) => {
    assert.ok(error instanceof EnvironmentConfigError)
    assert.ok(error.message.includes('MONGODB_URI'))
    assert.ok(error.message.includes('JWT_SECRET'))
    return true
  })
})

test('environment parser rejects invalid MongoDB URIs and weak JWT secrets', () => {
  assert.throws(() => parseEnvironment({
    ...requiredEnvironment,
    MONGODB_URI: 'https://example.test/db',
    JWT_SECRET: 'short',
  }), EnvironmentConfigError)
})

test('environment parser rejects invalid ports and frontend origins', () => {
  assert.throws(() => parseEnvironment({
    ...requiredEnvironment,
    BACKEND_PORT: '70000',
    FRONTEND_ORIGIN: 'not-a-url',
  }), EnvironmentConfigError)
})

test('PostgreSQL remains optional until a complete POSTGRES_* connection is configured', () => {
  const config = parseEnvironment(requiredEnvironment)
  assert.equal(config.postgres, undefined)

  const configured = parseEnvironment({
    ...requiredEnvironment,
    POSTGRES_HOST: '127.0.0.1',
    POSTGRES_PORT: '5432',
    POSTGRES_DATABASE: 'wellora',
    POSTGRES_USER: 'wellora',
    POSTGRES_PASSWORD: 'placeholder-test-password',
  })
  assert.deepEqual(configured.postgres, {
    host: '127.0.0.1',
    port: 5432,
    database: 'wellora',
    user: 'wellora',
    password: 'placeholder-test-password',
    ssl: false,
    poolMax: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  })
})

test('environment parser rejects incomplete PostgreSQL settings without echoing values', () => {
  assert.throws(() => parseEnvironment({
    ...requiredEnvironment,
    POSTGRES_HOST: '127.0.0.1',
    POSTGRES_PASSWORD: 'do-not-echo-this-test-value',
  }), (error: unknown) => {
    assert.ok(error instanceof EnvironmentConfigError)
    assert.ok(error.message.includes('POSTGRES_DATABASE'))
    assert.ok(!error.message.includes('do-not-echo-this-test-value'))
    return true
  })
})
