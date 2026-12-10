import { z } from 'zod'
import type { AppConfig } from '../config/env.js'
import { completeNutritionAnalysis, failNutritionAnalysis, reserveNutritionAnalysis, type AnalysisResult } from '../repositories/postgres/smartMealsRepository.js'
import { ensureAuthenticatedRelationalUser, type AuthenticatedMongoIdentity } from './postgresIdentityService.js'
import { nutritionEstimateSchema, type AnalyzeNutritionInput } from '../validators/smartMeal.js'
import { AppError } from '../utils/AppError.js'

const providerResultSchema = nutritionEstimateSchema.extend({
  assumptions: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  uncertaintyNote: z.string().trim().max(1000).nullable().default(null),
}).strict()

const systemPrompt = `Estimate nutrition for the user-confirmed food and serving. Base the estimate on the actual food name, listed ingredients, preparation method, and serving size. Do not infer missing ingredients, preparation, brand, or portion. You are not a laboratory: estimates are not verified food-label or laboratory values. Use sensible rounded estimates when the food description gives a credible basis; use null when a nutrient cannot be estimated reliably. Never use zero to mean unknown or invent exact laboratory values. If details are ambiguous, describe that in uncertainty_note and list assumptions. Return JSON only with exactly these 26 keys: {"calories":number,"protein_g":number,"carbs_g":number,"fat_g":number,"saturated_fat_g":number|null,"monounsaturated_fat_g":number|null,"polyunsaturated_fat_g":number|null,"trans_fat_g":number|null,"dietary_fiber_g":number|null,"total_sugars_g":number|null,"added_sugars_g":number|null,"cholesterol_mg":number|null,"sodium_mg":number|null,"potassium_mg":number|null,"calcium_mg":number|null,"iron_mg":number|null,"magnesium_mg":number|null,"zinc_mg":number|null,"vitamin_a_ug":number|null,"vitamin_c_mg":number|null,"vitamin_d_ug":number|null,"vitamin_e_mg":number|null,"vitamin_b12_ug":number|null,"folate_ug":number|null,"assumptions":string[],"uncertainty_note":string|null}. Units: calories in kcal, protein/carbohydrates/fats/fiber/sugars in g, minerals and cholesterol/sodium in mg, vitamin A/D/B12 and folate in micrograms, vitamin C/E in mg. The four core fields must be finite, non-negative numbers. Do not return a source, status, food identity, advice, diagnoses, or extra keys.`

const providerNutrientKeys = [
  ['calories', 'caloriesKcal'], ['protein_g', 'proteinG'], ['carbs_g', 'carbohydratesG'], ['fat_g', 'totalFatG'],
  ['saturated_fat_g', 'saturatedFatG'], ['monounsaturated_fat_g', 'monounsaturatedFatG'],
  ['polyunsaturated_fat_g', 'polyunsaturatedFatG'], ['trans_fat_g', 'transFatG'],
  ['dietary_fiber_g', 'fiberG'], ['total_sugars_g', 'totalSugarsG'], ['added_sugars_g', 'addedSugarsG'],
  ['cholesterol_mg', 'cholesterolMg'], ['sodium_mg', 'sodiumMg'], ['potassium_mg', 'potassiumMg'],
  ['calcium_mg', 'calciumMg'], ['iron_mg', 'ironMg'], ['magnesium_mg', 'magnesiumMg'], ['zinc_mg', 'zincMg'],
  ['vitamin_a_ug', 'vitaminA'], ['vitamin_c_mg', 'vitaminC'], ['vitamin_d_ug', 'vitaminD'],
  ['vitamin_e_mg', 'vitaminE'], ['vitamin_b12_ug', 'vitaminB12'], ['folate_ug', 'folate'],
] as const

function providerError(status: number): AppError {
  if (status === 401 || status === 403) return new AppError(503, 'NUTRITION_PROVIDER_AUTH', 'The configured nutrition provider rejected server authentication. Contact the administrator or save without nutrition.')
  if (status === 402) return new AppError(503, 'NUTRITION_PROVIDER_BILLING', 'Nutrition estimation is temporarily unavailable. You can retry later or save without nutrition.')
  if (status === 429) return new AppError(429, 'NUTRITION_PROVIDER_RATE_LIMIT', 'Nutrition estimation is busy. Wait before trying another analysis.')
  if (status === 404) return new AppError(503, 'NUTRITION_MODEL_UNAVAILABLE', 'The configured nutrition model is unavailable. No alternate or paid model was selected; save without nutrition or contact the administrator.')
  return new AppError(503, 'NUTRITION_PROVIDER_UNAVAILABLE', 'Nutrition estimation is temporarily unavailable. You can retry or save without nutrition.')
}

