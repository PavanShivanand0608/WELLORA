import type { PersonalizedNutrientItem } from '../api/analytics'

export function statusLabel(status: PersonalizedNutrientItem['status']): string {
  switch (status) {
    case 'LOW': return 'Below daily target'
    case 'ON_TRACK': return 'On track'
    case 'NEAR_UPPER_LIMIT': return 'Near upper limit'
    case 'ABOVE_UPPER_LIMIT': return 'Above upper limit'
    case 'NO_DATA': return 'Not recorded'
    case 'TARGET_UNAVAILABLE': return 'Goal unavailable'
  }
}
