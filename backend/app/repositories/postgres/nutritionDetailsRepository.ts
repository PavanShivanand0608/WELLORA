import { requirePostgresPool } from './usersRepository.js'
import { nullableNutrientColumns } from './nutrientFields.js'

export interface PostgresNutritionDetailsFilters {
  startDate: string
  endDate: string
  timezone: string
}

const detailFields = [
  ['calories', 'calories'], ['proteinG', 'protein_g'], ['carbsG', 'carbs_g'],
  ['fatG', 'fat_g'], ['saturatedFatG', 'saturated_fat_g'], ['monounsaturatedFatG', 'monounsaturated_fat_g'],
  ['polyunsaturatedFatG', 'polyunsaturated_fat_g'], ['transFatG', 'trans_fat_g'],
  ['fiberG', 'fiber_g'], ['sugarG', 'sugar_g'], ['addedSugarsG', 'added_sugars_g'], ['sodiumMg', 'sodium_mg'],
  ...nullableNutrientColumns,
] as const

type FieldKey = typeof detailFields[number][0]
type MetricValue = { total: number | null; recordedMeals: number }

interface DbDailyRow extends Record<string, unknown> {
  date: string
  meal_count: string
  unknown_source_count: string
  user_entered_source_count: string
  verified_source_count: string
  estimated_source_count: string
  sync_pending_count: string
  sync_ready_count: string
  sync_failed_count: string
}

function metricFrom(row: Record<string, unknown>, column: string): MetricValue {
  const value = row[`${column}_total`]
  const count = Number(row[`${column}_count`] ?? 0)
  return { total: count > 0 && value !== null && value !== undefined ? Number(value) : null, recordedMeals: count }
}

async function readLogType(userId: string, filters: PostgresNutritionDetailsFilters, logType: 'REGULAR' | 'UNPLANNED') {
  const aggregateColumns = detailFields.map(([, column]) =>
    `SUM(s.${column} * m.quantity) FILTER (WHERE s.${column} IS NOT NULL) AS ${column}_total, COUNT(s.${column}) AS ${column}_count`,
  )
  const result = await requirePostgresPool().query<DbDailyRow>(
    `SELECT to_char((m.logged_at AT TIME ZONE $4)::date, 'YYYY-MM-DD') AS date,
       COUNT(*)::text AS meal_count,
       COUNT(*) FILTER (WHERE s.nutrition_data_status = 'UNKNOWN')::text AS unknown_source_count,
       COUNT(*) FILTER (WHERE s.nutrition_data_status = 'USER_ENTERED')::text AS user_entered_source_count,
       COUNT(*) FILTER (WHERE s.nutrition_data_status = 'VERIFIED_SOURCE')::text AS verified_source_count,
       COUNT(*) FILTER (WHERE s.nutrition_data_status = 'LLM_ESTIMATED')::text AS estimated_source_count,
       COUNT(*) FILTER (WHERE m.hybrid_sync_state = 'PENDING')::text AS sync_pending_count,
       COUNT(*) FILTER (WHERE m.hybrid_sync_state = 'READY')::text AS sync_ready_count,
       COUNT(*) FILTER (WHERE m.hybrid_sync_state = 'FAILED')::text AS sync_failed_count,
       ${aggregateColumns.join(',\n       ')}
     FROM public.meal_logs AS m
     JOIN public.meal_nutrition_snapshots AS s ON s.meal_id = m.meal_id
     WHERE m.user_id = $1 AND m.log_type = $5
       AND ($5 = 'REGULAR' OR m.hybrid_sync_state <> 'LEGACY_UNLINKED')
       AND m.logged_at >= $2::timestamptz AND m.logged_at <= $3::timestamptz
     GROUP BY (m.logged_at AT TIME ZONE $4)::date
     ORDER BY (m.logged_at AT TIME ZONE $4)::date`,
    [userId, filters.startDate, filters.endDate, filters.timezone, logType],
  )

  const daily = result.rows.map((row) => ({
    date: row.date,
    mealCount: Number(row.meal_count),
    sourceCounts: {
      unknown: Number(row.unknown_source_count),
      userEntered: Number(row.user_entered_source_count),
      verified: Number(row.verified_source_count),
      estimated: Number(row.estimated_source_count),
    },
    syncCounts: {
      pending: Number(row.sync_pending_count),
      ready: Number(row.sync_ready_count),
      failed: Number(row.sync_failed_count),
    },
    nutrients: Object.fromEntries(detailFields.map(([field, column]) => [field, metricFrom(row, column)])) as Record<FieldKey, MetricValue>,
  }))
  const rangeTotals = Object.fromEntries(detailFields.map(([field]) => {
    const values = daily.map((day) => day.nutrients[field])
    const recordedMeals = values.reduce((sum, value) => sum + value.recordedMeals, 0)
    const total = recordedMeals > 0 ? values.reduce((sum, value) => sum + (value.total ?? 0), 0) : null
    return [field, { total, recordedMeals }]
  })) as Record<FieldKey, MetricValue>
  return {
    mealCount: daily.reduce((sum, day) => sum + day.mealCount, 0),
    sourceCounts: daily.reduce((total, day) => ({
      unknown: total.unknown + day.sourceCounts.unknown,
      userEntered: total.userEntered + day.sourceCounts.userEntered,
      verified: total.verified + day.sourceCounts.verified,
      estimated: total.estimated + day.sourceCounts.estimated,
    }), { unknown: 0, userEntered: 0, verified: 0, estimated: 0 }),
    syncCounts: daily.reduce((total, day) => ({
      pending: total.pending + day.syncCounts.pending,
      ready: total.ready + day.syncCounts.ready,
      failed: total.failed + day.syncCounts.failed,
    }), { pending: 0, ready: 0, failed: 0 }),
    nutrients: rangeTotals,
    daily,
  }
}

export async function getPostgresNutritionDetails(userId: string, filters: PostgresNutritionDetailsFilters) {
  const [regular, hybridUnplanned] = await Promise.all([
    readLogType(userId, filters, 'REGULAR'),
    readLogType(userId, filters, 'UNPLANNED'),
  ])
  return {
    source: 'POSTGRESQL_REGULAR_MEALS' as const,
    period: { startDate: filters.startDate, endDate: filters.endDate, timezone: filters.timezone },
    ...regular,
    hybridUnplanned: {
      source: 'POSTGRESQL_HYBRID_UNPLANNED' as const,
      ...hybridUnplanned,
    },
  }
}
