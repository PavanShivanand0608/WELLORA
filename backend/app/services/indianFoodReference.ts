import { createHash } from 'node:crypto'
import type { NutrientKey } from './personalizedNutrientGoalsService.js'
import type { PersonalizedNutritionReport, TrackedNutrientSummary } from './personalizedNutritionTrackingService.js'

export interface IndianFoodReferenceItem {
  id: string
  name: string
  servingSize: string
  prepIdea: string
  category: 'Protein' | 'Fibre' | 'Fruit & veg' | 'Balanced meals' | 'Snack ideas'
  ingredients: string[]
  allergens: string[]
  vegan: boolean
  vegetarian: boolean
  glutenFree: boolean
  jainFriendly: boolean
  nutrients: Partial<Record<NutrientKey, number>>
}

/**
 * Curated Indian food composition reference (ICMR-NIN / IFCT 2017 serving
 * estimates). Used deterministically for gap-based food recommendations;
 * never invented by an LLM.
 */
export const INDIAN_FOOD_REFERENCE: IndianFoodReferenceItem[] = [
  {
    id: 'ifct-moong-dal-bowl',
    name: 'Cooked yellow moong dal (1 bowl)',
    servingSize: '150 g cooked (1 katori)',
    prepIdea: 'Temper with cumin, turmeric, and a squeeze of lemon before serving.',
    category: 'Protein',
    ingredients: ['moong dal', 'lentils', 'cumin', 'turmeric'],
    allergens: ['legumes'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 158, proteinG: 10.6, carbsG: 26.2, fatG: 0.7, fiberG: 4.1, iron_mg: 2.1, magnesium_mg: 54, zinc_mg: 1.3, potassium_mg: 390, vitaminB9_ug: 85, sodiumMg: 12 },
  },
  {
    id: 'ifct-chana-sundal',
    name: 'Boiled Kabuli chana / chickpeas',
    servingSize: '100 g boiled (1/2 cup)',
    prepIdea: 'Toss with chopped cucumber, tomato, coriander, and lemon juice.',
    category: 'Protein',
    ingredients: ['chickpeas', 'chana', 'cucumber', 'tomato', 'lemon'],
    allergens: ['legumes'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: false,
    nutrients: { calories: 164, proteinG: 8.9, carbsG: 27.4, fatG: 2.6, fiberG: 7.6, iron_mg: 2.9, magnesium_mg: 48, zinc_mg: 1.5, potassium_mg: 291, vitaminB9_ug: 172, calcium_mg: 49, sodiumMg: 7 },
  },
  {
    id: 'ifct-plain-curd',
    name: 'Plain homemade curd (dahi)',
    servingSize: '150 g (1 katori)',
    prepIdea: 'Serve plain with roasted cumin or alongside lunch.',
    category: 'Balanced meals',
    ingredients: ['curd', 'milk', 'dairy'],
    allergens: ['milk', 'dairy'],
    vegan: false, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 92, proteinG: 5.2, carbsG: 6.8, fatG: 4.5, saturatedFatG: 2.8, calcium_mg: 210, vitaminB12_ug: 0.7, zinc_mg: 0.9, potassium_mg: 215, magnesium_mg: 19, vitaminA_ug: 48, sodiumMg: 68 },
  },
  {
    id: 'ifct-paneer-bhurji',
    name: 'Fresh paneer (cottage cheese)',
    servingSize: '75 g',
    prepIdea: 'Lightly sauté with capsicum, spinach, and mild spices.',
    category: 'Protein',
    ingredients: ['paneer', 'milk', 'dairy'],
    allergens: ['milk', 'dairy'],
    vegan: false, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 198, proteinG: 13.7, carbsG: 2.4, fatG: 15.1, saturatedFatG: 9.5, calcium_mg: 360, vitaminB12_ug: 0.9, zinc_mg: 1.8, vitaminA_ug: 110, sodiumMg: 24 },
  },
  {
    id: 'ifct-boiled-eggs',
    name: 'Boiled whole eggs',
    servingSize: '2 medium eggs (100 g)',
    prepIdea: 'Sprinkle with black pepper and serve with whole-wheat toast or fruit.',
    category: 'Protein',
    ingredients: ['egg', 'eggs'],
    allergens: ['egg', 'eggs'],
    vegan: false, vegetarian: false, glutenFree: true, jainFriendly: false,
    nutrients: { calories: 155, proteinG: 12.6, carbsG: 1.1, fatG: 10.6, saturatedFatG: 3.3, cholesterol_mg: 373, vitaminD_ug: 2.0, vitaminB12_ug: 1.1, vitaminA_ug: 149, iron_mg: 1.8, zinc_mg: 1.3, vitaminE_mg: 1.1, vitaminB9_ug: 44, sodiumMg: 124 },
  },
  {
    id: 'ifct-palak-sabzi',
    name: 'Steamed palak (spinach) preparation',
    servingSize: '150 g cooked (1 cup)',
    prepIdea: 'Lightly sauté with garlic or cumin and pair with dal or roti.',
    category: 'Fruit & veg',
    ingredients: ['palak', 'spinach', 'garlic', 'cumin'],
    allergens: [],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: false,
    nutrients: { calories: 42, proteinG: 4.3, carbsG: 5.4, fatG: 0.6, fiberG: 3.8, vitaminA_ug: 520, vitaminC_mg: 28, vitaminB9_ug: 146, iron_mg: 4.1, calcium_mg: 148, magnesium_mg: 118, potassium_mg: 690, vitaminE_mg: 2.8, sodiumMg: 95 },
  },
  {
    id: 'ifct-guava-amla',
    name: 'Fresh guava (amrood)',
    servingSize: '1 medium guava (120 g)',
    prepIdea: 'Slice fresh and enjoy as a mid-morning or evening fruit snack.',
    category: 'Fruit & veg',
    ingredients: ['guava', 'fruit'],
    allergens: [],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 68, proteinG: 2.5, carbsG: 14.3, fatG: 0.9, fiberG: 6.4, vitaminC_mg: 228, potassium_mg: 417, vitaminB9_ug: 49, magnesium_mg: 22, vitaminA_ug: 31, sodiumMg: 2 },
  },
  {
    id: 'ifct-almonds-flax',
    name: 'Soaked almonds and roasted flaxseeds',
    servingSize: '20 g almonds + 10 g flaxseeds',
    prepIdea: 'Soak almonds overnight and sprinkle ground flaxseed over curd or oats.',
    category: 'Snack ideas',
    ingredients: ['almonds', 'tree nuts', 'flaxseeds', 'seeds'],
    allergens: ['tree nuts', 'nuts'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 170, proteinG: 6.1, carbsG: 7.2, fatG: 14.1, saturatedFatG: 1.1, fiberG: 5.2, vitaminE_mg: 5.3, magnesium_mg: 93, calcium_mg: 78, iron_mg: 1.3, zinc_mg: 1.1, potassium_mg: 227, sodiumMg: 3 },
  },
  {
    id: 'ifct-ragi-roti',
    name: 'Ragi (finger millet) roti / porridge',
    servingSize: '2 small rotis (60 g flour)',
    prepIdea: 'Knead ragi flour with warm water and grated carrot or methi leaves.',
    category: 'Fibre',
    ingredients: ['ragi', 'finger millet', 'millet'],
    allergens: [],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 204, proteinG: 4.4, carbsG: 43.2, fatG: 1.1, fiberG: 6.9, calcium_mg: 218, iron_mg: 2.8, magnesium_mg: 82, potassium_mg: 245, zinc_mg: 1.4, sodiumMg: 6 },
  },
  {
    id: 'ifct-rohu-fish',
    name: 'Grilled or lightly curried fish (rohu / mackerel)',
    servingSize: '120 g cooked',
    prepIdea: 'Pan-sear or simmer in a light tomato-turmeric curry with minimal oil.',
    category: 'Protein',
    ingredients: ['fish', 'rohu', 'mackerel', 'turmeric'],
    allergens: ['fish', 'seafood'],
    vegan: false, vegetarian: false, glutenFree: true, jainFriendly: false,
    nutrients: { calories: 168, proteinG: 23.4, carbsG: 0, fatG: 7.5, saturatedFatG: 1.9, cholesterol_mg: 72, vitaminD_ug: 8.4, vitaminB12_ug: 4.2, potassium_mg: 380, magnesium_mg: 38, zinc_mg: 1.2, iron_mg: 1.1, sodiumMg: 62 },
  },
  {
    id: 'ifct-tofu-stirfry',
    name: 'Calcium-set tofu with mixed vegetables',
    servingSize: '120 g tofu + vegetables',
    prepIdea: 'Toss cubed tofu with bell peppers, broccoli, and sesame seeds.',
    category: 'Balanced meals',
    ingredients: ['tofu', 'soy', 'soybean', 'sesame', 'vegetables'],
    allergens: ['soy', 'sesame'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 145, proteinG: 14.2, carbsG: 5.5, fatG: 7.4, saturatedFatG: 1.1, fiberG: 2.4, calcium_mg: 310, iron_mg: 2.6, magnesium_mg: 52, zinc_mg: 1.4, potassium_mg: 240, sodiumMg: 14 },
  },
  {
    id: 'ifct-sesame-chikki-seeds',
    name: 'Roasted sesame (til) and pumpkin seeds',
    servingSize: '20 g (1.5 tbsp)',
    prepIdea: 'Dry-roast lightly and sprinkle over salads, porridge, or vegetables.',
    category: 'Snack ideas',
    ingredients: ['sesame', 'til', 'pumpkin seeds', 'seeds'],
    allergens: ['sesame'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 114, proteinG: 4.6, carbsG: 3.6, fatG: 9.8, saturatedFatG: 1.5, fiberG: 1.8, calcium_mg: 145, iron_mg: 2.2, zinc_mg: 1.6, magnesium_mg: 88, vitaminE_mg: 0.5, sodiumMg: 4 },
  },
  {
    id: 'ifct-rajma-bowl',
    name: 'Stewed rajma (red kidney beans)',
    servingSize: '150 g cooked (1 katori)',
    prepIdea: 'Simmer kidney beans with cumin, ginger, and tomato; serve with rice or roti.',
    category: 'Protein',
    ingredients: ['rajma', 'kidney beans', 'legumes', 'tomato', 'cumin'],
    allergens: ['legumes'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: false,
    nutrients: { calories: 185, proteinG: 11.4, carbsG: 32.0, fatG: 1.1, fiberG: 8.6, iron_mg: 3.2, magnesium_mg: 62, potassium_mg: 510, zinc_mg: 1.4, vitaminB9_ug: 165, calcium_mg: 44, sodiumMg: 14 },
  },
  {
    id: 'ifct-masoor-dal',
    name: 'Spiced masoor dal (red lentils)',
    servingSize: '150 g cooked (1 katori)',
    prepIdea: 'Cook red lentils with turmeric and curry leaves for a light protein-rich bowl.',
    category: 'Protein',
    ingredients: ['masoor dal', 'red lentils', 'lentils', 'turmeric'],
    allergens: ['legumes'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 165, proteinG: 11.8, carbsG: 27.5, fatG: 0.8, fiberG: 5.8, iron_mg: 3.6, magnesium_mg: 48, potassium_mg: 420, zinc_mg: 1.6, vitaminB9_ug: 180, sodiumMg: 10 },
  },
  {
    id: 'ifct-hung-curd-bowl',
    name: 'Thick hung curd (chakka dahi)',
    servingSize: '120 g (1/2 cup)',
    prepIdea: 'Whisk strained curd with a pinch of black pepper, herbs, or chopped cucumber.',
    category: 'Protein',
    ingredients: ['hung curd', 'greek yogurt', 'curd', 'milk', 'dairy'],
    allergens: ['milk', 'dairy'],
    vegan: false, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 126, proteinG: 10.4, carbsG: 5.2, fatG: 6.8, saturatedFatG: 4.2, calcium_mg: 245, vitaminB12_ug: 0.9, zinc_mg: 1.1, potassium_mg: 210, vitaminA_ug: 65, sodiumMg: 58 },
  },
  {
    id: 'ifct-soya-bhurji',
    name: 'Spiced soya granules / chunks bhurji',
    servingSize: '40 g dry chunks cooked with vegetables',
    prepIdea: 'Rehydrate soya granules and sauté with bell peppers, turmeric, and coriander.',
    category: 'Protein',
    ingredients: ['soy', 'soya chunks', 'soybean', 'vegetables', 'turmeric'],
    allergens: ['soy'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 162, proteinG: 20.8, carbsG: 13.4, fatG: 1.2, fiberG: 5.2, iron_mg: 4.4, calcium_mg: 140, magnesium_mg: 98, zinc_mg: 2.1, potassium_mg: 540, vitaminB9_ug: 95, sodiumMg: 22 },
  },
  {
    id: 'ifct-moong-chilla',
    name: 'Savory moong dal chilla',
    servingSize: '2 medium chillas (120 g)',
    prepIdea: 'Blend soaked yellow or green moong dal with ginger and cook on a lightly greased tawa.',
    category: 'Protein',
    ingredients: ['moong dal', 'lentils', 'ginger', 'coriander'],
    allergens: ['legumes'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 215, proteinG: 12.2, carbsG: 31.0, fatG: 4.2, fiberG: 4.9, iron_mg: 2.5, magnesium_mg: 64, potassium_mg: 410, zinc_mg: 1.5, vitaminB9_ug: 96, sodiumMg: 18 },
  },
  {
    id: 'ifct-grilled-chicken',
    name: 'Herb-grilled chicken breast',
    servingSize: '120 g cooked',
    prepIdea: 'Marinate with turmeric, lemon, and black pepper, then pan-grill with minimal oil.',
    category: 'Protein',
    ingredients: ['chicken', 'meat', 'lemon', 'turmeric'],
    allergens: [],
    vegan: false, vegetarian: false, glutenFree: true, jainFriendly: false,
    nutrients: { calories: 192, proteinG: 31.2, carbsG: 0, fatG: 6.4, saturatedFatG: 1.8, cholesterol_mg: 88, potassium_mg: 390, magnesium_mg: 34, zinc_mg: 1.3, vitaminB12_ug: 0.4, iron_mg: 1.1, sodiumMg: 78 },
  },
  {
    id: 'ifct-oats-chia-bowl',
    name: 'Rolled oats and chia seed porridge',
    servingSize: '45 g oats + 10 g chia seeds',
    prepIdea: 'Simmer oats in water or plant milk and top with soaked chia seeds and cinnamon.',
    category: 'Fibre',
    ingredients: ['oats', 'chia seeds', 'seeds', 'cinnamon'],
    allergens: [],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 218, proteinG: 7.8, carbsG: 34.6, fatG: 6.1, saturatedFatG: 0.9, fiberG: 8.2, iron_mg: 2.7, magnesium_mg: 96, zinc_mg: 1.9, calcium_mg: 92, potassium_mg: 235, sodiumMg: 6 },
  },
  {
    id: 'ifct-vegetable-dalia',
    name: 'Broken wheat (dalia) vegetable khichdi',
    servingSize: '180 g cooked (1 bowl)',
    prepIdea: 'Pressure-cook cracked wheat with carrots, peas, and mild cumin tempering.',
    category: 'Fibre',
    ingredients: ['dalia', 'wheat', 'carrot', 'peas', 'cumin'],
    allergens: ['gluten', 'wheat'],
    vegan: true, vegetarian: true, glutenFree: false, jainFriendly: false,
    nutrients: { calories: 196, proteinG: 6.8, carbsG: 38.4, fatG: 1.8, fiberG: 7.4, iron_mg: 2.4, magnesium_mg: 72, potassium_mg: 290, zinc_mg: 1.5, vitaminA_ug: 165, sodiumMg: 16 },
  },
  {
    id: 'ifct-roasted-chana',
    name: 'Roasted Bengal gram (chana)',
    servingSize: '40 g (1 small bowl)',
    prepIdea: 'Enjoy dry-roasted chana with a pinch of chaat masala or pair with fresh fruit.',
    category: 'Snack ideas',
    ingredients: ['roasted chana', 'chickpeas', 'legumes'],
    allergens: ['legumes'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 148, proteinG: 8.2, carbsG: 24.4, fatG: 2.1, fiberG: 6.7, iron_mg: 3.1, magnesium_mg: 52, potassium_mg: 315, zinc_mg: 1.4, vitaminB9_ug: 112, sodiumMg: 8 },
  },
  {
    id: 'ifct-amla-orange',
    name: 'Fresh orange segments & amla',
    servingSize: '150 g (1 medium orange + 1 amla)',
    prepIdea: 'Slice fresh citrus or pair chopped amla with a pinch of black salt as a daytime snack.',
    category: 'Fruit & veg',
    ingredients: ['orange', 'amla', 'citrus', 'fruit'],
    allergens: [],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 64, proteinG: 1.3, carbsG: 15.2, fatG: 0.2, fiberG: 3.6, vitaminC_mg: 145, potassium_mg: 265, vitaminB9_ug: 42, calcium_mg: 56, vitaminA_ug: 28, sodiumMg: 2 },
  },
  {
    id: 'ifct-moringa-leaves',
    name: 'Drumstick leaves (moringa) stir-fry',
    servingSize: '100 g cooked',
    prepIdea: 'Steam tender moringa leaves with grated coconut and cumin seeds.',
    category: 'Fruit & veg',
    ingredients: ['moringa', 'drumstick leaves', 'greens', 'cumin'],
    allergens: [],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 68, proteinG: 6.2, carbsG: 8.5, fatG: 1.2, fiberG: 3.9, vitaminA_ug: 490, vitaminC_mg: 48, calcium_mg: 285, iron_mg: 4.5, magnesium_mg: 86, potassium_mg: 360, vitaminE_mg: 1.8, sodiumMg: 14 },
  },
  {
    id: 'ifct-carrot-tomato-soup',
    name: 'Roasted carrot and tomato bowl',
    servingSize: '200 g cooked (1 bowl)',
    prepIdea: 'Simmer carrots and tomatoes with black pepper and basil; blend lightly for warmth.',
    category: 'Fruit & veg',
    ingredients: ['carrot', 'tomato', 'vegetables', 'basil'],
    allergens: [],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 74, proteinG: 2.1, carbsG: 15.4, fatG: 0.8, fiberG: 4.4, vitaminA_ug: 610, vitaminC_mg: 32, potassium_mg: 495, vitaminE_mg: 1.2, vitaminB9_ug: 34, sodiumMg: 24 },
  },
  {
    id: 'ifct-banana-walnut',
    name: 'Ripe banana with walnuts',
    servingSize: '1 medium banana (110 g) + 12 g walnuts',
    prepIdea: 'Slice banana and top with crushed walnuts for a potassium- and vitamin E-rich snack.',
    category: 'Snack ideas',
    ingredients: ['banana', 'fruit', 'walnuts', 'tree nuts', 'nuts'],
    allergens: ['tree nuts', 'nuts'],
    vegan: true, vegetarian: true, glutenFree: true, jainFriendly: true,
    nutrients: { calories: 176, proteinG: 3.1, carbsG: 26.8, fatG: 7.9, saturatedFatG: 0.8, fiberG: 3.8, potassium_mg: 445, magnesium_mg: 52, vitaminC_mg: 10, vitaminE_mg: 0.9, vitaminB9_ug: 28, sodiumMg: 2 },
  },
]

