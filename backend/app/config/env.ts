import { z } from 'zod'

export const DEFAULT_OPENROUTER_MODEL = 'nvidia/nemotron-3.5-super-vl:free'

const environmentSchema = z.object({
  MONGODB_URI: z.string().url().refine(
    (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
    'MONGODB_URI must use mongodb:// or mongodb+srv://',
  ),
  MONGODB_DATABASE: z.string().trim().min(1),
  MONGODB_SERVER_SELECTION_TIMEOUT_MS: z.coerce.number().int().min(250).max(60_000).default(5_000),
  BACKEND_HOST: z.string().trim().min(1).default('127.0.0.1'),
  BACKEND_PORT: z.coerce.number().int().min(1).max(65_535).default(8_000),
  APP_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5174'),
  AI_SERVICE_URL: z.string().url().optional(),
  AI_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(20_000),
  AI_UPLOAD_MAX_BYTES: z.coerce.number().int().min(1_024).max(25 * 1024 * 1024).default(10 * 1024 * 1024),
  AI_RECOGNITION_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).max(86_400_000).default(60_000),
  AI_RECOGNITION_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100).default(10),
  OPENROUTER_API_KEY: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().trim().min(1).optional(),
  ),
  OPENROUTER_MODEL: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().trim().min(3).max(160).regex(/^[a-z0-9_.-]+\/[a-z0-9_.:-]+$/i, 'OPENROUTER_MODEL must be a provider/model identifier').default(DEFAULT_OPENROUTER_MODEL),
  ),
  OPENROUTER_BASE_URL: z.string().url().refine((value) => new URL(value).protocol === 'https:', 'OPENROUTER_BASE_URL must use HTTPS').default('https://openrouter.ai/api/v1'),
  OPENROUTER_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(60_000).default(20_000),
  NUTRITION_ANALYSIS_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).max(86_400_000).default(900_000),
  NUTRITION_ANALYSIS_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100).default(3),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  JWT_SECRET: z.string().min(32).refine((value) => !/\s/.test(value), 'JWT_SECRET must not contain whitespace'),
  JWT_ALGORITHM: z.literal('HS256').default('HS256'),
  JWT_ACCESS_TOKEN_EXPIRE_MINUTES: z.coerce.number().int().min(1).max(1_440).default(15),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).max(86_400_000).default(900_000),
  AUTH_LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1_000).default(10),
  AUTH_REGISTER_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1_000).default(5),
  AUTH_RESET_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1_000).default(5),
  PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  ADMIN_SETUP_SECRET: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().min(32).refine((value) => !/\s/.test(value), 'ADMIN_SETUP_SECRET must not contain whitespace').optional(),
  ),
  POSTGRES_HOST: z.string().trim().min(1).optional(),
  POSTGRES_PORT: z.coerce.number().int().min(1).max(65_535).optional(),
  POSTGRES_DATABASE: z.string().trim().min(1).optional(),
  POSTGRES_USER: z.string().trim().min(1).optional(),
  POSTGRES_PASSWORD: z.string().min(1).optional(),
  POSTGRES_SSL: z.enum(['true', 'false']).default('false'),
  POSTGRES_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  POSTGRES_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(250).max(60_000).default(5_000),
  POSTGRES_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(300_000).default(30_000),
}).superRefine((value, context) => {
  const connectionFields = ['POSTGRES_HOST', 'POSTGRES_PORT', 'POSTGRES_DATABASE', 'POSTGRES_USER', 'POSTGRES_PASSWORD'] as const
  const configured = connectionFields.some((field) => value[field] !== undefined)
  if (!configured) return

  for (const field of connectionFields) {
    if (value[field] === undefined) {
      context.addIssue({ code: 'custom', path: [field], message: 'is required when PostgreSQL is configured' })
    }
  }
})

export type PostgresConfig = {
  host: string
  port: number
  database: string
  user: string
  password: string
  ssl: boolean
  poolMax: number
  connectionTimeoutMillis: number
  idleTimeoutMillis: number
}

export type AppConfig = {
  mongoUri: string
  mongoDatabase: string
  mongoServerSelectionTimeoutMs: number
  host: string
  port: number
  appEnv: 'development' | 'test' | 'production'
  frontendOrigin: string
  aiServiceUrl?: string
  aiServiceTimeoutMs: number
  aiUploadMaxBytes: number
  aiRecognitionRateLimitWindowMs: number
  aiRecognitionRateLimitMax: number
  openRouterApiKey?: string
  openRouterModel: string
  openRouterBaseUrl: string
  openRouterTimeoutMs: number
  nutritionAnalysisRateLimitWindowMs: number
  nutritionAnalysisRateLimitMax: number
  logLevel: z.infer<typeof environmentSchema>['LOG_LEVEL']
  jwtSecret: string
  jwtAlgorithm: 'HS256'
  jwtAccessTokenExpireMinutes: number
  authRateLimitWindowMs: number
  authLoginRateLimitMax: number
  authRegisterRateLimitMax: number
  authResetRateLimitMax: number
  passwordResetTokenExpireMinutes: number
  adminSetupSecret?: string
  postgres: PostgresConfig | undefined
}

