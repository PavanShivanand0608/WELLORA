import { UserSettings } from '../models/index.js'
import { getHealthAssessment } from './healthAssessmentService.js'
import { getNutritionGoalValues } from './healthGoalsService.js'

export type MealPlanSlot = 'BREAKFAST' | 'MORNING_SNACK' | 'LUNCH' | 'EVENING_SNACK' | 'DINNER'
export type MealPlanCategory = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'
export type DietTag = 'VEGAN' | 'VEGETARIAN' | 'NON_VEGETARIAN'

export interface MealTemplateNutrition {
  caloriesKcal: number
  proteinG: number
  carbohydratesG: number
  totalFatG: number
  fiberG: number
  vitaminA: number | null
  vitaminC: number | null
  vitaminD: number | null
  vitaminE: number | null
  vitaminB12: number | null
  folate: number | null
  calciumMg: number | null
  ironMg: number | null
  magnesiumMg: number | null
  potassiumMg: number | null
  sodiumMg: number | null
  zincMg: number | null
}

interface MealTemplate {
  id: string
  slot: MealPlanSlot
  mealType: MealPlanCategory
  defaultTime: string
  name: string
  description: string
  servingUnit: string
  baseServingQuantity: number
  prepTimeMinutes: number
  dietTag: DietTag
  allergenTags: string[]
  ingredients: Array<{ name: string; amount: string }>
  instructions: string[]
  baseNutrition: MealTemplateNutrition
}

export interface SuggestedMealItem {
  id: string
  slot: MealPlanSlot
  slotLabel: string
  mealType: MealPlanCategory
  defaultTime: string
  name: string
  description: string
  servingQuantity: number
  servingUnit: string
  prepTimeMinutes: number
  dietTag: DietTag
  ingredients: Array<{ name: string; amount: string }>
  instructions: string[]
  nutrition: MealTemplateNutrition
  nutritionSource: 'ESTIMATED_PORTION_GUIDE'
  targetSharePercent: number
}

export interface SuggestedMealSlotGroup {
  slot: MealPlanSlot
  slotLabel: string
  mealType: MealPlanCategory
  targetCaloriesKcal: number
  primary: SuggestedMealItem | null
  alternatives: SuggestedMealItem[]
}

export interface WeeklyPlanDay {
  dayIndex: number
  date: string
  meals: SuggestedMealItem[]
  totals: {
    caloriesKcal: number
    proteinG: number
    carbohydratesG: number
    totalFatG: number
    fiberG: number
  }
}

export interface PersonalizedMealPlanResponse {
  assessmentComplete: boolean
  missingFields: string[]
  medicalGuidanceNote: string | null
  profileSummary: {
    age: number | null
    heightCm: number | null
    weightKg: number | null
    targetWeightKg: number | null
    bmi: number | null
    activityLevel: string | null
    goalType: string | null
    maintenanceCaloriesKcal: number | null
    dailyCalorieTargetKcal: number | null
    macroTargets: { proteinG: number; carbsG: number; fatG: number } | null
    foodStyle: string
    allergies: string[]
    dietaryPreferences: string[]
    foodsToAvoid: string[]
  }
  slots: SuggestedMealSlotGroup[]
  dailyTotals: {
    caloriesKcal: number
    proteinG: number
    carbohydratesG: number
    totalFatG: number
    fiberG: number
  }
  disclaimer: string
}

const SLOT_META: Record<MealPlanSlot, { label: string; mealType: MealPlanCategory; share: number; defaultTime: string }> = {
  BREAKFAST: { label: 'Breakfast', mealType: 'BREAKFAST', share: 0.25, defaultTime: '08:00' },
  MORNING_SNACK: { label: 'Morning snack', mealType: 'SNACK', share: 0.1, defaultTime: '10:45' },
  LUNCH: { label: 'Lunch', mealType: 'LUNCH', share: 0.3, defaultTime: '13:00' },
  EVENING_SNACK: { label: 'Evening snack', mealType: 'SNACK', share: 0.1, defaultTime: '16:30' },
  DINNER: { label: 'Dinner', mealType: 'DINNER', share: 0.25, defaultTime: '19:30' },
}

