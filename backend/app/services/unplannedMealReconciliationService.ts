import {
  countDuplicateUnplannedSupplementLinks,
  listUnplannedSupplementPage,
  listUnplannedSupplementsForLinks,
} from '../repositories/mongo/unplannedMealsRepository.js'
import {
  cleanupExpiredMealWriteRequests,
  getUnplannedMealOperationalCounts,
  listHybridUnplannedMealsAfter,
  listRelationalMealLinks,
  requeueMissingUnplannedSupplement,
} from '../repositories/postgres/unplannedMealReconciliationRepository.js'
import { retryFailedMealSyncEvent } from '../repositories/postgres/mealSyncOutboxRepository.js'

const RECONCILE_BATCH_SIZE = 250

export interface UnplannedMealReconciliationReport {
  outbox: {
    pending: number
    stalePending: number
    staleProcessing: number
    failed: number
    eligibleExpiredIdempotencyKeys: number
  }
  meals: {
    ready: number
    missingSupplements: number
    repairableMissingSupplements: number
    duplicateSupplementLinks: number
    orphanSupplements: number
    inconsistentLinks: number
  }
  repairsQueued: number
}

export async function reconcileUnplannedMealState(options: { repairMissing?: boolean } = {}): Promise<UnplannedMealReconciliationReport> {
  const operational = await getUnplannedMealOperationalCounts()
  const report: UnplannedMealReconciliationReport = {
    outbox: {
      pending: operational.pending,
      stalePending: operational.stale_pending,
      staleProcessing: operational.stale_processing,
      failed: operational.failed,
      eligibleExpiredIdempotencyKeys: operational.eligible_expired_keys,
    },
    meals: {
      ready: operational.ready_meals,
      missingSupplements: 0,
      repairableMissingSupplements: 0,
      duplicateSupplementLinks: await countDuplicateUnplannedSupplementLinks(),
      orphanSupplements: 0,
      inconsistentLinks: 0,
    },
    repairsQueued: 0,
  }

  let afterMealId = '0'
  while (true) {
    const meals = await listHybridUnplannedMealsAfter(afterMealId, RECONCILE_BATCH_SIZE)
    if (!meals.length) break
    afterMealId = meals[meals.length - 1]!.mealId
    const supplements = await listUnplannedSupplementsForLinks(meals.map((meal) => meal.mealId))
    const byLinkedId = new Map(supplements.map((supplement) => [String(supplement.linked_meal_log_id), supplement]))

    for (const meal of meals) {
      const supplement = byLinkedId.get(meal.mealId)
      if (!supplement) {
        report.meals.missingSupplements += 1
        if (meal.syncState === 'READY' || meal.syncState === 'FAILED') {
          report.meals.repairableMissingSupplements += 1
          if (options.repairMissing && await requeueMissingUnplannedSupplement(meal)) report.repairsQueued += 1
        }
      } else if (
        String(supplement.user_id) !== meal.userId
        || supplement.public_meal_id !== meal.publicId
        || supplement.sync_state === 'DELETED'
      ) {
        report.meals.inconsistentLinks += 1
      }
    }
  }

  let afterLinkedId = '0'
  while (true) {
    const supplements = await listUnplannedSupplementPage(afterLinkedId, RECONCILE_BATCH_SIZE)
    if (!supplements.length) break
    afterLinkedId = String(supplements[supplements.length - 1]!.linked_meal_log_id)
    const links = await listRelationalMealLinks(supplements.map((supplement) => String(supplement.linked_meal_log_id)))
    const byMealId = new Map(links.map((link) => [link.mealId, link]))
    for (const supplement of supplements) {
      const relational = byMealId.get(String(supplement.linked_meal_log_id))
      if (!relational) {
        report.meals.orphanSupplements += 1
      } else if (
        relational.logType !== 'UNPLANNED'
        || relational.syncState === 'LEGACY_UNLINKED'
        || relational.userId !== String(supplement.user_id)
        || relational.publicId !== supplement.public_meal_id
      ) {
        report.meals.inconsistentLinks += 1
      }
    }
  }

  return report
}

export async function retryFailedUnplannedMealOutboxEvent(eventId: string): Promise<boolean> {
  return retryFailedMealSyncEvent(eventId)
}

export async function cleanupExpiredUnplannedMealIdempotencyKeys(): Promise<number> {
  return cleanupExpiredMealWriteRequests()
}
