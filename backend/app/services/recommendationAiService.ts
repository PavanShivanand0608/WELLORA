import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { AppConfig } from '../config/env.js'
import type { Recommendation, RecommendationCategory } from './recommendationService.js'

const aiSuggestionSchema = z.strictObject({
  title: z.string().trim().min(2).max(100),
  foodIdea: z.string().trim().min(2).max(160),
  description: z.string().trim().min(5).max(320),
  whySuggested: z.string().trim().min(5).max(320),
  observedPattern: z.string().trim().min(5).max(280),
  prepIdea: z.string().trim().min(5).max(280),
  category: z.enum(['Protein', 'Fibre', 'Fruit & veg', 'Balanced meals', 'Snack ideas', 'Eating patterns']),
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']).default('LUNCH'),
  ingredients: z.array(z.string().trim().min(1).max(60)).min(1).max(12),
  estimatedCaloriesKcal: z.number().finite().min(0).max(3000).nullable().default(null),
  estimatedProteinG: z.number().finite().min(0).max(300).nullable().default(null),
  estimatedCarbsG: z.number().finite().min(0).max(500).nullable().default(null),
  estimatedFatG: z.number().finite().min(0).max(200).nullable().default(null),
})

const aiResponseSchema = z.strictObject({
  suggestions: z.array(aiSuggestionSchema).min(1).max(6),
})

export interface AiRecommendation extends Recommendation {
  aiGenerated: true
  mealType: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'
  estimatedNutrition: {
    caloriesKcal: number | null
    proteinG: number | null
    carbsG: number | null
    fatG: number | null
  }
}

export interface AiRecommendationContext {
  userId: string
  goalType: string | null
  activityLevel: string | null
  foodStyle: string
  allergies: string[]
  dietaryPreferences: string[]
  foodsToAvoid: string[]
  recentFoods: string[]
  mealCount: number
  averageCaloriesKcal: number | null
  averageProteinG: number | null
  averageCarbsG: number | null
  averageFatG: number | null
  dailyCalorieTargetKcal: number | null
  proteinTargetG: number | null
  nutrientGaps?: Array<{
    key: string
    name: string
    consumed: number | null
    dailyGoal: number
    remaining: number
    unit: string
  }>
  candidateFoods?: Array<{
    name: string
    servingSize: string
    prepIdea: string
    nutrientContribution: Array<{ name: string; amount: number; unit: string }>
  }>
  refreshRequestId?: string | null
  refreshSequence?: number
  previousSuggestions?: string[]
}

interface CacheEntry {
  fingerprint: string
  createdAt: number
  generatedAt: string
  items: AiRecommendation[]
}

const CACHE_TTL_MS = 10 * 60 * 1000
const aiCache = new Map<string, CacheEntry>()

export function getCachedAiRecommendations(userId: string): AiRecommendation[] {
  return aiCache.get(userId)?.items ?? []
}

function buildContextFingerprint(ctx: AiRecommendationContext, model: string): string {
  return createHash('sha256')
    .update(JSON.stringify({
      model,
      goalType: ctx.goalType,
      activityLevel: ctx.activityLevel,
      foodStyle: ctx.foodStyle,
      allergies: [...ctx.allergies].sort(),
      dietaryPreferences: [...ctx.dietaryPreferences].sort(),
      foodsToAvoid: [...ctx.foodsToAvoid].sort(),
      recentFoods: ctx.recentFoods.slice(0, 10),
      mealCount: ctx.mealCount,
      dailyCalorieTargetKcal: ctx.dailyCalorieTargetKcal,
    }))
    .digest('hex')
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/i.exec(trimmed)
  return fenced?.[1] ? fenced[1].trim() : trimmed
}