const MEAL_TEMPLATES: MealTemplate[] = [
  // BREAKFAST
  {
    id: 'bf-idli-sambar',
    slot: 'BREAKFAST',
    mealType: 'BREAKFAST',
    defaultTime: '08:00',
    name: 'Steamed idli with vegetable sambar',
    description: 'Fermented rice-lentil cakes paired with warm lentil and vegetable stew.',
    servingUnit: 'serving',
    baseServingQuantity: 1,
    prepTimeMinutes: 20,
    dietTag: 'VEGAN',
    allergenTags: [],
    ingredients: [
      { name: 'Steamed idli', amount: '3 pieces' },
      { name: 'Mixed vegetable sambar', amount: '1 cup' },
      { name: 'Curry leaves & mustard tempering', amount: '1 tsp oil' },
    ],
    instructions: [
      'Steam fermented idli batter for 10–12 minutes until fluffy.',
      'Simmer cooked toor dal with carrots, drumsticks, and sambar spice.',
      'Serve hot with sambar.',
    ],
    baseNutrition: {
      caloriesKcal: 360, proteinG: 13, carbohydratesG: 64, totalFatG: 5, fiberG: 7,
      vitaminA: 90, vitaminC: 14, vitaminD: null, vitaminE: null, vitaminB12: null, folate: 68,
      calciumMg: 65, ironMg: 3.1, magnesiumMg: 58, potassiumMg: 420, sodiumMg: 460, zincMg: 1.4,
    },
  },
  {
    id: 'bf-oats-chia',
    slot: 'BREAKFAST',
    mealType: 'BREAKFAST',
    defaultTime: '08:00',
    name: 'Rolled oats with chia seeds & berries',
    description: 'Warm whole-grain oats topped with chia seeds and seasonal fruit.',
    servingUnit: 'bowl',
    baseServingQuantity: 1,
    prepTimeMinutes: 10,
    dietTag: 'VEGAN',
    allergenTags: ['gluten'],
    ingredients: [
      { name: 'Rolled oats', amount: '50 g' },
      { name: 'Unsweetened soy or oat milk', amount: '200 ml' },
      { name: 'Chia seeds', amount: '1 tbsp' },
      { name: 'Mixed berries', amount: '75 g' },
    ],
    instructions: [
      'Simmer rolled oats in plant milk for 5–7 minutes, stirring occasionally.',
      'Stir in chia seeds and top with fresh berries.',
    ],
    baseNutrition: {
      caloriesKcal: 350, proteinG: 14, carbohydratesG: 52, totalFatG: 9, fiberG: 10,
      vitaminA: 25, vitaminC: 24, vitaminD: null, vitaminE: 1.4, vitaminB12: null, folate: 42,
      calciumMg: 240, ironMg: 3.2, magnesiumMg: 95, potassiumMg: 380, sodiumMg: 95, zincMg: 2.1,
    },
  },
  {
    id: 'bf-paneer-besan-chilla',
    slot: 'BREAKFAST',
    mealType: 'BREAKFAST',
    defaultTime: '08:00',
    name: 'Besan chilla with grated paneer & herbs',
    description: 'Savory chickpea-flour pancakes stuffed with spiced paneer and vegetables.',
    servingUnit: 'serving',
    baseServingQuantity: 1,
    prepTimeMinutes: 15,
    dietTag: 'VEGETARIAN',
    allergenTags: ['dairy'],
    ingredients: [
      { name: 'Chickpea flour (besan)', amount: '60 g' },
      { name: 'Low-fat paneer', amount: '60 g' },
      { name: 'Onion, tomato & coriander', amount: '60 g' },
      { name: 'Olive or groundnut oil', amount: '1 tsp' },
    ],
    instructions: [
      'Whisk chickpea flour with water, turmeric, cumin, and chopped vegetables.',
      'Cook thin pancakes on a lightly oiled pan and fold in grated paneer.',
    ],
    baseNutrition: {
      caloriesKcal: 390, proteinG: 23, carbohydratesG: 37, totalFatG: 16, fiberG: 7,
      vitaminA: 110, vitaminC: 16, vitaminD: null, vitaminE: null, vitaminB12: 0.4, folate: 95,
      calciumMg: 280, ironMg: 3.5, magnesiumMg: 82, potassiumMg: 510, sodiumMg: 340, zincMg: 2.2,
    },
  },
  {
    id: 'bf-egg-toast-avocado',
    slot: 'BREAKFAST',
    mealType: 'BREAKFAST',
    defaultTime: '08:00',
    name: 'Scrambled eggs on whole-grain toast with spinach',
    description: 'Protein-rich scrambled eggs with sautéed spinach and whole-grain toast.',
    servingUnit: 'serving',
    baseServingQuantity: 1,
    prepTimeMinutes: 12,
    dietTag: 'NON_VEGETARIAN',
    allergenTags: ['eggs', 'gluten'],
    ingredients: [
      { name: 'Whole eggs', amount: '2 large' },
      { name: 'Whole-grain bread', amount: '2 slices' },
      { name: 'Baby spinach', amount: '50 g' },
      { name: 'Olive oil', amount: '1 tsp' },
    ],
    instructions: [
      'Wilt spinach in a nonstick pan with olive oil.',
      'Scramble whisked eggs gently until soft-set and serve over toasted bread.',
    ],
    baseNutrition: {
      caloriesKcal: 380, proteinG: 21, carbohydratesG: 32, totalFatG: 18, fiberG: 6,
      vitaminA: 340, vitaminC: 15, vitaminD: 2.0, vitaminE: 1.9, vitaminB12: 1.1, folate: 115,
      calciumMg: 125, ironMg: 3.6, magnesiumMg: 68, potassiumMg: 460, sodiumMg: 420, zincMg: 1.9,
    },
  },

  // MORNING SNACK
  {
    id: 'ms-roasted-chana-fruit',
    slot: 'MORNING_SNACK',
    mealType: 'SNACK',
    defaultTime: '10:45',
    name: 'Roasted chickpeas & apple slices',
    description: 'Crunchy roasted chickpeas paired with crisp apple slices.',
    servingUnit: 'serving',
    baseServingQuantity: 1,
    prepTimeMinutes: 5,
    dietTag: 'VEGAN',
    allergenTags: [],
    ingredients: [
      { name: 'Roasted chickpeas', amount: '35 g' },
      { name: 'Medium apple', amount: '150 g' },
    ],
    instructions: ['Slice apple and pair with dry-roasted spiced chickpeas.'],
    baseNutrition: {
      caloriesKcal: 200, proteinG: 8, carbohydratesG: 38, totalFatG: 2.5, fiberG: 8,
      vitaminA: 5, vitaminC: 8, vitaminD: null, vitaminE: null, vitaminB12: null, folate: 55,
      calciumMg: 38, ironMg: 1.8, magnesiumMg: 45, potassiumMg: 390, sodiumMg: 110, zincMg: 0.9,
    },
  },
  {
    id: 'ms-greek-yogurt-seeds',
    slot: 'MORNING_SNACK',
    mealType: 'SNACK',
    defaultTime: '10:45',
    name: 'Plain yogurt with pumpkin seeds',
    description: 'Unsweetened yogurt topped with toasted pumpkin seeds and cinnamon.',
    servingUnit: 'bowl',
    baseServingQuantity: 1,
    prepTimeMinutes: 5,
    dietTag: 'VEGETARIAN',
    allergenTags: ['dairy'],
    ingredients: [
      { name: 'Plain low-fat yogurt', amount: '170 g' },
      { name: 'Pumpkin seeds', amount: '15 g' },
    ],
    instructions: ['Spoon yogurt into a bowl and sprinkle with pumpkin seeds and cinnamon.'],
    baseNutrition: {
      caloriesKcal: 190, proteinG: 16, carbohydratesG: 10, totalFatG: 9, fiberG: 1.5,
      vitaminA: 30, vitaminC: 1, vitaminD: null, vitaminE: null, vitaminB12: 0.9, folate: 22,
      calciumMg: 210, ironMg: 1.4, magnesiumMg: 95, potassiumMg: 310, sodiumMg: 85, zincMg: 1.9,
    },
  },
  {
    id: 'ms-almonds-pear',
    slot: 'MORNING_SNACK',
    mealType: 'SNACK',
    defaultTime: '10:45',
    name: 'Fresh pear & raw almonds',
    description: 'High-fiber sliced pear with a measured handful of almonds.',
    servingUnit: 'serving',
    baseServingQuantity: 1,
    prepTimeMinutes: 3,
    dietTag: 'VEGAN',
    allergenTags: ['nuts', 'almonds'],
    ingredients: [
      { name: 'Medium pear', amount: '160 g' },
      { name: 'Raw almonds', amount: '18 g' },
    ],
    instructions: ['Wash and slice pear; serve alongside almonds.'],
    baseNutrition: {
      caloriesKcal: 195, proteinG: 5, carbohydratesG: 28, totalFatG: 9, fiberG: 7,
      vitaminA: 2, vitaminC: 7, vitaminD: null, vitaminE: 4.6, vitaminB12: null, folate: 18,
      calciumMg: 62, ironMg: 0.9, magnesiumMg: 58, potassiumMg: 320, sodiumMg: 2, zincMg: 0.7,
    },
  },

  // LUNCH
  {
    id: 'ln-dal-brown-rice-sabzi',
    slot: 'LUNCH',
    mealType: 'LUNCH',
    defaultTime: '13:00',
    name: 'Yellow dal, brown rice & sautéed greens',
    description: 'Balanced lentil curry with brown rice, seasonal greens, and cucumber salad.',
    servingUnit: 'plate',
    baseServingQuantity: 1,
    prepTimeMinutes: 25,
    dietTag: 'VEGAN',
    allergenTags: [],
    ingredients: [
      { name: 'Cooked moong/masoor dal', amount: '1 cup' },
      { name: 'Cooked brown rice', amount: '1 cup' },
      { name: 'Sautéed spinach & beans', amount: '120 g' },
      { name: 'Cucumber & tomato salad', amount: '80 g' },
    ],
    instructions: [
      'Simmer yellow lentils with turmeric, garlic, and cumin.',
      'Steam or sauté mixed greens lightly with 1 tsp oil.',
      'Serve alongside cooked brown rice and fresh cucumber salad.',
    ],
    baseNutrition: {
      caloriesKcal: 520, proteinG: 20, carbohydratesG: 86, totalFatG: 9, fiberG: 13,
      vitaminA: 240, vitaminC: 26, vitaminD: null, vitaminE: 1.5, vitaminB12: null, folate: 185,
      calciumMg: 120, ironMg: 5.2, magnesiumMg: 145, potassiumMg: 820, sodiumMg: 390, zincMg: 2.6,
    },
  },
  {
    id: 'ln-rajma-quinoa-bowl',
    slot: 'LUNCH',
    mealType: 'LUNCH',
    defaultTime: '13:00',
    name: 'Kidney bean (rajma) & quinoa power bowl',
    description: 'Spiced kidney beans over fluffy quinoa with roasted bell peppers and lime.',
    servingUnit: 'bowl',
    baseServingQuantity: 1,
    prepTimeMinutes: 25,
    dietTag: 'VEGAN',
    allergenTags: [],
    ingredients: [
      { name: 'Cooked kidney beans in tomato-onion gravy', amount: '180 g' },
      { name: 'Cooked quinoa', amount: '140 g' },
      { name: 'Roasted bell peppers & zucchini', amount: '100 g' },
    ],
    instructions: [
      'Warm spiced kidney beans in tomato-onion base.',
      'Arrange over cooked quinoa with roasted vegetables and fresh lime.',
    ],
    baseNutrition: {
      caloriesKcal: 510, proteinG: 22, carbohydratesG: 82, totalFatG: 10, fiberG: 15,
      vitaminA: 150, vitaminC: 58, vitaminD: null, vitaminE: null, vitaminB12: null, folate: 195,
      calciumMg: 95, ironMg: 5.6, magnesiumMg: 165, potassiumMg: 890, sodiumMg: 410, zincMg: 2.9,
    },
  },
  {
    id: 'ln-paneer-roti-salad',
    slot: 'LUNCH',
    mealType: 'LUNCH',
    defaultTime: '13:00',
    name: 'Grilled paneer tikka, whole-wheat roti & salad',
    description: 'Herb-marinated paneer with whole-wheat flatbread and crisp salad.',
    servingUnit: 'plate',
    baseServingQuantity: 1,
    prepTimeMinutes: 25,
    dietTag: 'VEGETARIAN',
    allergenTags: ['dairy', 'gluten'],
    ingredients: [
      { name: 'Grilled paneer cubes', amount: '110 g' },
      { name: 'Whole-wheat rotis', amount: '2 medium' },
      { name: 'Mint yogurt dip & mixed salad', amount: '120 g' },
    ],
    instructions: [
      'Marinate paneer with yogurt, turmeric, and ginger-garlic; grill until golden.',
      'Serve with warm whole-wheat rotis and crisp salad.',
    ],
    baseNutrition: {
      caloriesKcal: 540, proteinG: 27, carbohydratesG: 54, totalFatG: 23, fiberG: 8,
      vitaminA: 160, vitaminC: 22, vitaminD: null, vitaminE: null, vitaminB12: 0.7, folate: 75,
      calciumMg: 430, ironMg: 3.4, magnesiumMg: 92, potassiumMg: 540, sodiumMg: 480, zincMg: 2.8,
    },
  },
  {
    id: 'ln-grilled-chicken-rice-bowl',
    slot: 'LUNCH',
    mealType: 'LUNCH',
    defaultTime: '13:00',
    name: 'Herb-grilled chicken breast, rice & roasted broccoli',
    description: 'Lean grilled chicken served with steamed rice and garlic-roasted broccoli.',
    servingUnit: 'bowl',
    baseServingQuantity: 1,
    prepTimeMinutes: 25,
    dietTag: 'NON_VEGETARIAN',
    allergenTags: [],
    ingredients: [
      { name: 'Grilled chicken breast', amount: '140 g' },
      { name: 'Cooked rice', amount: '150 g' },
      { name: 'Roasted broccoli & carrots', amount: '130 g' },
      { name: 'Olive oil & lemon dressing', amount: '1 tsp' },
    ],
    instructions: [
      'Season chicken breast with herbs, pepper, and lemon; grill until cooked through.',
      'Roast broccoli and carrots at 200°C for 15 minutes and serve with rice.',
    ],
    baseNutrition: {
      caloriesKcal: 515, proteinG: 42, carbohydratesG: 56, totalFatG: 12, fiberG: 6,
      vitaminA: 290, vitaminC: 72, vitaminD: null, vitaminE: 1.6, vitaminB12: 0.5, folate: 88,
      calciumMg: 68, ironMg: 2.3, magnesiumMg: 84, potassiumMg: 760, sodiumMg: 410, zincMg: 1.9,
    },
  },

  // EVENING SNACK
  {
    id: 'es-sprouts-chaat',
    slot: 'EVENING_SNACK',
    mealType: 'SNACK',
    defaultTime: '16:30',
    name: 'Moong sprouts salad with lemon',
    description: 'Steamed mung bean sprouts tossed with cucumber, tomato, and lemon juice.',
    servingUnit: 'bowl',
    baseServingQuantity: 1,
    prepTimeMinutes: 10,
    dietTag: 'VEGAN',
    allergenTags: [],
    ingredients: [
      { name: 'Steamed moong sprouts', amount: '100 g' },
      { name: 'Diced cucumber & tomato', amount: '80 g' },
      { name: 'Lemon juice & chaat spice', amount: 'to taste' },
    ],
    instructions: ['Steam sprouts for 4 minutes, cool slightly, and toss with vegetables and lemon.'],
    baseNutrition: {
      caloriesKcal: 165, proteinG: 11, carbohydratesG: 26, totalFatG: 1.2, fiberG: 7,
      vitaminA: 38, vitaminC: 24, vitaminD: null, vitaminE: null, vitaminB12: null, folate: 120,
      calciumMg: 42, ironMg: 2.1, magnesiumMg: 54, potassiumMg: 420, sodiumMg: 140, zincMg: 1.1,
    },
  },
  {
    id: 'es-peanut-makhana',
    slot: 'EVENING_SNACK',
    mealType: 'SNACK',
    defaultTime: '16:30',
    name: 'Roasted fox nuts (makhana) & peanuts',
    description: 'Lightly roasted fox nuts tossed with a small portion of roasted peanuts.',
    servingUnit: 'cup',
    baseServingQuantity: 1,
    prepTimeMinutes: 8,
    dietTag: 'VEGAN',
    allergenTags: ['peanuts'],
    ingredients: [
      { name: 'Roasted makhana', amount: '25 g' },
      { name: 'Roasted peanuts', amount: '15 g' },
    ],
    instructions: ['Dry roast makhana until crisp and toss with roasted peanuts and black pepper.'],
    baseNutrition: {
      caloriesKcal: 180, proteinG: 6, carbohydratesG: 22, totalFatG: 8, fiberG: 3.5,
      vitaminA: null, vitaminC: null, vitaminD: null, vitaminE: 1.2, vitaminB12: null, folate: 28,
      calciumMg: 25, ironMg: 0.9, magnesiumMg: 48, potassiumMg: 210, sodiumMg: 110, zincMg: 0.8,
    },
  },
  {
    id: 'es-banana-whey-milk',
    slot: 'EVENING_SNACK',
    mealType: 'SNACK',
    defaultTime: '16:30',
    name: 'Spiced buttermilk & roasted sesame crackers',
    description: 'Refreshing cumin buttermilk paired with crisp whole-grain crackers.',
    servingUnit: 'serving',
    baseServingQuantity: 1,
    prepTimeMinutes: 5,
    dietTag: 'VEGETARIAN',
    allergenTags: ['dairy', 'gluten', 'sesame'],
    ingredients: [
      { name: 'Spiced buttermilk (chaas)', amount: '250 ml' },
      { name: 'Whole-grain sesame crackers', amount: '25 g' },
    ],
    instructions: ['Whisk yogurt with water, roasted cumin, and mint; serve with crackers.'],
    baseNutrition: {
      caloriesKcal: 175, proteinG: 7, carbohydratesG: 22, totalFatG: 6, fiberG: 3,
      vitaminA: 24, vitaminC: 1, vitaminD: null, vitaminE: null, vitaminB12: 0.5, folate: 18,
      calciumMg: 165, ironMg: 1.1, magnesiumMg: 36, potassiumMg: 240, sodiumMg: 260, zincMg: 0.9,
    },
  },

  // DINNER
  {
    id: 'dn-tofu-vegetable-stirfry',
    slot: 'DINNER',
    mealType: 'DINNER',
    defaultTime: '19:30',
    name: 'Tofu & mixed vegetable stir-fry with millet',
    description: 'Pan-seared tofu and crisp vegetables served over warm cooked millet.',
    servingUnit: 'bowl',
    baseServingQuantity: 1,
    prepTimeMinutes: 20,
    dietTag: 'VEGAN',
    allergenTags: ['soy'],
    ingredients: [
      { name: 'Firm tofu', amount: '140 g' },
      { name: 'Broccoli, bell pepper & snap peas', amount: '160 g' },
      { name: 'Cooked foxtail millet', amount: '120 g' },
      { name: 'Sesame or olive oil & ginger', amount: '1.5 tsp' },
    ],
    instructions: [
      'Sear cubed tofu until lightly golden.',
      'Stir-fry ginger, garlic, and vegetables for 4–5 minutes, toss with tofu, and serve with millet.',
    ],
    baseNutrition: {
      caloriesKcal: 430, proteinG: 24, carbohydratesG: 46, totalFatG: 16, fiberG: 8,
      vitaminA: 140, vitaminC: 68, vitaminD: null, vitaminE: 1.8, vitaminB12: null, folate: 84,
      calciumMg: 310, ironMg: 4.1, magnesiumMg: 112, potassiumMg: 640, sodiumMg: 320, zincMg: 2.3,
    },
  },
  {
    id: 'dn-chana-masala-roti',
    slot: 'DINNER',
    mealType: 'DINNER',
    defaultTime: '19:30',
    name: 'Chickpea curry with whole-wheat roti & cucumber raita',
    description: 'Hearty tomato-spiced chickpeas with whole-wheat roti.',
    servingUnit: 'plate',
    baseServingQuantity: 1,
    prepTimeMinutes: 25,
    dietTag: 'VEGAN',
    allergenTags: ['gluten'],
    ingredients: [
      { name: 'Spiced chickpea curry', amount: '180 g' },
      { name: 'Whole-wheat rotis', amount: '2 medium' },
      { name: 'Sliced cucumber & onion', amount: '70 g' },
    ],
    instructions: [
      'Simmer cooked chickpeas in onion-tomato masala for 12 minutes.',
      'Serve warm with whole-wheat rotis and fresh cucumber slices.',
    ],
    baseNutrition: {
      caloriesKcal: 450, proteinG: 17, carbohydratesG: 74, totalFatG: 9, fiberG: 12,
      vitaminA: 75, vitaminC: 18, vitaminD: null, vitaminE: null, vitaminB12: null, folate: 155,
      calciumMg: 85, ironMg: 4.4, magnesiumMg: 98, potassiumMg: 580, sodiumMg: 420, zincMg: 2.1,
    },
  },
  {
    id: 'dn-palak-paneer-millet',
    slot: 'DINNER',
    mealType: 'DINNER',
    defaultTime: '19:30',
    name: 'Spinach paneer (palak paneer) with jowar bhakri',
    description: 'Creamy spinach gravy with paneer cubes paired with sorghum flatbread.',
    servingUnit: 'plate',
    baseServingQuantity: 1,
    prepTimeMinutes: 25,
    dietTag: 'VEGETARIAN',
    allergenTags: ['dairy'],
    ingredients: [
      { name: 'Palak paneer', amount: '200 g' },
      { name: 'Jowar (sorghum) flatbread', amount: '2 small' },
    ],
    instructions: [
      'Blanch and puree spinach, simmer with garlic and spices, and fold in paneer cubes.',
      'Serve warm with sorghum flatbread.',
    ],
    baseNutrition: {
      caloriesKcal: 460, proteinG: 22, carbohydratesG: 46, totalFatG: 20, fiberG: 9,
      vitaminA: 520, vitaminC: 28, vitaminD: null, vitaminE: 2.1, vitaminB12: 0.6, folate: 165,
      calciumMg: 390, ironMg: 4.8, magnesiumMg: 128, potassiumMg: 720, sodiumMg: 440, zincMg: 2.4,
    },
  },
  {
    id: 'dn-baked-salmon-sweet-potato',
    slot: 'DINNER',
    mealType: 'DINNER',
    defaultTime: '19:30',
    name: 'Baked salmon with sweet potato & green beans',
    description: 'Omega-3 rich baked salmon fillet with roasted sweet potato and steamed green beans.',
    servingUnit: 'plate',
    baseServingQuantity: 1,
    prepTimeMinutes: 25,
    dietTag: 'NON_VEGETARIAN',
    allergenTags: ['fish'],
    ingredients: [
      { name: 'Salmon fillet', amount: '130 g' },
      { name: 'Roasted sweet potato', amount: '140 g' },
      { name: 'Steamed green beans', amount: '100 g' },
    ],
    instructions: [
      'Bake seasoned salmon fillet and cubed sweet potato at 200°C for 18–20 minutes.',
      'Serve with lightly steamed green beans and lemon.',
    ],
    baseNutrition: {
      caloriesKcal: 455, proteinG: 32, carbohydratesG: 34, totalFatG: 20, fiberG: 6,
      vitaminA: 680, vitaminC: 18, vitaminD: 12.5, vitaminE: 2.4, vitaminB12: 3.8, folate: 55,
      calciumMg: 64, ironMg: 1.9, magnesiumMg: 82, potassiumMg: 890, sodiumMg: 240, zincMg: 1.2,
    },
  },
]