async function requestNutritionProvider(endpoint: string, apiKey: string, requestBody: unknown, timeoutMs: number): Promise<Response> {
  // Retry once when the provider returns a transient gateway/server status
  // or short rate-limit burst. Network failures and timeouts are not retried
  // because the provider may have accepted the request.
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const isTransient = (response.status >= 500 && response.status <= 504) || response.status === 429
    if (attempt === 0 && isTransient) {
      const retryAfterSeconds = Number(response.headers.get('retry-after'))
      const waitMs = response.status === 429
        ? (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? Math.min(retryAfterSeconds * 1000, 1500) : 450)
        : 200
      try { await response.body?.cancel() } catch { /* Retry decision is based on status. */ }
      await new Promise((resolve) => setTimeout(resolve, waitMs))
      continue
    }
    return response
  }
}

async function readProviderJson(response: Response, maxBytes = 64 * 1024): Promise<unknown> {
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    try { await response.body?.cancel() } catch { /* The size guard is the intended outcome. */ }
    throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an oversized response. You can continue without an estimate.')
  }
  const reader = response.body?.getReader()
  if (!reader) throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an empty response. You can continue without an estimate.')
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        try { await reader.cancel() } catch { /* The size guard is the intended outcome. */ }
        throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an oversized response. You can continue without an estimate.')
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  try { return JSON.parse(new TextDecoder().decode(bytes)) as unknown } catch {
    throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned invalid JSON. You can continue without an estimate.')
  }
}

function stripOptionalJsonFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/i.exec(trimmed)
  return fenced?.[1] ? fenced[1].trim() : trimmed
}

function parseStructuredNutritionContent(content: unknown): unknown {
  if (typeof content === 'string') {
    if (content.length > 24_000) throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an invalid response. You can continue without an estimate.')
    const candidate = stripOptionalJsonFence(content)
    if (!candidate) throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an empty response. You can continue without an estimate.')
    try { return JSON.parse(candidate) as unknown } catch {
      throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned invalid JSON. You can continue without an estimate.')
    }
  }

  // OpenRouter providers may return an already-decoded JSON object for a
  // structured response. Accept only a plain object; the same strict schema
  // below still validates every field and rejects wrappers/extra properties.
  if (typeof content === 'object' && content !== null && !Array.isArray(content)) {
    let serialized: string
    try { serialized = JSON.stringify(content) } catch {
      throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an invalid response. You can continue without an estimate.')
    }
    if (serialized.length > 24_000) throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an invalid response. You can continue without an estimate.')
    return content
  }

  throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an invalid response. You can continue without an estimate.')
}

function normalizeProviderNutritionKeys(content: unknown): unknown {
  if (typeof content !== 'object' || content === null || Array.isArray(content)) return content

  const source = content as Record<string, unknown>
  const normalized: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(source)) {
    const mapped = providerNutrientKeys.find(([wireKey, internalKey]) => key === wireKey || key === internalKey)?.[1]
      ?? (key === 'uncertainty_note' ? 'uncertaintyNote' : key)
    if (mapped in normalized) {
      throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned duplicate nutrient fields. You can continue without an estimate.')
    }
    normalized[mapped] = value
  }
  return normalized
}

export function parseNutritionProviderContent(content: unknown, input: AnalyzeNutritionInput, analysisId: string, model: string): AnalysisResult {
  const parsed = normalizeProviderNutritionKeys(parseStructuredNutritionContent(content))
  const validated = providerResultSchema.safeParse(parsed)
  if (!validated.success) throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned incomplete or invalid nutrient data. You can continue without an estimate.')
  const { assumptions, uncertaintyNote, ...nutrition } = validated.data
  return {
    analysisId,
    foodName: input.foodName.trim(),
    serving: { quantity: input.serving.quantity, unit: input.serving.unit.trim() },
    nutrition,
    source: 'openrouter_llm_estimate',
    status: 'ESTIMATED',
    assumptions,
    uncertaintyNote,
    model,
    analyzedAt: new Date().toISOString(),
  }
}

