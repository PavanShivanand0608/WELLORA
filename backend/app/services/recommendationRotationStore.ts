import { randomUUID } from 'node:crypto'

export interface UserRotationState {
  refreshSequence: number
  lastRefreshRequestId: string | null
  lastSetFoodIds: string[]
  lastSetRecIds: string[]
  recentFoodIds: string[]
  recentFoodNames: string[]
  lastGeneratedAt: string | null
}

const MAX_RECENT_ITEMS = 16
const rotationByUser = new Map<string, UserRotationState>()

function getOrCreateState(userId: string): UserRotationState {
  let state = rotationByUser.get(userId)
  if (!state) {
    state = {
      refreshSequence: 0,
      lastRefreshRequestId: null,
      lastSetFoodIds: [],
      lastSetRecIds: [],
      recentFoodIds: [],
      recentFoodNames: [],
      lastGeneratedAt: null,
    }
    rotationByUser.set(userId, state)
  }
  return state
}

export interface RotationContext {
  refreshSequence: number
  refreshRequestId: string | null
  previousFoodIds: string[]
  previousRecommendationIds: string[]
  recentFoodIds: string[]
  previousFoodNames: string[]
}

export function beginRecommendationRequest(
  userId: string,
  options: {
    refresh?: boolean
    refreshRequestId?: string
    previousIds?: string[]
  } = {},
): RotationContext {
  const state = getOrCreateState(userId)
  const clientPreviousIds = (options.previousIds ?? []).filter((id) => typeof id === 'string' && id.trim().length > 0)

  if (options.refresh) {
    state.refreshSequence += 1
    state.lastRefreshRequestId = options.refreshRequestId?.trim() || `refresh_${randomUUID()}`
    return {
      refreshSequence: state.refreshSequence,
      refreshRequestId: state.lastRefreshRequestId,
      previousFoodIds: [...state.lastSetFoodIds],
      previousRecommendationIds: [...new Set([...state.lastSetRecIds, ...clientPreviousIds])],
      recentFoodIds: [...state.recentFoodIds],
      previousFoodNames: [...state.recentFoodNames],
    }
  }

  if (state.refreshSequence === 0) {
    state.refreshSequence = 1
  }

  return {
    refreshSequence: state.refreshSequence,
    refreshRequestId: state.lastRefreshRequestId,
    previousFoodIds: [],
    previousRecommendationIds: clientPreviousIds,
    recentFoodIds: [],
    previousFoodNames: [],
  }
}

export function recordShownRecommendations(
  userId: string,
  shown: {
    foodIds: string[]
    recIds: string[]
    foodNames: string[]
    generatedAt: string
  },
): void {
  const state = getOrCreateState(userId)
  state.lastSetFoodIds = [...new Set(shown.foodIds)]
  state.lastSetRecIds = [...new Set(shown.recIds)]
  state.lastGeneratedAt = shown.generatedAt

  const nextRecentFoods = [...shown.foodIds, ...state.recentFoodIds.filter((id) => !shown.foodIds.includes(id))]
  state.recentFoodIds = nextRecentFoods.slice(0, MAX_RECENT_ITEMS)

  const nextRecentNames = [...shown.foodNames, ...state.recentFoodNames.filter((name) => !shown.foodNames.includes(name))]
  state.recentFoodNames = nextRecentNames.slice(0, MAX_RECENT_ITEMS)
}

export function clearRecommendationRotationStoreForTests(): void {
  rotationByUser.clear()
}