function normalizeTokens(items: unknown): string[] {
  if (!Array.isArray(items)) return []
  return items
    .map((item) => String(item).trim().toLowerCase())
    .filter(Boolean)
}

function isTemplateAllowed(
  template: MealTemplate,
  foodStyle: string,
  allergies: string[],
  dietaryPreferences: string[],
  foodsToAvoid: string[],
): boolean {
  const style = foodStyle.toUpperCase()
  if (style === 'VEGAN' && template.dietTag !== 'VEGAN') return false
  if (style === 'VEGETARIAN' && template.dietTag === 'NON_VEGETARIAN') return false

  const restricted = [...allergies, ...foodsToAvoid]
  const prefTokens = dietaryPreferences.map((p) => p.toLowerCase())
  if (prefTokens.some((p) => p.includes('vegan')) && template.dietTag !== 'VEGAN') return false
  if (prefTokens.some((p) => p.includes('vegetarian')) && template.dietTag === 'NON_VEGETARIAN') return false
  if (prefTokens.some((p) => p.includes('dairy-free') || p.includes('dairy free') || p.includes('lactose')) && template.allergenTags.includes('dairy')) return false
  if (prefTokens.some((p) => p.includes('gluten-free') || p.includes('gluten free')) && template.allergenTags.includes('gluten')) return false
  if (prefTokens.some((p) => p.includes('nut-free') || p.includes('nut free')) && (template.allergenTags.includes('nuts') || template.allergenTags.includes('peanuts'))) return false

  const searchable = [
    template.name.toLowerCase(),
    ...template.allergenTags.map((t) => t.toLowerCase()),
    ...template.ingredients.map((i) => i.name.toLowerCase()),
  ].join(' ')

  for (const token of restricted) {
    if (searchable.includes(token)) return false
    if (token === 'milk' && template.allergenTags.includes('dairy')) return false
    if ((token === 'tree nuts' || token === 'tree nut' || token === 'nuts') && template.allergenTags.includes('nuts')) return false
    if ((token === 'peanut' || token === 'peanuts') && template.allergenTags.includes('peanuts')) return false
    if ((token === 'wheat' || token === 'gluten') && template.allergenTags.includes('gluten')) return false
    if ((token === 'egg' || token === 'eggs') && template.allergenTags.includes('eggs')) return false
    if ((token === 'soy' || token === 'soya') && template.allergenTags.includes('soy')) return false
    if ((token === 'fish' || token === 'seafood') && template.allergenTags.includes('fish')) return false
  }
  return true
}

