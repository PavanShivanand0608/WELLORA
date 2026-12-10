import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import { RecommendationFeedback, User, UserSettings } from '../models/index.js'
import { getNutritionTrends, getPatternsAnalytics } from './analyticsService.js'
import type { RecommendationFeedbackInput } from '../validators/settings.js'
import { AppError } from '../utils/AppError.js'
import { calculateAgeFromDateOfBirth, calculateHealthEstimate, getAssessmentCompletion, type ActivityLevel, type EquationSex, type GoalType, type HealthEstimate } from './healthEstimate.js'
import type { AppConfig } from '../config/env.js'
import { generateAiRecommendations, getCachedAiRecommendations } from './recommendationAiService.js'
import { getPersonalizedNutritionReport } from './personalizedNutritionTrackingService.js'
import { buildGapBasedRecommendations, type GapBasedFoodRecommendation } from './indianFoodReference.js'
import { beginRecommendationRequest, recordShownRecommendations } from './recommendationRotationStore.js'
import { getRelationalUserIdByMongoIdentity, requirePostgresPool } from '../repositories/postgres/usersRepository.js'

export type RecommendationCategory = 'Protein' | 'Fibre' | 'Fruit & veg' | 'Balanced meals' | 'Snack ideas' | 'Eating patterns'
export interface Recommendation {
  id: string
  title: string
  foodIdea: string
  description: string
  whySuggested: string
  observedPattern: string
  prepIdea: string
  category: RecommendationCategory
  source: 'personalized' | 'general'
  feedback?: { helpful?: boolean; relevant?: boolean }
  saved: boolean
  restriction: { ingredients: string[]; allergens: string[]; vegan: boolean; vegetarian: boolean; glutenFree: boolean; jainFriendly: boolean }
}
interface FoodIdea extends Omit<Recommendation, 'id' | 'feedback' | 'saved' | 'restriction'> {
  baseId: string
  ingredients: string[]
  allergens: string[]
  vegan: boolean
  vegetarian: boolean
  glutenFree: boolean
  jainFriendly: boolean
}

const categories: RecommendationCategory[] = ['Protein', 'Fibre', 'Fruit & veg', 'Balanced meals', 'Snack ideas', 'Eating patterns']

const generalIdeas: FoodIdea[] = [
  {
    baseId: 'general-idli-sambar-v1', title: 'Idli with vegetable sambar', foodIdea: 'Steamed idli with a bowl of vegetable sambar.',
    description: 'A familiar meal idea with a lentil-based accompaniment and vegetables.', whySuggested: 'This is a general food idea. Ingredient-level preferences and nutrient amounts are not inferred from food names.',
    observedPattern: 'General inspiration; it is not based on a personal nutrient gap.', prepIdea: 'Make extra sambar when preparing it and pair it with idli or dosa another day.', category: 'Protein', source: 'general',
    ingredients: ['idli', 'rice', 'urad dal', 'sambar', 'vegetables'], allergens: ['legumes'], vegan: true, vegetarian: true, glutenFree: true, jainFriendly: false,
  },
  {
    baseId: 'general-sprouts-salad-v1', title: 'Sprouts and crunchy vegetable salad', foodIdea: 'Sprouts with cucumber, tomato, lemon, and herbs.',
    description: 'A fresh, adaptable food idea with sprouts and vegetables; no nutrient amount is assumed.', whySuggested: 'This is a general variety idea. Ingredient details are not structured in your log.',
    observedPattern: 'General inspiration; no personal ingredient preference has been inferred.', prepIdea: 'Prepare chopped vegetables ahead and add sprouts and seasoning when ready to eat.', category: 'Fibre', source: 'general',
    ingredients: ['sprouts', 'cucumber', 'tomato', 'lemon'], allergens: ['legumes'], vegan: true, vegetarian: true, glutenFree: true, jainFriendly: false,
  },
  {
    baseId: 'general-curd-fruit-v1', title: 'Curd with seasonal fruit', foodIdea: 'Plain curd with fruit such as banana, guava, or papaya.',
    description: 'A flexible snack or breakfast side with a fruit option.', whySuggested: 'Fruit ingredients are not tracked in a structured way, so this idea is offered generally.',
    observedPattern: 'General inspiration; no fruit preference has been inferred.', prepIdea: 'Keep washed fruit handy and add it to a bowl of curd just before eating.', category: 'Fruit & veg', source: 'general',
    ingredients: ['curd', 'milk', 'banana', 'guava', 'papaya'], allergens: ['milk', 'dairy'], vegan: false, vegetarian: true, glutenFree: true, jainFriendly: true,
  },
  {
    baseId: 'general-dal-rice-veg-v1', title: 'Dal, rice, and seasonal vegetables', foodIdea: 'A plate with dal, rice, and one seasonal vegetable preparation.',
    description: 'A familiar meal structure with a grain, lentils, and vegetables.', whySuggested: 'This is a general meal idea; ingredient-level portions are not recorded for comparison.',
    observedPattern: 'General inspiration; it is not based on a personal target or diagnosis.', prepIdea: 'Cook extra dal or vegetables to make another meal easier to assemble.', category: 'Balanced meals', source: 'general',
    ingredients: ['dal', 'lentils', 'rice', 'vegetables'], allergens: ['legumes'], vegan: true, vegetarian: true, glutenFree: true, jainFriendly: false,
  },
  {
    baseId: 'general-roasted-chana-v1', title: 'Roasted chana for a ready-to-go snack', foodIdea: 'A portion of roasted chana, with fruit if that suits you.',
    description: 'A portable option that needs little preparation at the moment you want a snack.', whySuggested: 'This is a general snack alternative, not a response to a presumed craving.',
    observedPattern: 'General inspiration; no personal snack preference has been inferred.', prepIdea: 'Portion some into a reusable container so it is easy to take along.', category: 'Snack ideas', source: 'general',
    ingredients: ['chana', 'chickpeas'], allergens: ['legumes'], vegan: true, vegetarian: true, glutenFree: true, jainFriendly: false,
  },
  {
    baseId: 'general-roasted-makhana-v1', title: 'Roasted makhana for a simple snack', foodIdea: 'A small portion of roasted makhana, seasoned in a way you enjoy.',
    description: 'A simple snack idea that can be prepared ahead in a small container.', whySuggested: 'This is a general food idea, not a response to a presumed hunger cue or nutrient gap.',
    observedPattern: 'General inspiration; no personal snack preference has been inferred.', prepIdea: 'Roast a batch and store it in an airtight container for a quick option.', category: 'Snack ideas', source: 'general',
    ingredients: ['makhana', 'fox nuts'], allergens: [], vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
  },
  {
    baseId: 'general-vegetable-upma-v1', title: 'Vegetable upma', foodIdea: 'Upma with vegetables such as peas, carrots, or beans.',
    description: 'A warm, adaptable meal that can use vegetables already on hand.', whySuggested: 'This is a general meal idea for variety; no ingredient preferences are inferred.',
    observedPattern: 'General inspiration; not personalized to a logged food preference.', prepIdea: 'Chop vegetables in advance or use suitable leftovers to shorten preparation.', category: 'Balanced meals', source: 'general',
    ingredients: ['semolina', 'wheat', 'peas', 'carrot', 'beans'], allergens: ['gluten'], vegan: true, vegetarian: true, glutenFree: false, jainFriendly: false,
  },
  {
    baseId: 'general-moong-chilla-v1', title: 'Moong dal chilla with vegetables', foodIdea: 'Savory green moong dal pancakes cooked with finely chopped vegetables.',
    description: 'A lentil-based option that pairs plant protein with light vegetables.', whySuggested: 'This is a general lentil-based meal idea.',
    observedPattern: 'General inspiration; not based on a personal nutrient target.', prepIdea: 'Soak split yellow or green moong dal in advance so batter blends quickly.', category: 'Protein', source: 'general',
    ingredients: ['moong dal', 'lentils', 'tomato', 'spinach', 'coriander'], allergens: ['legumes'], vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
  },
  {
    baseId: 'general-tofu-millet-bowl-v1', title: 'Herb millet and vegetable bowl', foodIdea: 'Cooked millet or brown rice tossed with roasted vegetables and herbs.',
    description: 'A whole-grain meal base with fibre and adaptable toppings.', whySuggested: 'This is a general whole-grain food idea.',
    observedPattern: 'General inspiration; no personal preference has been inferred.', prepIdea: 'Batch-cook millet once and combine with fresh or steamed vegetables.', category: 'Fibre', source: 'general',
    ingredients: ['millet', 'carrot', 'broccoli', 'sesame'], allergens: [], vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
  },
]

