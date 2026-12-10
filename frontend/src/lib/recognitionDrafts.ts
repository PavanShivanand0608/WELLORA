import type { FoodClassPrediction } from '../api/recognition.ts'

export const SECONDARY_AUTO_ADD_CONFIDENCE = 20
export const LOW_CONFIDENCE_THRESHOLD = 40

export interface NormalizedCandidate {
  class_index: number
  food_name: string
  displayName: string
  normalizedKey: string
  confidence_percent: number
}

export interface RecognitionDraftMeta {
  confidencePercent: number
  lowConfidence: boolean
}

export function normalizeFoodTokenText(value: string): string {
  return value.trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').toLocaleLowerCase('en-US')
}

export function formatCandidateFoodName(raw: string): string {
  const cleaned = raw.trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
  if (!cleaned) return ''
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}

export function deduplicatePredictions(predictions: FoodClassPrediction[]): NormalizedCandidate[] {
  const byKey = new Map<string, NormalizedCandidate>()
  for (const item of predictions) {
    const displayName = formatCandidateFoodName(item.food_name)
    const normalizedKey = normalizeFoodTokenText(item.food_name)
    if (!normalizedKey) continue
    const prior = byKey.get(normalizedKey)
    if (!prior || item.confidence_percent > prior.confidence_percent) {
      byKey.set(normalizedKey, {
        ...item,
        displayName,
        normalizedKey,
      })
    }
  }
  return Array.from(byKey.values()).sort((a, b) => b.confidence_percent - a.confidence_percent)
}

export function selectRecognizedCandidates(
  predictions: FoodClassPrediction[],
  existingFoodNames: string[],
  options: { includeAll?: boolean } = {},
) {
  const allUnique = deduplicatePredictions(predictions)
  const existingKeys = new Set(existingFoodNames.map(normalizeFoodTokenText).filter(Boolean))
  const chosenPool = options.includeAll
    ? allUnique
    : allUnique.length === 0
      ? []
      : [allUnique[0]!, ...allUnique.slice(1).filter((item) => item.confidence_percent >= SECONDARY_AUTO_ADD_CONFIDENCE)]

  const selected: NormalizedCandidate[] = []
  let skippedDuplicates = 0
  for (const candidate of chosenPool) {
    if (existingKeys.has(candidate.normalizedKey)) {
      skippedDuplicates += 1
      continue
    }
    existingKeys.add(candidate.normalizedKey)
    selected.push(candidate)
  }
  return { selected, allUnique, skippedDuplicates }
}