function scaleNutrition(base: MealTemplateNutrition, multiplier: number): MealTemplateNutrition {
  const round1 = (val: number | null) => val === null ? null : Math.round(val * multiplier * 10) / 10
  return {
    caloriesKcal: Math.round(base.caloriesKcal * multiplier),
    proteinG: Math.round(base.proteinG * multiplier * 10) / 10,
    carbohydratesG: Math.round(base.carbohydratesG * multiplier * 10) / 10,
    totalFatG: Math.round(base.totalFatG * multiplier * 10) / 10,
    fiberG: Math.round(base.fiberG * multiplier * 10) / 10,
    vitaminA: round1(base.vitaminA),
    vitaminC: round1(base.vitaminC),
    vitaminD: round1(base.vitaminD),
    vitaminE: round1(base.vitaminE),
    vitaminB12: round1(base.vitaminB12),
    folate: round1(base.folate),
    calciumMg: round1(base.calciumMg),
    ironMg: round1(base.ironMg),
    magnesiumMg: round1(base.magnesiumMg),
    potassiumMg: round1(base.potassiumMg),
    sodiumMg: round1(base.sodiumMg),
    zincMg: round1(base.zincMg),
  }
}

function buildSuggestedItem(template: MealTemplate, targetSlotCalories: number): SuggestedMealItem {
  const meta = SLOT_META[template.slot]
  const rawMultiplier = targetSlotCalories > 0 && template.baseNutrition.caloriesKcal > 0
    ? targetSlotCalories / template.baseNutrition.caloriesKcal
    : 1
  const clampedMultiplier = Math.max(0.5, Math.min(2.0, Math.round(rawMultiplier * 4) / 4))
  return {
    id: template.id,
    slot: template.slot,
    slotLabel: meta.label,
    mealType: template.mealType,
    defaultTime: meta.defaultTime,
    name: template.name,
    description: template.description,
    servingQuantity: Number((template.baseServingQuantity * clampedMultiplier).toFixed(2)),
    servingUnit: template.servingUnit,
    prepTimeMinutes: template.prepTimeMinutes,
    dietTag: template.dietTag,
    ingredients: template.ingredients,
    instructions: template.instructions,
    nutrition: scaleNutrition(template.baseNutrition, clampedMultiplier),
    nutritionSource: 'ESTIMATED_PORTION_GUIDE',
    targetSharePercent: Math.round(meta.share * 100),
  }
}

