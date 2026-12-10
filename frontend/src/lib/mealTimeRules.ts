import type { MealCategory } from '../types/meal'

export interface MealTimeRule {
  label: string
  minMinutes: number
  maxMinutes: number
  windowText: string
}

export const MEAL_TIME_RULES: Record<MealCategory, MealTimeRule> = {
  BREAKFAST: {
    label: 'Breakfast',
    minMinutes: 6 * 60,
    maxMinutes: 11 * 60 + 59,
    windowText: '6:00 AM to 11:59 AM',
  },
  LUNCH: {
    label: 'Lunch',
    minMinutes: 12 * 60,
    maxMinutes: 16 * 60 + 59,
    windowText: '12:00 PM to 4:59 PM',
  },
  DINNER: {
    label: 'Dinner',
    minMinutes: 17 * 60,
    maxMinutes: 23 * 60 + 59,
    windowText: '5:00 PM to 11:59 PM',
  },
  SNACK: {
    label: 'Snack',
    minMinutes: 0,
    maxMinutes: 23 * 60 + 59,
    windowText: 'any time',
  },
}

export function validateMealClockTime(mealType: MealCategory, timeHHMM: string): string | null {
  const rule = MEAL_TIME_RULES[mealType]
  if (mealType === 'SNACK') return null
  const match = /^(\d{2}):(\d{2})$/.exec(timeHHMM.trim())
  if (!match) return 'Choose a valid meal time.'
  const minutes = Number(match[1]) * 60 + Number(match[2])
  if (minutes < rule.minMinutes || minutes > rule.maxMinutes) {
    return `${rule.label} can only be logged between ${rule.windowText}. Select a valid time or change the meal type.`
  }
  return null
}