function userScopedId(userId: string, baseId: string) {
  return `rec_${createHash('sha256').update(`${userId}:${baseId}`).digest('hex').slice(0, 32)}`
}

function preferenceTokens(values: unknown): string[] {
  return Array.isArray(values) ? values.filter((item): item is string => typeof item === 'string').map((item) => item.trim().toLowerCase()).filter(Boolean) : []
}

function allowedForPreferences(idea: FoodIdea, preferences: Record<string, unknown>): boolean {
  const style = String(preferences.foodStyle ?? 'NOT_SET').toUpperCase()
  const dietary = preferenceTokens(preferences.dietaryPreferences)
  const avoid = [...preferenceTokens(preferences.allergies), ...preferenceTokens(preferences.foodsToAvoid)]
  if (style === 'VEGAN' && !idea.vegan) return false
  if (style === 'VEGETARIAN' && !idea.vegetarian) return false
  if (dietary.some((item) => item.includes('vegan')) && !idea.vegan) return false
  if (dietary.some((item) => item.includes('gluten-free')) && !idea.glutenFree) return false
  if (dietary.some((item) => item.includes('dairy-free')) && idea.allergens.includes('dairy')) return false
  if (dietary.some((item) => item.includes('jain')) && !idea.jainFriendly) return false
  if (dietary.some((item) => item.includes('no onion') || item.includes('no garlic')) && !idea.jainFriendly) return false
  const ingredientText = [...idea.ingredients, ...idea.allergens, idea.title, idea.foodIdea].join(' ').toLowerCase()
  if (avoid.some((item) => ingredientText.includes(item) || idea.allergens.some((allergen) => allergen.includes(item) || item.includes(allergen)))) return false
  return true
}

function withIdentity(userId: string, idea: FoodIdea): Recommendation {
  return {
    id: userScopedId(userId, idea.baseId), title: idea.title, foodIdea: idea.foodIdea,
    description: idea.description, whySuggested: idea.whySuggested, observedPattern: idea.observedPattern,
    prepIdea: idea.prepIdea, category: idea.category, source: idea.source, saved: false,
    restriction: { ingredients: [...idea.ingredients], allergens: [...idea.allergens], vegan: idea.vegan, vegetarian: idea.vegetarian, glutenFree: idea.glutenFree, jainFriendly: idea.jainFriendly },
  }
}

function uniqueTop<T extends { count: number }>(items: readonly T[]): T | undefined {
  const populated = items.filter((item) => item.count > 0)
  if (!populated.length) return undefined
  const maximum = Math.max(...populated.map((item) => item.count))
  const leaders = populated.filter((item) => item.count === maximum)
  return leaders.length === 1 ? leaders[0] : undefined
}

function recommendation(baseId: string, fields: Omit<FoodIdea, 'baseId' | 'ingredients' | 'allergens' | 'vegan' | 'vegetarian' | 'glutenFree' | 'jainFriendly'>, ingredients: string[], allergens: string[], flags: Pick<FoodIdea, 'vegan' | 'vegetarian' | 'glutenFree' | 'jainFriendly'>): FoodIdea {
  return { baseId, ingredients, allergens, ...flags, ...fields }
}

function compatibleFoodIdea(preferences: Record<string, unknown>, allowedCategories: RecommendationCategory[]) {
  return generalIdeas.find((idea) => allowedCategories.includes(idea.category) && allowedForPreferences(idea, preferences))
}

interface SmartMealIntakeContext {
  mealCount: number
  activeDates: string[]
  unplannedCount: number
  cueCounts: Record<string, number>
  daypartCounts: Record<string, number>
  hourCounts: Record<number, number>
  caloriesRecorded: number
  caloriesTotal: number
  proteinRecorded: number
  proteinTotal: number
  carbsRecorded: number
  carbsTotal: number
  fatRecorded: number
  fatTotal: number
  fiberRecorded: number
  fiberTotal: number
  sodiumRecorded: number
  sodiumTotal: number
  recentFoods: string[]
  estimatedMealsCount: number
}

const emptySmartIntake = (): SmartMealIntakeContext => ({
  mealCount: 0,
  activeDates: [],
  unplannedCount: 0,
  cueCounts: {},
  daypartCounts: {},
  hourCounts: {},
  caloriesRecorded: 0,
  caloriesTotal: 0,
  proteinRecorded: 0,
  proteinTotal: 0,
  carbsRecorded: 0,
  carbsTotal: 0,
  fatRecorded: 0,
  fatTotal: 0,
  fiberRecorded: 0,
  fiberTotal: 0,
  sodiumRecorded: 0,
  sodiumTotal: 0,
  recentFoods: [],
  estimatedMealsCount: 0,
})

function daypartFromHour(hour: number): { key: string; label: string } {
  if (hour >= 5 && hour < 12) return { key: 'MORNING', label: 'Morning' }
  if (hour >= 12 && hour < 17) return { key: 'AFTERNOON', label: 'Afternoon' }
  if (hour >= 17 && hour < 21) return { key: 'EVENING', label: 'Evening' }
  return { key: 'LATE_NIGHT', label: 'Late night' }
}

function formatHourLabel(hour: number): string {
  const period = hour >= 12 ? 'PM' : 'AM'
  const hour12 = hour % 12 === 0 ? 12 : hour % 12
  return `${hour12}:00 ${period}`
}