function sumSuggestedMeals(meals: SuggestedMealItem[]) {
  return meals.reduce(
    (acc, meal) => ({
      caloriesKcal: acc.caloriesKcal + meal.nutrition.caloriesKcal,
      proteinG: Math.round((acc.proteinG + meal.nutrition.proteinG) * 10) / 10,
      carbohydratesG: Math.round((acc.carbohydratesG + meal.nutrition.carbohydratesG) * 10) / 10,
      totalFatG: Math.round((acc.totalFatG + meal.nutrition.totalFatG) * 10) / 10,
      fiberG: Math.round((acc.fiberG + meal.nutrition.fiberG) * 10) / 10,
    }),
    { caloriesKcal: 0, proteinG: 0, carbohydratesG: 0, totalFatG: 0, fiberG: 0 },
  )
}

export function getDateKeyInTimezone(date = new Date(), timeZone = 'UTC'): string {
  const parts = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

export function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10)
}

export function resolveWeeklyStartDateForTimezone(
  now: Date,
  timeZone: string,
  requestedStartDate?: string,
): { startDate: string; todayDate: string } {
  const todayDate = getDateKeyInTimezone(now, timeZone)
  const startDate = requestedStartDate && requestedStartDate >= todayDate ? requestedStartDate : todayDate
  return { startDate, todayDate }
}