export class EnvironmentConfigError extends Error {
  readonly issues: string[]

  constructor(issues: string[]) {
    super(`Invalid backend environment configuration: ${issues.join('; ')}`)
    this.name = 'EnvironmentConfigError'
    this.issues = issues
  }
}

export function parseEnvironment(environment: NodeJS.ProcessEnv | Record<string, string | undefined>): AppConfig {
  const result = environmentSchema.safeParse(environment)
  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const field = issue.path.join('.') || 'environment'
      return `${field}: ${issue.message}`
    })
    throw new EnvironmentConfigError(issues)
  }

  const aiServiceUrl = result.data.AI_SERVICE_URL
    ?? (result.data.APP_ENV === 'development' ? 'http://127.0.0.1:8001' : undefined)

  return {
    mongoUri: result.data.MONGODB_URI,
    mongoDatabase: result.data.MONGODB_DATABASE,
    mongoServerSelectionTimeoutMs: result.data.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    host: result.data.BACKEND_HOST,
    port: result.data.BACKEND_PORT,
    appEnv: result.data.APP_ENV,
    frontendOrigin: result.data.FRONTEND_ORIGIN,
    ...(aiServiceUrl ? { aiServiceUrl } : {}),
    aiServiceTimeoutMs: result.data.AI_SERVICE_TIMEOUT_MS,
    aiUploadMaxBytes: result.data.AI_UPLOAD_MAX_BYTES,
    aiRecognitionRateLimitWindowMs: result.data.AI_RECOGNITION_RATE_LIMIT_WINDOW_MS,
    aiRecognitionRateLimitMax: result.data.AI_RECOGNITION_RATE_LIMIT_MAX,
    ...(result.data.OPENROUTER_API_KEY ? { openRouterApiKey: result.data.OPENROUTER_API_KEY } : {}),
    openRouterModel: result.data.OPENROUTER_MODEL,
    openRouterBaseUrl: result.data.OPENROUTER_BASE_URL.replace(/\/$/, ''),
    openRouterTimeoutMs: result.data.OPENROUTER_TIMEOUT_MS,
    nutritionAnalysisRateLimitWindowMs: result.data.NUTRITION_ANALYSIS_RATE_LIMIT_WINDOW_MS,
    nutritionAnalysisRateLimitMax: result.data.NUTRITION_ANALYSIS_RATE_LIMIT_MAX,
    logLevel: result.data.LOG_LEVEL,
    jwtSecret: result.data.JWT_SECRET,
    jwtAlgorithm: result.data.JWT_ALGORITHM,
    jwtAccessTokenExpireMinutes: result.data.JWT_ACCESS_TOKEN_EXPIRE_MINUTES,
    authRateLimitWindowMs: result.data.AUTH_RATE_LIMIT_WINDOW_MS,
    authLoginRateLimitMax: result.data.AUTH_LOGIN_RATE_LIMIT_MAX,
    authRegisterRateLimitMax: result.data.AUTH_REGISTER_RATE_LIMIT_MAX,
    authResetRateLimitMax: result.data.AUTH_RESET_RATE_LIMIT_MAX,
    passwordResetTokenExpireMinutes: result.data.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES,
    ...(result.data.ADMIN_SETUP_SECRET ? { adminSetupSecret: result.data.ADMIN_SETUP_SECRET } : {}),
    postgres: result.data.POSTGRES_HOST === undefined ? undefined : {
      host: result.data.POSTGRES_HOST,
      port: result.data.POSTGRES_PORT!,
      database: result.data.POSTGRES_DATABASE!,
      user: result.data.POSTGRES_USER!,
      password: result.data.POSTGRES_PASSWORD!,
      ssl: result.data.POSTGRES_SSL === 'true',
      poolMax: result.data.POSTGRES_POOL_MAX,
      connectionTimeoutMillis: result.data.POSTGRES_CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: result.data.POSTGRES_IDLE_TIMEOUT_MS,
    },
  }
}

export function loadConfig(): AppConfig {
  return parseEnvironment(process.env)
}