function isSafeForRestrictions(
  suggestion: z.infer<typeof aiSuggestionSchema>,
  foodStyle: string,
  allergies: string[],
  foodsToAvoid: string[],
): boolean {
  const text = [
    suggestion.title,
    suggestion.foodIdea,
    suggestion.description,
    ...suggestion.ingredients,
  ].join(' ').toLowerCase()

  const style = foodStyle.toUpperCase()
  const meatOrFish = ['chicken', 'beef', 'pork', 'lamb', 'mutton', 'fish', 'salmon', 'tuna', 'shrimp', 'prawn', 'turkey', 'bacon', 'meat']
  const animalProducts = [...meatOrFish, 'egg', 'eggs', 'milk', 'cheese', 'paneer', 'yogurt', 'curd', 'butter', 'ghee', 'honey', 'whey']

  if (style === 'VEGAN' && animalProducts.some((term) => text.includes(term))) return false
  if (style === 'VEGETARIAN' && meatOrFish.some((term) => text.includes(term))) return false

  for (const restricted of [...allergies, ...foodsToAvoid]) {
    const token = restricted.trim().toLowerCase()
    if (token && text.includes(token)) return false
  }
  return true
}

function makeAiRecommendationId(userId: string, baseKey: string): string {
  const digest = createHash('sha256').update(`${userId}:ai:${baseKey}`).digest('hex').slice(0, 32)
  return `rec_${digest}`
}

const systemPrompt = `You are a nutrition & meal-planning assistant for WELLORA.
Generate 3 to 5 practical, culturally varied, safe food suggestions personalized to the user's de-identified logged meals, macro intake, goal, and dietary restrictions.
Rules:
- Never include any ingredient listed in allergies, dietaryPreferences exclusions, or foodsToAvoid.
- Respect foodStyle strictly (VEGAN excludes all animal products including dairy/eggs/honey; VEGETARIAN excludes meat, poultry, and seafood).
- Reference the user's actual recentFoods or recorded intake gaps in whySuggested and observedPattern.
- When previousSuggestions is provided, avoid repeating those foods or titles and propose fresh, nutritionally relevant alternatives from verifiedIndianCandidateFoods where available.
- Never diagnose medical conditions or promise weight outcomes.
- If exact nutrition is uncertain, use sensible rounded estimates or null; never invent laboratory precision.
Return JSON only matching:
{"suggestions":[{"title":string,"foodIdea":string,"description":string,"whySuggested":string,"observedPattern":string,"prepIdea":string,"category":"Protein"|"Fibre"|"Fruit & veg"|"Balanced meals"|"Snack ideas"|"Eating patterns","mealType":"BREAKFAST"|"LUNCH"|"DINNER"|"SNACK","ingredients":string[],"estimatedCaloriesKcal":number|null,"estimatedProteinG":number|null,"estimatedCarbsG":number|null,"estimatedFatG":number|null}]}`