export async function analyzeNutrition(
  config: AppConfig,
  identity: AuthenticatedMongoIdentity,
  idempotencyKey: string,
  input: AnalyzeNutritionInput,
): Promise<AnalysisResult> {
  const userId = await ensureAuthenticatedRelationalUser(identity.id)

  const model = config.openRouterModel?.trim()
  if (!config.openRouterApiKey || !model) {
    throw new AppError(503, 'NUTRITION_ESTIMATION_NOT_CONFIGURED', 'Nutrition estimation is not configured. Retry later or save the meal with nutrition unavailable.')
  }

  const reservation = await reserveNutritionAnalysis(userId, idempotencyKey, input)
  if (reservation.state === 'COMPLETED') return reservation.result
  if (reservation.state === 'PROCESSING') throw new AppError(409, 'NUTRITION_ANALYSIS_IN_PROGRESS', 'This analysis is still processing. Wait briefly and retry with the same key.')
  if (reservation.state === 'UNKNOWN') throw new AppError(409, 'NUTRITION_ANALYSIS_OUTCOME_UNKNOWN', 'The provider outcome is uncertain. Do not reuse this key for a new charge; start a new attempt only after reviewing the result.')
  if (reservation.state === 'FAILED') throw new AppError(502, reservation.safeErrorCode ?? 'NUTRITION_ANALYSIS_FAILED', 'This analysis attempt failed. You may continue without an estimate or start a new attempt.')
  if (reservation.state !== 'NEW') throw new AppError(409, 'NUTRITION_ANALYSIS_STATE_INVALID', 'This analysis cannot be started. Use a new analysis attempt.')

  const endpoint = `${config.openRouterBaseUrl.replace(/\/$/, '')}/chat/completions`
  const requestBody = {
    model,
    temperature: 0,
    // The selected free model uses reasoning by default. Disable it for this
    // constrained extraction task and leave a bounded output budget for JSON.
    reasoning: { enabled: false },
    max_tokens: 2_048,
    response_format: { type: 'json_object' },
    provider: { allow_fallbacks: false },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: JSON.stringify({ food_name: input.foodName.trim(), serving: input.serving, preparation_method: input.preparationMethod?.trim() ?? null, ingredients: input.ingredients ?? [] }) },
    ],
  }
  let response: Response
  try {
    response = await requestNutritionProvider(endpoint, config.openRouterApiKey, requestBody, config.openRouterTimeoutMs)
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    await failNutritionAnalysis(userId, reservation.analysisId, timedOut ? 'UNKNOWN' : 'FAILED', timedOut ? 'PROVIDER_TIMEOUT_UNKNOWN' : 'PROVIDER_NETWORK_ERROR')
    if (timedOut) throw new AppError(504, 'NUTRITION_PROVIDER_TIMEOUT', 'Nutrition analysis timed out. The provider may have received the request; retry only with the same key.')
    throw new AppError(503, 'NUTRITION_PROVIDER_UNAVAILABLE', 'Nutrition estimation could not reach the provider. You can retry or save without nutrition.')
  }
  if (!response.ok) {
    const mapped = providerError(response.status)
    await failNutritionAnalysis(userId, reservation.analysisId, 'FAILED', mapped.code)
    throw mapped
  }

  let body: unknown
  try { body = await readProviderJson(response) } catch (error) {
    await failNutritionAnalysis(userId, reservation.analysisId, 'FAILED', 'PROVIDER_INVALID_RESPONSE')
    if (error instanceof AppError) throw error
    throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an invalid response. You can continue without an estimate.')
  }
  const bodyObject = typeof body === 'object' && body !== null ? body as Record<string, unknown> : null
  const embeddedErrorCode = bodyObject && 'error' in bodyObject && typeof bodyObject.error === 'object' && bodyObject.error !== null && 'code' in bodyObject.error
    ? Number((bodyObject.error as { code?: unknown }).code)
    : Number.NaN
  if ((!bodyObject || !Array.isArray(bodyObject.choices) || bodyObject.choices.length === 0) && Number.isInteger(embeddedErrorCode) && embeddedErrorCode >= 400 && embeddedErrorCode <= 599) {
    const mapped = providerError(embeddedErrorCode)
    await failNutritionAnalysis(userId, reservation.analysisId, 'FAILED', mapped.code)
    throw mapped
  }
  const choice = bodyObject && 'choices' in bodyObject && Array.isArray(bodyObject.choices)
    ? bodyObject.choices[0] as { finish_reason?: unknown; message?: { content?: unknown } } | undefined
    : undefined
  if (choice?.finish_reason === 'length') {
    await failNutritionAnalysis(userId, reservation.analysisId, 'FAILED', 'PROVIDER_INCOMPLETE_RESPONSE')
    throw new AppError(502, 'NUTRITION_PROVIDER_INCOMPLETE_RESPONSE', 'Nutrition provider could not finish the structured estimate. You can retry with a new analysis attempt or continue without an estimate.')
  }
  const content = choice?.message?.content
  try {
    const result = parseNutritionProviderContent(content, input, reservation.analysisId, model)
    await completeNutritionAnalysis(userId, reservation.analysisId, result)
    return result
  } catch (error) {
    if (error instanceof AppError) {
      await failNutritionAnalysis(userId, reservation.analysisId, 'FAILED', error.code)
      throw error
    }
    await failNutritionAnalysis(userId, reservation.analysisId, 'FAILED', 'PROVIDER_INVALID_RESPONSE')
    throw new AppError(502, 'NUTRITION_PROVIDER_INVALID_RESPONSE', 'Nutrition provider returned an invalid response. You can continue without an estimate.')
  }
}