async function loadSmartMealIntakeContext(
  mongoUserId: string,
  email: string | undefined,
  startDateKey: string,
  endDateKey: string,
  timezone: string,
): Promise<SmartMealIntakeContext> {
  if (!email) return emptySmartIntake()
  try {
    const relationalUserId = await getRelationalUserIdByMongoIdentity(mongoUserId, email)
    if (!relationalUserId) return emptySmartIntake()
    const pool = requirePostgresPool()
    const result = await pool.query<{
      meal_group_id: string
      log_type: string
      eating_cue: string | null
      local_date: string
      local_hour: number
      calories: string | null
      protein_g: string | null
      carbs_g: string | null
      fat_g: string | null
      fiber_g: string | null
      sodium_mg: string | null
      has_estimate: boolean
      food_names: string[]
    }>(
      `SELECT
         g.meal_group_id::text,
         g.log_type,
         g.eating_cue,
         to_char(g.logged_at AT TIME ZONE $4, 'YYYY-MM-DD') AS local_date,
         EXTRACT(HOUR FROM (g.logged_at AT TIME ZONE $4))::int AS local_hour,
         CASE WHEN count(s.calories) > 0 THEN sum(s.calories * m.quantity)::text ELSE NULL END AS calories,
         CASE WHEN count(s.protein_g) > 0 THEN sum(s.protein_g * m.quantity)::text ELSE NULL END AS protein_g,
         CASE WHEN count(s.carbs_g) > 0 THEN sum(s.carbs_g * m.quantity)::text ELSE NULL END AS carbs_g,
         CASE WHEN count(s.fat_g) > 0 THEN sum(s.fat_g * m.quantity)::text ELSE NULL END AS fat_g,
         CASE WHEN count(s.fiber_g) > 0 THEN sum(s.fiber_g * m.quantity)::text ELSE NULL END AS fiber_g,
         CASE WHEN count(s.sodium_mg) > 0 THEN sum(s.sodium_mg * m.quantity)::text ELSE NULL END AS sodium_mg,
         bool_or(s.nutrition_data_status = 'LLM_ESTIMATED') AS has_estimate,
         array_remove(array_agg(DISTINCT f.name), NULL) AS food_names
       FROM public.meal_groups g
       LEFT JOIN public.meal_logs m ON m.smart_group_id = g.meal_group_id AND m.user_id = g.user_id
       LEFT JOIN public.food_items f ON f.food_id = m.food_id
       LEFT JOIN public.meal_nutrition_snapshots s ON s.meal_id = m.meal_id
       WHERE g.user_id = $1
         AND g.deleted_at IS NULL
         AND to_char(g.logged_at AT TIME ZONE $4, 'YYYY-MM-DD') >= $2
         AND to_char(g.logged_at AT TIME ZONE $4, 'YYYY-MM-DD') <= $3
       GROUP BY g.meal_group_id, g.log_type, g.eating_cue, g.logged_at
       ORDER BY g.logged_at DESC`,
      [relationalUserId, startDateKey, endDateKey, timezone],
    )

    const summary = emptySmartIntake()
    const dates = new Set<string>()
    const foods: string[] = []
    const seenFoods = new Set<string>()
    for (const row of result.rows) {
      summary.mealCount += 1
      dates.add(row.local_date)
      const hour = Number(row.local_hour)
      summary.hourCounts[hour] = (summary.hourCounts[hour] ?? 0) + 1
      if (row.log_type === 'UNPLANNED') {
        summary.unplannedCount += 1
        const dp = daypartFromHour(hour)
        summary.daypartCounts[dp.key] = (summary.daypartCounts[dp.key] ?? 0) + 1
      }
      if (row.eating_cue) {
        summary.cueCounts[row.eating_cue] = (summary.cueCounts[row.eating_cue] ?? 0) + 1
      }
      if (row.has_estimate) summary.estimatedMealsCount += 1
      if (row.calories !== null) { summary.caloriesRecorded += 1; summary.caloriesTotal += Number(row.calories) }
      if (row.protein_g !== null) { summary.proteinRecorded += 1; summary.proteinTotal += Number(row.protein_g) }
      if (row.carbs_g !== null) { summary.carbsRecorded += 1; summary.carbsTotal += Number(row.carbs_g) }
      if (row.fat_g !== null) { summary.fatRecorded += 1; summary.fatTotal += Number(row.fat_g) }
      if (row.fiber_g !== null) { summary.fiberRecorded += 1; summary.fiberTotal += Number(row.fiber_g) }
      if (row.sodium_mg !== null) { summary.sodiumRecorded += 1; summary.sodiumTotal += Number(row.sodium_mg) }
      for (const name of row.food_names ?? []) {
        const key = name.trim().toLowerCase()
        if (key && !seenFoods.has(key) && foods.length < 5) {
          seenFoods.add(key)
          foods.push(name.trim())
        }
      }
    }
    summary.activeDates = Array.from(dates)
    summary.recentFoods = foods
    return summary
  } catch {
    return emptySmartIntake()
  }
}

interface CombinedIntakeContext {
  mealCount: number
  activeDays: number
  caloriesRecorded: number
  caloriesTotal: number
  proteinRecorded: number
  proteinTotal: number
  carbsRecorded: number
  carbsTotal: number
  fatRecorded: number
  fatTotal: number
  fiberRecorded: number
  fiberTotal: number
  sodiumRecorded: number
  sodiumTotal: number
  unplannedCount: number
  cueTaggedCount: number
  cueDistribution: Array<{ key: string; label: string; count: number }>
  unplannedDaypartDistribution: Array<{ key: string; label: string; count: number }>
  commonHours: Array<{ hour: number; label: string; count: number }>
  recentFoods: string[]
  estimatedMealsCount: number
}

interface AssessmentProfileContext {
  healthEstimate: HealthEstimate
  effectiveGoal: GoalType | undefined
  bodyGoal: string | undefined
  workoutDaysPerWeek: number
  weightKg: number | undefined
  targetWeightKg: number | null
}