export async function generateAiRecommendations(
  config: AppConfig | undefined,
  context: AiRecommendationContext,
  options: { refresh?: boolean; timeoutMs?: number } = {},
): Promise<{
  items: AiRecommendation[]
  mode: 'AI' | 'FALLBACK' | 'UNAVAILABLE'
  generatedAt: string | null
  note: string | null
}> {
  const model = config?.openRouterModel?.trim()
  const apiKey = config?.openRouterApiKey?.trim()
  if (!apiKey || !model) {
    return {
      items: [],
      mode: 'UNAVAILABLE',
      generatedAt: null,
      note: 'AI suggestions are not configured; showing personalized rule-based suggestions.',
    }
  }

  const fingerprint = buildContextFingerprint(context, model)
  const cached = aiCache.get(context.userId)
  if (!options.refresh && cached && cached.fingerprint === fingerprint && Date.now() - cached.createdAt < CACHE_TTL_MS) {
    return {
      items: cached.items,
      mode: 'AI',
      generatedAt: cached.generatedAt,
      note: null,
    }
  }

  const baseUrl = (config?.openRouterBaseUrl ?? 'https://openrouter.ai/api/v1').replace(/\/+$/, '')
  const endpoint = `${baseUrl}/chat/completions`
  const deidentifiedPayload = {
    goalType: context.goalType,
    activityLevel: context.activityLevel,
    foodStyle: context.foodStyle,
    allergies: context.allergies,
    dietaryPreferences: context.dietaryPreferences,
    foodsToAvoid: context.foodsToAvoid,
    recentFoods: context.recentFoods.slice(0, 12),
    mealCountLast30Days: context.mealCount,
    averagesPerMeal: {
      caloriesKcal: context.averageCaloriesKcal,
      proteinG: context.averageProteinG,
      carbsG: context.averageCarbsG,
      fatG: context.averageFatG,
    },
    dailyTargets: {
      caloriesKcal: context.dailyCalorieTargetKcal,
      proteinG: context.proteinTargetG,
    },
    ...(context.nutrientGaps?.length ? { nutrientGaps: context.nutrientGaps } : {}),
    ...(context.candidateFoods?.length ? { verifiedIndianCandidateFoods: context.candidateFoods } : {}),
    ...(context.previousSuggestions?.length ? { previousSuggestions: context.previousSuggestions.slice(0, 12) } : {}),
    ...(context.refreshSequence ? { refreshSequence: context.refreshSequence } : {}),
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: options.refresh ? 0.7 : 0.4,
        max_tokens: 1400,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(deidentifiedPayload) },
        ],
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 8_000),
    })

    if (!response.ok) {
      const note = response.status === 429
        ? 'AI suggestion service is busy right now; showing personalized rule-based suggestions.'
        : 'AI suggestion service is temporarily unavailable; showing personalized rule-based suggestions.'
      return { items: [], mode: 'FALLBACK', generatedAt: null, note }
    }

    const rawBody = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>
    }
    const content = rawBody?.choices?.[0]?.message?.content
    const parsedJson = typeof content === 'string'
      ? (JSON.parse(stripJsonFence(content)) as unknown)
      : content
    const validated = aiResponseSchema.safeParse(parsedJson)
    if (!validated.success) {
      return {
        items: [],
        mode: 'FALLBACK',
        generatedAt: null,
        note: 'AI suggestion format could not be validated; showing personalized rule-based suggestions.',
      }
    }

    const safeItems: AiRecommendation[] = validated.data.suggestions
      .filter((s) => isSafeForRestrictions(s, context.foodStyle, context.allergies, context.foodsToAvoid))
      .map((s) => {
        const refreshKey = options.refresh
          ? (context.refreshRequestId ?? `seq-${context.refreshSequence ?? 0}`)
          : fingerprint.slice(0, 8)
        const key = `${s.title.toLowerCase()}-${s.category}-${refreshKey}`
        return {
          id: makeAiRecommendationId(context.userId, key),
          title: s.title,
          foodIdea: s.foodIdea,
          description: s.description,
          whySuggested: s.whySuggested,
          observedPattern: s.observedPattern,
          prepIdea: s.prepIdea,
          category: s.category as RecommendationCategory,
          source: 'personalized',
          saved: false,
          aiGenerated: true,
          mealType: s.mealType,
          estimatedNutrition: {
            caloriesKcal: s.estimatedCaloriesKcal,
            proteinG: s.estimatedProteinG,
            carbsG: s.estimatedCarbsG,
            fatG: s.estimatedFatG,
          },
          restriction: {
            ingredients: s.ingredients,
            allergens: [],
            vegan: context.foodStyle.toUpperCase() === 'VEGAN',
            vegetarian: context.foodStyle.toUpperCase() === 'VEGAN' || context.foodStyle.toUpperCase() === 'VEGETARIAN',
            glutenFree: context.dietaryPreferences.some((d) => d.toLowerCase().includes('gluten')),
            jainFriendly: false,
          },
        }
      })

    if (safeItems.length === 0) {
      return {
        items: [],
        mode: 'FALLBACK',
        generatedAt: null,
        note: 'No AI suggestions matched your dietary restrictions; showing personalized rule-based suggestions.',
      }
    }

    const generatedAt = new Date().toISOString()
    aiCache.set(context.userId, { fingerprint, createdAt: Date.now(), generatedAt, items: safeItems })
    return { items: safeItems, mode: 'AI', generatedAt, note: null }
  } catch {
    return {
      items: [],
      mode: 'FALLBACK',
      generatedAt: null,
      note: 'AI suggestion request timed out or could not be reached; showing personalized rule-based suggestions.',
    }
  }
}