function preferenceTokens(values: unknown): string[] {
  return Array.isArray(values)
    ? values.filter((item): item is string => typeof item === 'string').map((item) => item.trim().toLowerCase()).filter(Boolean)
    : []
}

export function isFoodAllowed(food: IndianFoodReferenceItem, preferences: Record<string, unknown>): boolean {
  const style = String(preferences.foodStyle ?? 'NOT_SET').toUpperCase()
  const dietary = preferenceTokens(preferences.dietaryPreferences)
  const avoid = [...preferenceTokens(preferences.allergies), ...preferenceTokens(preferences.foodsToAvoid)]

  if (style === 'VEGAN' && !food.vegan) return false
  if (style === 'VEGETARIAN' && !food.vegetarian) return false
  if (dietary.some((d) => d.includes('vegan')) && !food.vegan) return false
  if (dietary.some((d) => d.includes('vegetarian')) && !food.vegetarian) return false
  if (dietary.some((d) => d.includes('gluten-free')) && !food.glutenFree) return false
  if (dietary.some((d) => d.includes('dairy-free')) && food.allergens.includes('dairy')) return false
  if (dietary.some((d) => d.includes('jain')) && !food.jainFriendly) return false
  if (dietary.some((d) => d.includes('no onion') || d.includes('no garlic')) && !food.jainFriendly) return false

  const hay = [...food.ingredients, ...food.allergens, food.name].join(' ').toLowerCase()
  if (avoid.some((token) => hay.includes(token) || food.allergens.some((a) => a.includes(token) || token.includes(a)))) {
    return false
  }
  return true
}