function buildPersonalized(
  userId: string,
  intake: CombinedIntakeContext,
  trends: Awaited<ReturnType<typeof getNutritionTrends>>,
  assessment: AssessmentProfileContext,
  preferences: Record<string, unknown>,
) {
  const ideas: FoodIdea[] = []
  const meals = intake.mealCount
  if (meals === 0) return []

  const activeDays = Math.max(intake.activeDays, 1)
  const estimateTag = intake.estimatedMealsCount > 0 ? ' (includes AI-estimated Smart Meals)' : ''
  const recentFoodsText = intake.recentFoods.length > 0 ? ` Recent meals include ${intake.recentFoods.slice(0, 3).join(', ')}.` : ''

  // 1. Calorie intake vs Health Assessment / Goal
  const referenceCalories = trends.goals.calories
    ?? assessment.healthEstimate.dailyCalorieTargetKcal
    ?? assessment.healthEstimate.maintenanceCaloriesKcal
  if (intake.caloriesRecorded >= 1 && referenceCalories != null && referenceCalories > 0) {
    const dailyAvgCalories = intake.caloriesTotal / activeDays
    const goalContext = assessment.bodyGoal === 'LEAN' || assessment.effectiveGoal === 'LOSE'
      ? 'lean / weight-loss assessment'
      : assessment.bodyGoal === 'BULK' || assessment.effectiveGoal === 'GAIN'
        ? 'muscle / weight-gain assessment'
        : 'maintenance assessment'

    if (dailyAvgCalories < referenceCalories * 0.85) {
      const pairing = compatibleFoodIdea(preferences, ['Balanced meals', 'Protein'])
      if (pairing) {
        ideas.push(recommendation('personal-calorie-support-v1', {
          title: 'Add a nourishing meal or pairing to support daily energy',
          foodIdea: pairing.foodIdea,
          description: 'Adding a balanced grain, protein, or vegetable serving helps close a daily energy gap sustainably.',
          whySuggested: `Your ${goalContext} estimates ~${referenceCalories} kcal/day, while recorded meals average ~${Math.round(dailyAvgCalories)} kcal/day across ${activeDays} active day(s)${estimateTag}.${recentFoodsText}`,
          observedPattern: `Calorie intake (${Math.round(dailyAvgCalories)} kcal/day avg) is below your ${referenceCalories} kcal/day reference.`,
          prepIdea: pairing.prepIdea,
          category: 'Balanced meals',
          source: 'personalized',
        }, pairing.ingredients, pairing.allergens, pairing))
      }
    } else if (
      dailyAvgCalories > referenceCalories * 1.15
      || ((assessment.effectiveGoal === 'LOSE' || assessment.bodyGoal === 'LEAN') && dailyAvgCalories > referenceCalories)
    ) {
      const lighterOption = compatibleFoodIdea(preferences, ['Fibre', 'Fruit & veg', 'Snack ideas'])
      if (lighterOption) {
        ideas.push(recommendation('personal-calorie-balance-v1', {
          title: 'Pair meals with lighter, high-satiety options',
          foodIdea: lighterOption.foodIdea,
          description: 'Fibre-rich vegetables and whole legumes add volume while keeping daily energy aligned with your goal.',
          whySuggested: `Your recorded intake averages ~${Math.round(dailyAvgCalories)} kcal/day across ${activeDays} active day(s)${estimateTag}, above your ~${referenceCalories} kcal/day ${goalContext}.`,
          observedPattern: `Assessed maintenance is ${assessment.healthEstimate.maintenanceCaloriesKcal ?? referenceCalories} kcal/day${assessment.healthEstimate.bmi != null ? ` (BMI ${assessment.healthEstimate.bmi})` : ''}.`,
          prepIdea: lighterOption.prepIdea,
          category: 'Balanced meals',
          source: 'personalized',
        }, lighterOption.ingredients, lighterOption.allergens, lighterOption))
      }
    } else {
      const balancedOption = compatibleFoodIdea(preferences, ['Balanced meals', 'Fruit & veg'])
      if (balancedOption) {
        ideas.push(recommendation('personal-calorie-steady-v1', {
          title: 'Keep daily meal energy consistent',
          foodIdea: balancedOption.foodIdea,
          description: 'Rotating balanced plates helps sustain steady energy around your target range.',
          whySuggested: `Your recorded daily calories (~${Math.round(dailyAvgCalories)} kcal/day across ${activeDays} active day(s)${estimateTag}) align closely with your ~${referenceCalories} kcal/day reference.${recentFoodsText}`,
          observedPattern: `Matches your ${goalContext} without exceeding your configured goal range.`,
          prepIdea: balancedOption.prepIdea,
          category: 'Balanced meals',
          source: 'personalized',
        }, balancedOption.ingredients, balancedOption.allergens, balancedOption))
      }
    }
  }

  // 2. Protein intake vs Body Weight / Workout Days / Goal
  const proteinReference = trends.goals.proteinG
    ?? (typeof assessment.weightKg === 'number' && assessment.weightKg > 0
      ? Math.round(assessment.weightKg * (assessment.workoutDaysPerWeek >= 3 || assessment.bodyGoal === 'LEAN' || assessment.bodyGoal === 'BULK' ? 1.2 : 0.9))
      : null)
  if (intake.proteinRecorded >= 1) {
    const dailyAvgProtein = intake.proteinTotal / activeDays
    const safePairing = compatibleFoodIdea(preferences, ['Protein', 'Balanced meals'])
    if (safePairing) {
      if (proteinReference !== null && dailyAvgProtein < proteinReference * 0.85) {
        ideas.push(recommendation('personal-protein-gap-v1', {
          title: 'Increase protein in a daily meal',
          foodIdea: safePairing.foodIdea,
          description: 'Adding lentils, sprouts, dairy, or legumes can lift daily protein intake steadily.',
          whySuggested: `Recorded meals average ~${Math.round(dailyAvgProtein)} g protein/day across ${intake.proteinRecorded} meal(s)${estimateTag}, below ~${proteinReference} g/day based on ${trends.goals.proteinG ? 'your configured goal' : `${assessment.weightKg} kg body weight and ${assessment.workoutDaysPerWeek} workout day(s)/week`}.`,
          observedPattern: 'Protein suggestions are filtered strictly by your dietary style and allergy preferences.',
          prepIdea: safePairing.prepIdea,
          category: 'Protein',
          source: 'personalized',
        }, safePairing.ingredients, safePairing.allergens, safePairing))
      } else if (meals >= 3 && intake.proteinRecorded >= 3) {
        ideas.push(recommendation('personal-protein-rotation-v1', {
          title: 'Explore another protein pairing',
          foodIdea: safePairing.foodIdea,
          description: 'A familiar lentil or grain pairing can keep daily protein intake varied.',
          whySuggested: proteinReference
            ? `Protein was recorded for ${intake.proteinRecorded} of ${meals} meals (~${Math.round(dailyAvgProtein)} g/day avg vs ~${proteinReference} g/day reference).`
            : `Protein was recorded for ${intake.proteinRecorded} of ${meals} meals in the last 30 days.`,
          observedPattern: 'Blank nutrition values remain unknown; ingredients are not inferred from meal names.',
          prepIdea: safePairing.prepIdea,
          category: 'Protein',
          source: 'personalized',
        }, safePairing.ingredients, safePairing.allergens, safePairing))
      }
    }
  }

  // 3. Recorded Fibre or Sodium observations from nutrition snapshots
  if (intake.fiberRecorded >= 1 && (intake.fiberTotal / activeDays) < 18) {
    const fibreIdea = compatibleFoodIdea(preferences, ['Fibre', 'Fruit & veg'])
    if (fibreIdea) {
      ideas.push(recommendation('personal-fibre-intake-v1', {
        title: 'Add a fibre-rich vegetable or whole-grain side',
        foodIdea: fibreIdea.foodIdea,
        description: 'Whole pulses, sprouts, vegetables, and millets help raise daily dietary fibre naturally.',
        whySuggested: `Recorded fibre averages ~${(intake.fiberTotal / activeDays).toFixed(1)} g/day across ${intake.fiberRecorded} meal(s)${estimateTag}, which leaves room to include more plant fibre.`,
        observedPattern: 'Unavailable micronutrients remain null and are not fabricated.',
        prepIdea: fibreIdea.prepIdea,
        category: 'Fibre',
        source: 'personalized',
      }, fibreIdea.ingredients, fibreIdea.allergens, fibreIdea))
    }
  }
  if (intake.sodiumRecorded >= 1 && (intake.sodiumTotal / activeDays) > 2300) {
    const freshIdea = compatibleFoodIdea(preferences, ['Fruit & veg', 'Fibre', 'Balanced meals'])
    if (freshIdea) {
      ideas.push(recommendation('personal-sodium-balance-v1', {
        title: 'Balance higher-sodium meals with fresh vegetables or fruit',
        foodIdea: freshIdea.foodIdea,
        description: 'Fresh, minimally seasoned sides help balance savoury prepared dishes.',
        whySuggested: `Recorded sodium averages ~${Math.round(intake.sodiumTotal / activeDays)} mg/day across ${intake.sodiumRecorded} meal(s)${estimateTag}.`,
        observedPattern: 'Home-prepared fresh sides allow easier control over added salt.',
        prepIdea: freshIdea.prepIdea,
        category: 'Fruit & veg',
        source: 'personalized',
      }, freshIdea.ingredients, freshIdea.allergens, freshIdea))
    }
  }

  // 4. Eating cues & timing patterns across MongoDB + Smart Meals
  if (intake.cueTaggedCount >= 3) {
    const cue = uniqueTop(intake.cueDistribution)
    if (cue) {
      const convenience = cue.key === 'CONVENIENCE'
      const safeSnack = compatibleFoodIdea(preferences, ['Snack ideas', 'Fruit & veg', 'Balanced meals'])
      if (safeSnack) ideas.push(recommendation(`personal-cue-${cue.key.toLowerCase()}-v1`, {
        title: convenience ? 'Make a low-prep option easier to reach' : 'Keep a flexible food idea nearby',
        foodIdea: safeSnack.foodIdea,
        description: 'Having a couple of suitable options in mind can make a food choice simpler.',
        whySuggested: `${cue.label} was the most frequently recorded cue (${cue.count} of ${intake.cueTaggedCount} cue-tagged meals) in the last 30 days.`,
        observedPattern: 'This describes the cue recorded; it does not explain why it occurred.',
        prepIdea: safeSnack.prepIdea,
        category: 'Snack ideas', source: 'personalized',
      }, safeSnack.ingredients, safeSnack.allergens, safeSnack))
    }
  }
  if (intake.unplannedCount >= 3) {
    const time = uniqueTop(intake.unplannedDaypartDistribution)
    if (time && time.count >= 3) {
      const safeSnack = compatibleFoodIdea(preferences, ['Snack ideas', 'Fruit & veg', 'Balanced meals'])
      if (safeSnack) ideas.push(recommendation(`personal-unplanned-${time.key.toLowerCase().replaceAll(' ', '-')}-v1`, {
        title: `Plan a convenient option for ${time.label.toLowerCase()}`,
        foodIdea: safeSnack.foodIdea,
        description: 'A prepared option can be convenient if it fits what you feel like eating.',
        whySuggested: `${time.count} of ${intake.unplannedCount} meals marked unplanned in the last 30 days were recorded during ${time.label.toLowerCase()}.`,
        observedPattern: 'This is a timing pattern in your entries, not a judgment about the meals.',
        prepIdea: safeSnack.prepIdea,
        category: 'Eating patterns', source: 'personalized',
      }, safeSnack.ingredients, safeSnack.allergens, safeSnack))
    }
  }
  const usualTime = intake.commonHours[0]
  if (meals >= 5 && usualTime && usualTime.count >= 3 && usualTime.count > (intake.commonHours[1]?.count ?? 0)) {
    ideas.push(recommendation(`personal-meal-time-${usualTime.hour}-v1`, {
      title: 'Make a frequently logged meal time easier', foodIdea: 'A ready idea could be vegetable dosa with sambar or dal and rice.',
      description: 'A little preparation can make a familiar meal easier to assemble.',
      whySuggested: `Around ${usualTime.label} was your most frequently recorded meal time, with ${usualTime.count} entries in the last 30 days.`,
      observedPattern: 'This reflects recorded timestamps and may not represent every meal.',
      prepIdea: 'Prepare a suitable accompaniment such as chutney, sambar, or cooked dal ahead.',
      category: 'Eating patterns', source: 'personalized',
    }, ['vegetable dosa', 'sambar', 'dal', 'rice', 'urad'], ['legumes'], { vegan: true, vegetarian: true, glutenFree: true, jainFriendly: false }))
  }
  return ideas.filter((idea) => allowedForPreferences(idea, preferences)).slice(0, 4).map((idea) => withIdentity(userId, idea))
}

