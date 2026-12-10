export type MealType = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'

export interface MealTimeRule {
  label: string
  minMinutes: number
  maxMinutes: number
  windowText: string
}

export const MEAL_TIME_RULES: Record<MealType, MealTimeRule> = {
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

function minutesInTimezone(isoTimestamp: string, timezone?: string): number | null {
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return null

  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(date)
      const hour = Number(parts.find((p) => p.type === 'hour')?.value)
      const minute = Number(parts.find((p) => p.type === 'minute')?.value)
      if (Number.isFinite(hour) && Number.isFinite(minute)) return hour * 60 + minute
    } catch {
      return null
    }
  }

  const localTimeMatch = /T(\d{2}):(\d{2})/.exec(isoTimestamp)
  if (localTimeMatch && !isoTimestamp.endsWith('Z')) {
    return Number(localTimeMatch[1]) * 60 + Number(localTimeMatch[2])
  }
  return date.getUTCHours() * 60 + date.getUTCMinutes()
}

export function validateMealTimeForType(
  mealType: MealType,
  loggedAtIso: string,
  timezone?: string,
): string | null {
  const rule = MEAL_TIME_RULES[mealType]
  if (mealType === 'SNACK') return null
  const minutes = minutesInTimezone(loggedAtIso, timezone)
  if (minutes === null) return 'Choose a valid meal date and time.'
  if (minutes < rule.minMinutes || minutes > rule.maxMinutes) {
    return `${rule.label} can only be logged between ${rule.windowText}. Select a valid time or change the meal type.`
  }
  return null
}