export interface GapBasedFoodRecommendation {
  id: string
  title: string
  foodIdea: string
  description: string
  whySuggested: string
  observedPattern: string
  prepIdea: string
  category: IndianFoodReferenceItem['category']
  source: 'personalized'
  saved: boolean
  restriction: {
    ingredients: string[]
    allergens: string[]
    vegan: boolean
    vegetarian: boolean
    glutenFree: boolean
    jainFriendly: boolean
  }
  nutrientGap: {
    key: NutrientKey
    name: string
    currentIntake: number | null
    dailyGoal: number
    remaining: number
    unit: string
  }
  suggestedFood: string
  servingSize: string
  nutrientContribution: Array<{ key: NutrientKey; name: string; amount: number; unit: string }>
}

export interface GapRecommendationOptions {
  refresh?: boolean
  refreshSequence?: number
  previousFoodIds?: string[]
  previousRecommendationIds?: string[]
  recentFoodIds?: string[]
}

function makeGapRecId(userId: string, gapKey: NutrientKey, foodId: string): string {
  return `rec_${createHash('sha256').update(`${userId}:gap:${gapKey}:${foodId}`).digest('hex').slice(0, 32)}`
}

export function buildGapBasedRecommendations(
  report: PersonalizedNutritionReport,
  preferences: Record<string, unknown>,
  userId: string,
  options: GapRecommendationOptions = {},
): { rankedGaps: TrackedNutrientSummary[]; recommendations: GapBasedFoodRecommendation[]; selectedFoodIds: string[] } {
  // Rank nutrients below today's target (exclude UPPER_LIMIT_ONLY and any nutrient near/above upper limit)
  const rankedGaps = report.nutrients
    .filter((n) =>
      n.dailyTarget !== null
      && n.dailyTarget > 0
      && (n.status === 'LOW' || (n.status === 'NO_DATA' && report.mealCount > 0))
      && n.availability !== 'UNAVAILABLE'
      && (n.remaining ?? n.dailyTarget) > 0,
    )
    .sort((a, b) => (a.percentage ?? 0) - (b.percentage ?? 0))

  const upperLimitedKeys = new Set(
    report.nutrients
      .filter((n) => n.status === 'NEAR_UPPER_LIMIT' || n.status === 'ABOVE_UPPER_LIMIT')
      .map((n) => n.key),
  )

  const eligibleFoods = INDIAN_FOOD_REFERENCE.filter((f) => isFoodAllowed(f, preferences))
  const recommendations: GapBasedFoodRecommendation[] = []
  const usedFoodIds = new Set<string>()
  const usedCategories = new Set<string>()
  const selectedFoodIds: string[] = []
  const previousFoodSet = new Set(options.previousFoodIds ?? [])
  const previousRecSet = new Set(options.previousRecommendationIds ?? [])
  const recentFoods = options.recentFoodIds ?? []
  const refreshSeq = options.refreshSequence ?? 0

  for (const gap of rankedGaps.slice(0, 5)) {
    const candidates = eligibleFoods
      .filter((f) => !usedFoodIds.has(f.id) && (f.nutrients[gap.key] ?? 0) > 0)
      // Do not pick a food that pushes a nutrient already near/above its upper limit
      .filter((f) => {
        for (const ulKey of upperLimitedKeys) {
          if ((f.nutrients[ulKey] ?? 0) > 0 && ulKey !== 'calories') return false
        }
        return true
      })

    if (candidates.length === 0) continue

    const hasNonPreviousAlternative = candidates.some((food) => {
      const recId = makeGapRecId(userId, gap.key, food.id)
      return !previousFoodSet.has(food.id) && !previousRecSet.has(recId)
    })

    const scored = candidates
      .map((food, index) => {
        const contribution = food.nutrients[gap.key] ?? 0
        const gapRatio = Math.min(1, contribution / Math.max(1, gap.remaining ?? gap.dailyTarget!))
        const bonus = rankedGaps
          .slice(0, 6)
          .reduce((sum, other) => sum + ((food.nutrients[other.key] ?? 0) > 0 && other.key !== gap.key ? 0.15 : 0), 0)
        const varietyBonus = usedCategories.has(food.category) ? 0 : 0.12
        const recId = makeGapRecId(userId, gap.key, food.id)
        const wasInPrevious = previousFoodSet.has(food.id) || previousRecSet.has(recId)
        const previousPenalty = wasInPrevious && hasNonPreviousAlternative ? 1.5 : (wasInPrevious ? 0.4 : 0)
        const recencyIdx = recentFoods.indexOf(food.id)
        const recencyPenalty = recencyIdx >= 0
          ? 0.45 * (1 - recencyIdx / Math.max(1, recentFoods.length))
          : 0
        // Deterministic rotation offset so exhausted or tied pools cycle cleanly across refreshes
        const rotationBonus = refreshSeq > 0
          ? ((index + refreshSeq) % candidates.length) * 0.02
          : 0
        return {
          food,
          score: gapRatio + bonus + varietyBonus + rotationBonus - previousPenalty - recencyPenalty,
        }
      })
      .sort((a, b) => b.score - a.score)

    const pick = scored[0]?.food
    if (!pick) continue
    usedFoodIds.add(pick.id)
    usedCategories.add(pick.category)
    selectedFoodIds.push(pick.id)

    const nutrientMap = new Map(report.nutrients.map((n) => [n.key, n]))
    const contributionList = Object.entries(pick.nutrients)
      .filter((entry): entry is [NutrientKey, number] => typeof entry[1] === 'number' && entry[1] > 0)
      .filter(([k]) => k === gap.key || rankedGaps.some((g) => g.key === k) || ['calories', 'proteinG', 'fiberG'].includes(k))
      .slice(0, 5)
      .map(([k, amt]) => {
        const meta = nutrientMap.get(k)
        return { key: k, name: meta?.name ?? k, amount: amt, unit: meta?.unit ?? '' }
      })

    const primaryAmt = pick.nutrients[gap.key] ?? 0
    const currentLabel = gap.consumed !== null ? `${gap.consumed} ${gap.unit}` : '0 recorded'
    const remaining = gap.remaining ?? gap.dailyTarget!

    const id = makeGapRecId(userId, gap.key, pick.id)
    recommendations.push({
      id,
      title: `Boost ${gap.name.toLowerCase()} with ${pick.name}`,
      foodIdea: `${pick.name} (${pick.servingSize}).`,
      description: `Provides ${primaryAmt} ${gap.unit} of ${gap.name.toLowerCase()} per serving toward your remaining ${remaining} ${gap.unit}.`,
      whySuggested: `Your ${gap.name.toLowerCase()} intake today is ${currentLabel} vs your ${gap.dailyTarget} ${gap.unit} personalized goal (${remaining} ${gap.unit} remaining).`,
      observedPattern: `Below today's ${gap.name.toLowerCase()} target based on ${report.mealCount} saved meal(s).`,
      prepIdea: pick.prepIdea,
      category: pick.category,
      source: 'personalized',
      saved: false,
      restriction: {
        ingredients: pick.ingredients,
        allergens: pick.allergens,
        vegan: pick.vegan,
        vegetarian: pick.vegetarian,
        glutenFree: pick.glutenFree,
        jainFriendly: pick.jainFriendly,
      },
      nutrientGap: {
        key: gap.key,
        name: gap.name,
        currentIntake: gap.consumed,
        dailyGoal: gap.dailyTarget!,
        remaining,
        unit: gap.unit,
      },
      suggestedFood: pick.name,
      servingSize: pick.servingSize,
      nutrientContribution: contributionList,
    })
  }

  return { rankedGaps, recommendations, selectedFoodIds }
}