function buildObservations(
  intake: CombinedIntakeContext,
  assessment: AssessmentProfileContext,
  trends: Awaited<ReturnType<typeof getNutritionTrends>>,
) {
  const observations: Array<{ title: string; detail: string }> = []
  if (intake.mealCount > 0) {
    observations.push({
      title: 'Recent meal history',
      detail: `${intake.mealCount} meal entries${intake.recentFoods.length ? ` (including ${intake.recentFoods.slice(0, 3).join(', ')})` : ''} were recorded in the last 30 days.`,
    })
  }
  const refKcal = trends.goals.calories ?? assessment.healthEstimate.dailyCalorieTargetKcal ?? assessment.healthEstimate.maintenanceCaloriesKcal
  if (intake.caloriesRecorded > 0 && refKcal != null) {
    const avgKcal = Math.round(intake.caloriesTotal / Math.max(intake.activeDays, 1))
    observations.push({
      title: 'Energy intake vs assessment',
      detail: `Average recorded intake is ~${avgKcal} kcal/day across ${intake.activeDays || 1} active day(s), compared with your ${refKcal} kcal/day reference.`,
    })
  }
  const cue = uniqueTop(intake.cueDistribution)
  if (cue && intake.cueTaggedCount >= 3) observations.push({ title: 'Recorded eating cues', detail: `${cue.label} was recorded most often (${cue.count} of ${intake.cueTaggedCount} cue-tagged meals).` })
  const unplannedTime = uniqueTop(intake.unplannedDaypartDistribution)
  if (unplannedTime && intake.unplannedCount >= 3) observations.push({ title: 'Unplanned meal timing', detail: `${unplannedTime.label} was the most common recorded time for unplanned meals (${unplannedTime.count} of ${intake.unplannedCount}).` })
  const hour = intake.commonHours[0]
  if (hour && hour.count >= 3 && hour.count > (intake.commonHours[1]?.count ?? 0)) observations.push({ title: 'Common meal time', detail: `Around ${hour.label} appears most often in your recorded timestamps (${hour.count} entries).` })
  return observations
}

function mergeBuckets(
  mongoItems: ReadonlyArray<{ key: string; label: string; count: number }>,
  smartCounts: Record<string, number>,
  labelLookup: Record<string, string>,
) {
  const map = new Map<string, { key: string; label: string; count: number }>()
  for (const item of mongoItems) {
    map.set(item.key, { ...item })
  }
  for (const [key, count] of Object.entries(smartCounts)) {
    const existing = map.get(key)
    if (existing) existing.count += count
    else map.set(key, { key, label: labelLookup[key] ?? key.toLowerCase(), count })
  }
  return Array.from(map.values())
}