export function buildSevenDayDateKeys(startDateKey: string): string[] {
  return Array.from({ length: 7 }, (_, dayIndex) => shiftDateKey(startDateKey, dayIndex))
}

export async function getPersonalizedMealPlan(
  userId: string,
  postgresEnabled: boolean,
): Promise<PersonalizedMealPlanResponse> {
  const [assessmentData, configuredGoals] = await Promise.all([
    getHealthAssessment(userId),
    getNutritionGoalValues(userId, postgresEnabled),
  ])

  const { profile, assessment, foodPreferences, completion, estimate } = assessmentData
  const dailyCalorieTargetKcal = configuredGoals.goals.calories ?? estimate.dailyCalorieTargetKcal
  const allergies = normalizeTokens(foodPreferences.allergies)
  const dietaryPreferences = normalizeTokens(foodPreferences.dietaryPreferences)
  const foodsToAvoid = normalizeTokens(foodPreferences.foodsToAvoid)
  const foodStyle = String(foodPreferences.foodStyle ?? 'NOT_SET')

  const medicalGuidanceNote = (assessment.relevantConditionStatus && assessment.relevantConditionStatus !== 'NO')
    || (assessment.pregnancyStatus && assessment.pregnancyStatus !== 'NO')
    ? 'Because you reported or chose not to disclose a relevant health condition or pregnancy/breastfeeding, consult a qualified healthcare professional or registered dietitian for individualized nutrition guidance. These suggestions are general meal ideas and not medical treatment.'
    : null

  const profileSummary: PersonalizedMealPlanResponse['profileSummary'] = {
    age: profile.age,
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
    targetWeightKg: assessment.targetWeightKg ?? null,
    bmi: estimate.bmi,
    activityLevel: profile.activityLevel,
    goalType: assessment.goalType ?? null,
    maintenanceCaloriesKcal: estimate.maintenanceCaloriesKcal,
    dailyCalorieTargetKcal,
    macroTargets: estimate.macroTargets ?? null,
    foodStyle,
    allergies: foodPreferences.allergies ?? [],
    dietaryPreferences: foodPreferences.dietaryPreferences ?? [],
    foodsToAvoid: foodPreferences.foodsToAvoid ?? [],
  }

  if (!completion.complete || dailyCalorieTargetKcal == null) {
    return {
      assessmentComplete: false,
      missingFields: completion.missingFields,
      medicalGuidanceNote,
      profileSummary,
      slots: [],
      dailyTotals: { caloriesKcal: 0, proteinG: 0, carbohydratesG: 0, totalFatG: 0, fiberG: 0 },
      disclaimer: 'Complete your wellness assessment to generate personalized meal suggestions.',
    }
  }

  const slotOrder: MealPlanSlot[] = ['BREAKFAST', 'MORNING_SNACK', 'LUNCH', 'EVENING_SNACK', 'DINNER']
  const slots: SuggestedMealSlotGroup[] = slotOrder.map((slot) => {
    const meta = SLOT_META[slot]
    const targetSlotCalories = Math.round(dailyCalorieTargetKcal * meta.share)
    const eligible = MEAL_TEMPLATES
      .filter((template) => template.slot === slot && isTemplateAllowed(template, foodStyle, allergies, dietaryPreferences, foodsToAvoid))
      .map((template) => buildSuggestedItem(template, targetSlotCalories))
      .sort((a, b) => Math.abs(a.nutrition.caloriesKcal - targetSlotCalories) - Math.abs(b.nutrition.caloriesKcal - targetSlotCalories))

    return {
      slot,
      slotLabel: meta.label,
      mealType: meta.mealType,
      targetCaloriesKcal: targetSlotCalories,
      primary: eligible[0] ?? null,
      alternatives: eligible.slice(1),
    }
  })

  const dailyTotals = sumSuggestedMeals(slots.flatMap((s) => (s.primary ? [s.primary] : [])))

  return {
    assessmentComplete: true,
    missingFields: [],
    medicalGuidanceNote,
    profileSummary,
    slots,
    dailyTotals,
    disclaimer: 'Meal suggestions use estimated portion nutrition and respect your saved dietary preferences and allergies. They are informational meal ideas, not medical treatment.',
  }
}