export interface GetRecommendationsOptions {
  refresh?: boolean
  refreshRequestId?: string
  previousIds?: string[]
  date?: string
}

async function buildPlan(
  userId: string,
  postgresGoalsEnabled = false,
  config?: AppConfig,
  options: GetRecommendationsOptions = {},
) {
  const [settings, user] = await Promise.all([
    UserSettings.findOne({ userId }).lean(),
    User.findById(userId).lean(),
  ])
  const timezone = settings?.applicationPreferences?.timezone || 'UTC'
  const params = { range: '30' as const, timezone }
  // Keep getPatternsAnalytics Mongo-only here because loadSmartMealIntakeContext separately reads Smart Meals + nutrition snapshots.
  const [patterns, trends] = await Promise.all([
    getPatternsAnalytics(userId, params, false),
    getNutritionTrends(userId, params, postgresGoalsEnabled),
  ])
  const smart = postgresGoalsEnabled
    ? await loadSmartMealIntakeContext(userId, user?.email, patterns.startDate, patterns.endDate, timezone)
    : emptySmartIntake()

  const preferences = (settings?.foodPreferences ?? {}) as Record<string, unknown>
  const assessment = (settings?.healthAssessment ?? {}) as Record<string, unknown>
  const computedAge = user?.dateOfBirth ? calculateAgeFromDateOfBirth(user.dateOfBirth, timezone) : user?.age
  const effectiveGoal: GoalType | undefined = assessment.bodyGoal === 'LEAN' ? 'LOSE'
    : assessment.bodyGoal === 'BULK' ? 'GAIN'
      : assessment.bodyGoal ? 'MAINTAIN' : (assessment.goalType as GoalType | undefined)

  const personalization = getAssessmentCompletion({
    profile: {
      age: computedAge,
      dateOfBirth: user?.dateOfBirth,
      gender: user?.gender,
      sexForEquation: user?.sexForEquation as EquationSex | undefined,
      heightCm: user?.heightCm,
      weightKg: user?.weightKg,
      activityLevel: user?.activityLevel as ActivityLevel | undefined,
    },
    assessment: {
      pregnancyStatus: assessment.pregnancyStatus as 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | undefined,
      relevantConditionStatus: assessment.relevantConditionStatus as 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | undefined,
      goalType: assessment.goalType as GoalType | undefined,
      bodyGoal: assessment.bodyGoal as 'LEAN' | 'BULK' | 'MAINTAIN' | 'IMPROVE_FITNESS' | undefined,
      workoutDuration: assessment.workoutDuration as string | undefined,
      workoutDaysPerWeek: typeof assessment.workoutDaysPerWeek === 'number' ? assessment.workoutDaysPerWeek : undefined,
      targetWeightKg: typeof assessment.targetWeightKg === 'number' ? assessment.targetWeightKg : null,
      foodPreferencesReviewed: assessment.foodPreferencesReviewed === true,
    },
  })
  const healthEstimate = calculateHealthEstimate({
    age: computedAge,
    sexForEquation: user?.sexForEquation as EquationSex | undefined,
    heightCm: user?.heightCm,
    weightKg: user?.weightKg,
    activityLevel: user?.activityLevel as ActivityLevel | undefined,
    pregnancyStatus: assessment.pregnancyStatus as 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | undefined,
    relevantConditionStatus: assessment.relevantConditionStatus as 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | undefined,
    goalType: effectiveGoal,
  })

  const activeDaySet = new Set<string>([
    ...trends.days.filter((day) => day.mealCount > 0).map((day) => day.date),
    ...smart.activeDates,
  ])
  const hourMap = new Map<number, number>()
  for (const h of patterns.commonHours) hourMap.set(h.hour, (hourMap.get(h.hour) ?? 0) + h.count)
  for (const [hourKey, count] of Object.entries(smart.hourCounts)) {
    const hour = Number(hourKey)
    hourMap.set(hour, (hourMap.get(hour) ?? 0) + count)
  }
  const combinedCommonHours = Array.from(hourMap.entries())
    .map(([hour, count]) => ({ hour, label: formatHourLabel(hour), count }))
    .sort((a, b) => b.count - a.count)

  const combinedIntake: CombinedIntakeContext = {
    mealCount: patterns.mealCount + smart.mealCount,
    activeDays: activeDaySet.size,
    caloriesRecorded: trends.days.reduce((sum, d) => sum + (d.recorded.calories ?? 0), 0) + smart.caloriesRecorded,
    caloriesTotal: trends.days.reduce((sum, d) => sum + (d.caloriesTotal ?? 0), 0) + smart.caloriesTotal,
    proteinRecorded: trends.days.reduce((sum, d) => sum + (d.recorded.proteinG ?? 0), 0) + smart.proteinRecorded,
    proteinTotal: trends.days.reduce((sum, d) => sum + (d.proteinGTotal ?? 0), 0) + smart.proteinTotal,
    carbsRecorded: trends.days.reduce((sum, d) => sum + (d.recorded.carbsG ?? 0), 0) + smart.carbsRecorded,
    carbsTotal: trends.days.reduce((sum, d) => sum + (d.carbsGTotal ?? 0), 0) + smart.carbsTotal,
    fatRecorded: trends.days.reduce((sum, d) => sum + (d.recorded.fatG ?? 0), 0) + smart.fatRecorded,
    fatTotal: trends.days.reduce((sum, d) => sum + (d.fatGTotal ?? 0), 0) + smart.fatTotal,
    fiberRecorded: smart.fiberRecorded,
    fiberTotal: smart.fiberTotal,
    sodiumRecorded: smart.sodiumRecorded,
    sodiumTotal: smart.sodiumTotal,
    unplannedCount: patterns.unplannedCount + smart.unplannedCount,
    cueTaggedCount: patterns.cueTaggedCount + Object.values(smart.cueCounts).reduce((s, c) => s + c, 0),
    cueDistribution: mergeBuckets(patterns.cueDistribution, smart.cueCounts, {
      HUNGRY: 'Physical hunger',
      CRAVING: 'Cravings',
      OVERATE: 'Ate more than intended',
      JUST_BECAUSE: 'Other context',
    }),
    unplannedDaypartDistribution: mergeBuckets(patterns.unplannedDaypartDistribution, smart.daypartCounts, {
      MORNING: 'Morning',
      AFTERNOON: 'Afternoon',
      EVENING: 'Evening',
      LATE_NIGHT: 'Late night',
    }),
    commonHours: combinedCommonHours,
    recentFoods: smart.recentFoods,
    estimatedMealsCount: smart.estimatedMealsCount,
  }

  const assessmentContext: AssessmentProfileContext = {
    healthEstimate,
    effectiveGoal,
    bodyGoal: typeof assessment.bodyGoal === 'string' ? assessment.bodyGoal : undefined,
    workoutDaysPerWeek: typeof assessment.workoutDaysPerWeek === 'number' ? assessment.workoutDaysPerWeek : 0,
    weightKg: typeof user?.weightKg === 'number' ? user.weightKg : undefined,
    targetWeightKg: typeof assessment.targetWeightKg === 'number' ? assessment.targetWeightKg : null,
  }

  const ruleBasedPersonalized = personalization.personalizedRecommendationsAllowed
    ? buildPersonalized(userId, combinedIntake, trends, assessmentContext, preferences)
    : []

  const rotation = beginRecommendationRequest(userId, options)

  let gapResult: { rankedGaps: Array<{ key: string; name: string; consumed: number | null; dailyTarget: number | null; remaining: number | null; unit: string }>; recommendations: GapBasedFoodRecommendation[]; selectedFoodIds: string[] } = { rankedGaps: [], recommendations: [], selectedFoodIds: [] }
  if (personalization.personalizedRecommendationsAllowed) {
    try {
      const todayReport = await getPersonalizedNutritionReport(userId, {
        date: options.date,
        rangeDays: 1,
        postgresEnabled: postgresGoalsEnabled,
      })
      gapResult = buildGapBasedRecommendations(todayReport, preferences, userId, {
        refresh: options.refresh,
        refreshSequence: rotation.refreshSequence,
        previousFoodIds: rotation.previousFoodIds,
        previousRecommendationIds: rotation.previousRecommendationIds,
        recentFoodIds: rotation.recentFoodIds,
      })
    } catch {
      gapResult = { rankedGaps: [], recommendations: [], selectedFoodIds: [] }
    }
  }

  const aiResult = personalization.personalizedRecommendationsAllowed && combinedIntake.mealCount > 0 && config
    ? await generateAiRecommendations(config, {
        userId,
        goalType: effectiveGoal ?? null,
        activityLevel: user?.activityLevel ?? null,
        foodStyle: String(preferences.foodStyle ?? 'NOT_SET'),
        allergies: preferenceTokens(preferences.allergies),
        dietaryPreferences: preferenceTokens(preferences.dietaryPreferences),
        foodsToAvoid: preferenceTokens(preferences.foodsToAvoid),
        recentFoods: combinedIntake.recentFoods,
        mealCount: combinedIntake.mealCount,
        averageCaloriesKcal: combinedIntake.caloriesRecorded ? Math.round(combinedIntake.caloriesTotal / combinedIntake.caloriesRecorded) : null,
        averageProteinG: combinedIntake.proteinRecorded ? Math.round(combinedIntake.proteinTotal / combinedIntake.proteinRecorded) : null,
        averageCarbsG: combinedIntake.carbsRecorded ? Math.round(combinedIntake.carbsTotal / combinedIntake.carbsRecorded) : null,
        averageFatG: combinedIntake.fatRecorded ? Math.round(combinedIntake.fatTotal / combinedIntake.fatRecorded) : null,
        dailyCalorieTargetKcal: trends.goals.calories ?? healthEstimate.dailyCalorieTargetKcal ?? healthEstimate.maintenanceCaloriesKcal,
        proteinTargetG: trends.goals.proteinG ?? healthEstimate.macroTargets?.proteinG ?? null,
        nutrientGaps: gapResult.rankedGaps
          .filter((g) => g.dailyTarget !== null && g.remaining !== null)
          .slice(0, 6)
          .map((g) => ({
            key: g.key,
            name: g.name,
            consumed: g.consumed,
            dailyGoal: g.dailyTarget!,
            remaining: g.remaining!,
            unit: g.unit,
          })),
        candidateFoods: gapResult.recommendations.map((r) => ({
          name: r.suggestedFood,
          servingSize: r.servingSize,
          prepIdea: r.prepIdea,
          nutrientContribution: r.nutrientContribution.map((c) => ({ name: c.name, amount: c.amount, unit: c.unit })),
        })),
        refreshRequestId: rotation.refreshRequestId,
        refreshSequence: rotation.refreshSequence,
        previousSuggestions: rotation.previousFoodNames,
      }, { refresh: options.refresh })
    : { items: [], mode: 'UNAVAILABLE' as const, generatedAt: null, note: null }

  const generatedAt = aiResult.generatedAt ?? new Date().toISOString()
  const personalized = [...aiResult.items, ...gapResult.recommendations, ...ruleBasedPersonalized]
  const allowedGeneral = generalIdeas.filter((idea) => allowedForPreferences(idea, preferences))
  const rotationOffset = allowedGeneral.length > 0 && rotation.refreshSequence > 1
    ? (rotation.refreshSequence - 1) % allowedGeneral.length
    : 0
  const rotatedGeneral = rotationOffset > 0
    ? [...allowedGeneral.slice(rotationOffset), ...allowedGeneral.slice(0, rotationOffset)]
    : allowedGeneral
  const general = rotatedGeneral.map((idea) => withIdentity(userId, idea))

  recordShownRecommendations(userId, {
    foodIds: gapResult.selectedFoodIds,
    recIds: [...aiResult.items, ...gapResult.recommendations].map((item) => item.id),
    foodNames: [
      ...aiResult.items.map((item) => item.title),
      ...gapResult.recommendations.map((item) => item.suggestedFood),
    ],
    generatedAt,
  })
  const feedback = await RecommendationFeedback.find({ userId, recommendationKey: { $in: [...personalized, ...general].map((item) => item.id) } }).lean()
  const byKey = new Map(feedback.map((record) => [record.recommendationKey, record]))
  const notDismissed = (item: Recommendation) => byKey.get(item.id)?.relevant !== false
  const attach = (item: Recommendation): Recommendation => {
    const record = byKey.get(item.id)
    return {
      ...item,
      ...(record?.helpful != null ? { feedback: { helpful: record.helpful, ...(record.relevant != null ? { relevant: record.relevant } : {}) } } : record?.relevant != null ? { feedback: { relevant: record.relevant } } : {}),
      saved: Boolean(record?.saved),
    }
  }
  const nutritionCoverage = (['calories', 'proteinG', 'carbsG', 'fatG'] as const).map((key) => {
    const recordedEntries = key === 'calories'
      ? combinedIntake.caloriesRecorded
      : key === 'proteinG'
        ? combinedIntake.proteinRecorded
        : key === 'carbsG'
          ? combinedIntake.carbsRecorded
          : combinedIntake.fatRecorded
    const sum = key === 'calories'
      ? combinedIntake.caloriesTotal
      : key === 'proteinG'
        ? combinedIntake.proteinTotal
        : key === 'carbsG'
          ? combinedIntake.carbsTotal
          : combinedIntake.fatTotal
    return { key, recordedEntries, mealCount: combinedIntake.mealCount, averageKnown: recordedEntries ? sum / recordedEntries : null }
  })
  const labels: Record<string, string> = { calories: 'Calories', proteinG: 'Protein', carbsG: 'Carbohydrates', fatG: 'Fat' }
  const units: Record<string, string> = { calories: 'kcal', proteinG: 'g', carbsG: 'g', fatG: 'g' }
  return {
    period: { days: 30, startDate: patterns.startDate, endDate: patterns.endDate },
    mealCount: combinedIntake.mealCount,
    personalized: personalized.filter(notDismissed).map(attach),
    general: general.filter(notDismissed).map(attach),
    generation: {
      mode: aiResult.mode,
      generatedAt,
      note: aiResult.note,
      refreshRequestId: rotation.refreshRequestId,
      refreshSequence: rotation.refreshSequence,
    },
    nutritionCoverage: nutritionCoverage.map((item) => ({ ...item, label: labels[item.key], unit: units[item.key] })),
    observations: buildObservations(combinedIntake, assessmentContext, trends),
    hasEnoughHistory: combinedIntake.mealCount >= 3 || (smart.mealCount >= 1 && (smart.caloriesRecorded >= 1 || smart.proteinRecorded >= 1)),
    personalization: {
      allowed: personalization.personalizedRecommendationsAllowed,
      reason: personalization.personalizationReason,
    },
    dataSources: {
      mealHistory: smart.mealCount > 0 ? (patterns.mealCount > 0 ? 'COMBINED' : 'POSTGRESQL') : 'MONGODB',
      nutritionGoals: trends.dataSources.nutritionGoals,
    },
  }
}

export async function getRecommendations(
  userId: string,
  postgresGoalsEnabled = false,
  config?: AppConfig,
  options: GetRecommendationsOptions = {},
) {
  return buildPlan(userId, postgresGoalsEnabled, config, options)
}

export async function getRecommendation(userId: string, recommendationId: string, postgresGoalsEnabled = false) {
  const cachedAi = getCachedAiRecommendations(userId).find((item) => item.id === recommendationId)
  if (cachedAi) return cachedAi
  const plan = await buildPlan(userId, postgresGoalsEnabled)
  const recommendation = [...plan.personalized, ...plan.general].find((item) => item.id === recommendationId)
  if (!recommendation) throw new AppError(404, 'RECOMMENDATION_NOT_FOUND', 'This recommendation is not available for this account.')
  return recommendation
}

export async function updateRecommendationFeedback(userId: string, recommendationId: string, input: RecommendationFeedbackInput, postgresGoalsEnabled = false) {
  await getRecommendation(userId, recommendationId, postgresGoalsEnabled)
  const update: Record<string, boolean> = {}
  if (input.helpful !== undefined) update.helpful = input.helpful
  if (input.relevant !== undefined) update.relevant = input.relevant
  await RecommendationFeedback.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId), recommendationKey: recommendationId },
    { $set: update, $setOnInsert: { userId: new mongoose.Types.ObjectId(userId), recommendationKey: recommendationId } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  )
  return getRecommendation(userId, recommendationId, postgresGoalsEnabled)
}