export async function generateWeeklyPersonalizedPlan(
  userId: string,
  postgresEnabled: boolean,
  options: { startDate?: string; offset?: number; now?: Date } = {},
): Promise<{
  plan: PersonalizedMealPlanResponse
  days: WeeklyPlanDay[]
  startDate: string
  todayDate: string
}> {
  const [plan, settings] = await Promise.all([
    getPersonalizedMealPlan(userId, postgresEnabled),
    UserSettings.findOne({ userId }).lean(),
  ])
  const timezone = settings?.applicationPreferences?.timezone || 'UTC'
  const { startDate: effectiveStartDate, todayDate } = resolveWeeklyStartDateForTimezone(
    options.now ?? new Date(),
    timezone,
    options.startDate,
  )
  if (!plan.assessmentComplete) {
    return { plan, days: [], startDate: effectiveStartDate, todayDate }
  }
  const offset = options.offset ?? 0
  const dateKeys = buildSevenDayDateKeys(effectiveStartDate)
  const days: WeeklyPlanDay[] = dateKeys.map((date, dayIndex) => {
    const meals: SuggestedMealItem[] = []
    for (const slotGroup of plan.slots) {
      const pool = [
        ...(slotGroup.primary ? [slotGroup.primary] : []),
        ...slotGroup.alternatives,
      ]
      if (pool.length === 0) continue
      const chosen = pool[(dayIndex + offset) % pool.length]!
      meals.push(chosen)
    }
    return {
      dayIndex,
      date,
      meals,
      totals: sumSuggestedMeals(meals),
    }
  })
  return { plan, days, startDate: effectiveStartDate, todayDate }
}