export async function saveRecommendation(userId: string, recommendationId: string, postgresGoalsEnabled = false) {
  const recommendation = await getRecommendation(userId, recommendationId, postgresGoalsEnabled)
  const snapshot = {
    title: recommendation.title, foodIdea: recommendation.foodIdea, description: recommendation.description,
    whySuggested: recommendation.whySuggested, observedPattern: recommendation.observedPattern,
    prepIdea: recommendation.prepIdea, category: recommendation.category, source: recommendation.source,
    restriction: recommendation.restriction,
  }
  await RecommendationFeedback.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId), recommendationKey: recommendationId },
    { $set: { saved: true, recommendationSnapshot: snapshot }, $setOnInsert: { userId: new mongoose.Types.ObjectId(userId), recommendationKey: recommendationId } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  )
  return { ...recommendation, saved: true }
}

export async function unsaveRecommendation(userId: string, recommendationId: string) {
  const record = await RecommendationFeedback.findOne({ userId, recommendationKey: recommendationId, saved: true })
  if (!record) throw new AppError(404, 'SAVED_RECOMMENDATION_NOT_FOUND', 'This saved recommendation could not be found.')
  record.saved = false
  record.recommendationSnapshot = undefined
  await record.save()
  return { success: true }
}

export async function getSavedRecommendations(userId: string) {
  const [rows, settings, user] = await Promise.all([
    RecommendationFeedback.find({ userId, saved: true }).sort({ updatedAt: -1 }).limit(100).lean(),
    UserSettings.findOne({ userId }).select('foodPreferences healthAssessment applicationPreferences.timezone').lean(),
    User.findById(userId).lean(),
  ])
  const preferences = (settings?.foodPreferences ?? {}) as Record<string, unknown>
  const assessment = (settings?.healthAssessment ?? {}) as Record<string, unknown>
  const timezone = settings?.applicationPreferences?.timezone || 'UTC'
  const personalization = getAssessmentCompletion({
    profile: {
      age: user?.dateOfBirth ? calculateAgeFromDateOfBirth(user.dateOfBirth, timezone) : user?.age,
      dateOfBirth: user?.dateOfBirth,
      gender: user?.gender,
      sexForEquation: user?.sexForEquation as 'FEMALE' | 'MALE' | 'PREFER_NOT_TO_SAY' | undefined,
      heightCm: user?.heightCm,
      weightKg: user?.weightKg,
      activityLevel: user?.activityLevel as 'LOW' | 'MODERATE' | 'HIGH' | undefined,
    },
    assessment: {
      pregnancyStatus: assessment.pregnancyStatus as 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | undefined,
      relevantConditionStatus: assessment.relevantConditionStatus as 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | undefined,
      goalType: assessment.goalType as 'LOSE' | 'MAINTAIN' | 'GAIN' | undefined,
      bodyGoal: assessment.bodyGoal as 'LEAN' | 'BULK' | 'MAINTAIN' | 'IMPROVE_FITNESS' | undefined,
      workoutDuration: assessment.workoutDuration as string | undefined,
      workoutDaysPerWeek: typeof assessment.workoutDaysPerWeek === 'number' ? assessment.workoutDaysPerWeek : undefined,
      targetWeightKg: typeof assessment.targetWeightKg === 'number' ? assessment.targetWeightKg : null,
      foodPreferencesReviewed: assessment.foodPreferencesReviewed === true,
    },
  })
  return rows.flatMap((row) => {
    const snapshot = row.recommendationSnapshot
    if (!snapshot?.restriction) return []
    if (!personalization.personalizedRecommendationsAllowed && snapshot.source === 'personalized') return []
    const compatibility = {
      ...snapshot.restriction,
      baseId: 'saved-snapshot',
      ingredients: snapshot.restriction.ingredients ?? [],
      allergens: snapshot.restriction.allergens ?? [],
    } as FoodIdea
    if (!allowedForPreferences(compatibility, preferences)) return []
    return [{
      id: row.recommendationKey,
      title: snapshot.title,
      foodIdea: snapshot.foodIdea,
      description: snapshot.description,
      whySuggested: snapshot.whySuggested,
      observedPattern: snapshot.observedPattern,
      prepIdea: snapshot.prepIdea,
      category: snapshot.category as RecommendationCategory,
      source: snapshot.source as 'personalized' | 'general',
      saved: true,
      restriction: snapshot.restriction,
      ...(row.helpful != null ? { feedback: { helpful: row.helpful, ...(row.relevant != null ? { relevant: row.relevant } : {}) } } : row.relevant != null ? { feedback: { relevant: row.relevant } } : {}),
    } satisfies Recommendation]
  })
}

export function isRecommendationId(value: string) {
  return /^rec_[a-f\d]{32}$/.test(value)
}

export { categories as recommendationCategories }
