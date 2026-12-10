import mongoose from 'mongoose'
import { Meal, Nutrition, User } from '../models/index.js'
import { getRelationalUserIdByMongoIdentity, requirePostgresPool } from '../repositories/postgres/usersRepository.js'
import { AppError } from '../utils/AppError.js'
import { getOrCreateDailyGoalSnapshot, type NutrientKey, type PersonalizedNutrientGoal } from './personalizedNutrientGoalsService.js'

export type NutrientStatus =
  | 'LOW'
  | 'ON_TRACK'
  | 'NEAR_UPPER_LIMIT'
  | 'ABOVE_UPPER_LIMIT'
  | 'NO_DATA'
  | 'TARGET_UNAVAILABLE'

export interface TrackedNutrientSummary {
  key: NutrientKey
  name: string
  unit: string
  category: 'MACRO' | 'MICRO'
  dailyTarget: number | null
  upperLimit: number | null
  referenceType: PersonalizedNutrientGoal['referenceType']
  source: string
  availability: PersonalizedNutrientGoal['availability']
  note: string | null
  consumed: number | null
  remaining: number | null
  exceededBy: number | null
  percentage: number | null
  recordedMeals: number
  status: NutrientStatus
}

export interface PersonalizedNutritionReport {
  dateKey: string
  timezone: string
  rangeDays: 1 | 7 | 30
  isHistoricalSnapshot: boolean
  referenceStandard: string
  referenceVersion: string
  calculationMethod: string
  medicalDisclaimer: string | null
  mealCount: number
  itemCount: number
  sourceCounts: { verified: number; estimated: number; unknown: number }
  nutrients: TrackedNutrientSummary[]
  overallSummary: {
    targetsAvailableCount: number
    recordedCount: number
    onTrackCount: number
    belowTargetCount: number
    nearOrAboveUpperLimitCount: number
  }
  macroSummary: TrackedNutrientSummary[]
  microSummary: TrackedNutrientSummary[]
  nutrientsNeedingAttention: TrackedNutrientSummary[]
  dailySeries: Array<{
    date: string
    mealCount: number
    calories: number | null
    proteinG: number | null
    carbsG: number | null
    fatG: number | null
    fiberG: number | null
  }>
}

const MACRO_KEYS = new Set<NutrientKey>([
  'calories', 'proteinG', 'carbsG', 'fatG', 'saturatedFatG', 'addedSugarsG', 'fiberG',
])

const NUTRIENT_SQL_COLUMNS: Array<[NutrientKey, string]> = [
  ['calories', 'calories'],
  ['proteinG', 'protein_g'],
  ['carbsG', 'carbs_g'],
  ['fatG', 'fat_g'],
  ['saturatedFatG', 'saturated_fat_g'],
  ['addedSugarsG', 'added_sugars_g'],
  ['fiberG', 'fiber_g'],
  ['sodiumMg', 'sodium_mg'],
  ['potassium_mg', 'potassium_mg'],
  ['calcium_mg', 'calcium_mg'],
  ['iron_mg', 'iron_mg'],
  ['magnesium_mg', 'magnesium_mg'],
  ['zinc_mg', 'zinc_mg'],
  ['vitaminA_ug', 'vitamin_a_ug'],
  ['vitaminC_mg', 'vitamin_c_mg'],
  ['vitaminD_ug', 'vitamin_d_ug'],
  ['vitaminE_mg', 'vitamin_e_mg'],
  ['vitaminB12_ug', 'vitamin_b12_ug'],
  ['vitaminB9_ug', 'vitamin_b9_ug'],
  ['cholesterol_mg', 'cholesterol_mg'],
]

function roundValue(value: number): number {
  return Math.round(value * 10) / 10
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays))
  return dt.toISOString().slice(0, 10)
}

function utcBoundsForDateRange(startDateKey: string, endDateKey: string, timezone: string): { startIso: string; endIso: string } {
  const toOffsetMs = (utcProbe: Date): number => {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: false,
      }).formatToParts(utcProbe)
      const val = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
      const asUtc = Date.UTC(val('year'), val('month') - 1, val('day'), val('hour') % 24, val('minute'), val('second'))
      return asUtc - utcProbe.getTime()
    } catch {
      return 0
    }
  }
  const startMidnight = new Date(`${startDateKey}T00:00:00.000Z`)
  const endMidnight = new Date(`${endDateKey}T23:59:59.999Z`)
  const startIso = new Date(startMidnight.getTime() - toOffsetMs(startMidnight)).toISOString()
  const endIso = new Date(endMidnight.getTime() - toOffsetMs(endMidnight)).toISOString()
  return { startIso, endIso }
}

function evaluateNutrientStatus(
  goal: PersonalizedNutrientGoal,
  consumed: number | null,
  rangeDays: number,
): { remaining: number | null; exceededBy: number | null; percentage: number | null; status: NutrientStatus } {
  const scaledTarget = goal.dailyTarget !== null ? roundValue(goal.dailyTarget * rangeDays) : null
  const scaledUpper = goal.upperLimit !== null ? roundValue(goal.upperLimit * rangeDays) : null

  if (consumed === null) {
    return {
      remaining: scaledTarget,
      exceededBy: null,
      percentage: null,
      status: scaledTarget === null && scaledUpper === null ? 'TARGET_UNAVAILABLE' : 'NO_DATA',
    }
  }

  const denominator = scaledTarget ?? scaledUpper
  const percentage = denominator && denominator > 0 ? Math.round((consumed / denominator) * 100) : null

  if (scaledUpper !== null && consumed > scaledUpper) {
    return {
      remaining: scaledTarget !== null ? Math.max(0, roundValue(scaledTarget - consumed)) : 0,
      exceededBy: roundValue(consumed - scaledUpper),
      percentage,
      status: 'ABOVE_UPPER_LIMIT',
    }
  }

  if (scaledUpper !== null && consumed >= scaledUpper * 0.85) {
    return {
      remaining: scaledTarget !== null ? Math.max(0, roundValue(scaledTarget - consumed)) : Math.max(0, roundValue(scaledUpper - consumed)),
      exceededBy: 0,
      percentage,
      status: 'NEAR_UPPER_LIMIT',
    }
  }

  if (goal.referenceType === 'UPPER_LIMIT_ONLY') {
    return {
      remaining: scaledUpper !== null ? Math.max(0, roundValue(scaledUpper - consumed)) : null,
      exceededBy: 0,
      percentage,
      status: 'ON_TRACK',
    }
  }

  if (scaledTarget === null) {
    return { remaining: null, exceededBy: null, percentage: null, status: 'TARGET_UNAVAILABLE' }
  }

  const remaining = Math.max(0, roundValue(scaledTarget - consumed))
  const exceededBy = consumed > scaledTarget ? roundValue(consumed - scaledTarget) : 0
  const status: NutrientStatus = consumed < scaledTarget * 0.8 ? 'LOW' : 'ON_TRACK'
  return { remaining, exceededBy, percentage, status }
}

async function readPostgresTotals(
  mongoUserId: string,
  startIso: string,
  endIso: string,
  timezone: string,
) {
  const userDoc = await User.findById(mongoUserId).select('email').lean()
  if (!userDoc?.email) return null
  const relationalUserId = await getRelationalUserIdByMongoIdentity(mongoUserId, userDoc.email)
  if (!relationalUserId) return null

  const pool = requirePostgresPool()
  const sumExprs = NUTRIENT_SQL_COLUMNS.map(
    ([key, col]) => `SUM(s.${col} * s.quantity) FILTER (WHERE s.${col} IS NOT NULL) AS ${key}_total, COUNT(s.${col})::int AS ${key}_count`,
  )

  // Deduplicated source query:
  // 1) Active Smart Meal group items (g.deleted_at IS NULL)
  // 2) Legacy regular/unplanned meal_logs where smart_group_id IS NULL (excluding LEGACY_UNLINKED duplicates)
  const baseCte = `
    WITH saved_items AS (
      SELECT
        m.meal_id,
        g.meal_group_id::text AS group_key,
        g.logged_at,
        m.quantity,
        s.nutrition_data_status,
        ${NUTRIENT_SQL_COLUMNS.map(([, col]) => `s.${col}`).join(', ')}
      FROM public.meal_groups g
      JOIN public.meal_logs m ON m.smart_group_id = g.meal_group_id AND m.user_id = g.user_id
      LEFT JOIN public.meal_nutrition_snapshots s ON s.meal_id = m.meal_id
      WHERE g.user_id = $1 AND g.deleted_at IS NULL
        AND g.logged_at >= $2::timestamptz AND g.logged_at <= $3::timestamptz
      UNION ALL
      SELECT
        m.meal_id,
        'legacy-' || m.meal_id::text AS group_key,
        m.logged_at,
        m.quantity,
        s.nutrition_data_status,
        ${NUTRIENT_SQL_COLUMNS.map(([, col]) => `s.${col}`).join(', ')}
      FROM public.meal_logs m
      LEFT JOIN public.meal_nutrition_snapshots s ON s.meal_id = m.meal_id
      WHERE m.user_id = $1 AND m.smart_group_id IS NULL
        AND (m.log_type = 'REGULAR' OR m.hybrid_sync_state <> 'LEGACY_UNLINKED')
        AND m.logged_at >= $2::timestamptz AND m.logged_at <= $3::timestamptz
    )
  `

  const [totalsRes, dailyRes] = await Promise.all([
    pool.query<Record<string, unknown>>(
      `${baseCte}
       SELECT
         COUNT(DISTINCT group_key)::int AS meal_count,
         COUNT(meal_id)::int AS item_count,
         COUNT(*) FILTER (WHERE nutrition_data_status = 'VERIFIED_SOURCE')::int AS verified_count,
         COUNT(*) FILTER (WHERE nutrition_data_status = 'LLM_ESTIMATED')::int AS estimated_count,
         COUNT(*) FILTER (WHERE nutrition_data_status IN ('UNKNOWN', 'USER_ENTERED') OR nutrition_data_status IS NULL)::int AS unknown_count,
         ${sumExprs.join(', ')}
       FROM saved_items s`,
      [relationalUserId, startIso, endIso],
    ),
    pool.query<Record<string, unknown>>(
      `${baseCte}
       SELECT
         to_char(s.logged_at AT TIME ZONE $4, 'YYYY-MM-DD') AS date,
         COUNT(DISTINCT s.group_key)::int AS meal_count,
         SUM(s.calories * s.quantity) FILTER (WHERE s.calories IS NOT NULL) AS calories_total,
         COUNT(s.calories)::int AS calories_count,
         SUM(s.protein_g * s.quantity) FILTER (WHERE s.protein_g IS NOT NULL) AS protein_total,
         COUNT(s.protein_g)::int AS protein_count,
         SUM(s.carbs_g * s.quantity) FILTER (WHERE s.carbs_g IS NOT NULL) AS carbs_total,
         COUNT(s.carbs_g)::int AS carbs_count,
         SUM(s.fat_g * s.quantity) FILTER (WHERE s.fat_g IS NOT NULL) AS fat_total,
         COUNT(s.fat_g)::int AS fat_count,
         SUM(s.fiber_g * s.quantity) FILTER (WHERE s.fiber_g IS NOT NULL) AS fiber_total,
         COUNT(s.fiber_g)::int AS fiber_count
       FROM saved_items s
       GROUP BY 1
       ORDER BY 1`,
      [relationalUserId, startIso, endIso, timezone],
    ),
  ])

  const row = totalsRes.rows[0] ?? {}
  const totals = new Map<NutrientKey, { value: number | null; count: number }>()
  for (const [key] of NUTRIENT_SQL_COLUMNS) {
    const count = Number(row[`${key}_count`] ?? 0)
    const raw = row[`${key}_total`]
    totals.set(key, { value: count > 0 && raw !== null && raw !== undefined ? roundValue(Number(raw)) : null, count })
  }

  return {
    mealCount: Number(row.meal_count ?? 0),
    itemCount: Number(row.item_count ?? 0),
    sourceCounts: {
      verified: Number(row.verified_count ?? 0),
      estimated: Number(row.estimated_count ?? 0),
      unknown: Number(row.unknown_count ?? 0),
    },
    totals,
    dailySeries: dailyRes.rows.map((d) => ({
      date: String(d.date),
      mealCount: Number(d.meal_count ?? 0),
      calories: Number(d.calories_count ?? 0) > 0 ? roundValue(Number(d.calories_total)) : null,
      proteinG: Number(d.protein_count ?? 0) > 0 ? roundValue(Number(d.protein_total)) : null,
      carbsG: Number(d.carbs_count ?? 0) > 0 ? roundValue(Number(d.carbs_total)) : null,
      fatG: Number(d.fat_count ?? 0) > 0 ? roundValue(Number(d.fat_total)) : null,
      fiberG: Number(d.fiber_count ?? 0) > 0 ? roundValue(Number(d.fiber_total)) : null,
    })),
  }
}

async function readMongoTotals(
  mongoUserId: string,
  startIso: string,
  endIso: string,
  timezone: string,
) {
  const meals = await Meal.find({
    userId: new mongoose.Types.ObjectId(mongoUserId),
    loggedAt: { $gte: new Date(startIso), $lte: new Date(endIso) },
  }).lean()
  const mealIds = meals.map((m) => m._id)
  const nutritions = mealIds.length ? await Nutrition.find({ mealId: { $in: mealIds } }).lean() : []
  const byMealId = new Map(nutritions.map((n) => [String(n.mealId), n]))

  const sums = new Map<NutrientKey, { sum: number; count: number }>()
  const dayBuckets = new Map<string, { mealCount: number; calories: number; calC: number; proteinG: number; proC: number; carbsG: number; carbC: number; fatG: number; fatC: number }>()

  for (const meal of meals) {
    const n = byMealId.get(String(meal._id))
    const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(meal.loggedAt))
    const bucket = dayBuckets.get(dateStr) ?? { mealCount: 0, calories: 0, calC: 0, proteinG: 0, proC: 0, carbsG: 0, carbC: 0, fatG: 0, fatC: 0 }
    bucket.mealCount += 1

    const add = (k: NutrientKey, v: number | undefined | null) => {
      if (typeof v !== 'number' || !Number.isFinite(v)) return
      const cur = sums.get(k) ?? { sum: 0, count: 0 }
      cur.sum += v
      cur.count += 1
      sums.set(k, cur)
    }
    if (n) {
      add('calories', n.calories)
      add('proteinG', n.proteinG)
      add('carbsG', n.carbsG)
      add('fatG', n.fatG)
      if (typeof n.calories === 'number') { bucket.calories += n.calories; bucket.calC += 1 }
      if (typeof n.proteinG === 'number') { bucket.proteinG += n.proteinG; bucket.proC += 1 }
      if (typeof n.carbsG === 'number') { bucket.carbsG += n.carbsG; bucket.carbC += 1 }
      if (typeof n.fatG === 'number') { bucket.fatG += n.fatG; bucket.fatC += 1 }
    }
    dayBuckets.set(dateStr, bucket)
  }

  const totals = new Map<NutrientKey, { value: number | null; count: number }>()
  for (const [key] of NUTRIENT_SQL_COLUMNS) {
    const entry = sums.get(key)
    totals.set(key, { value: entry && entry.count > 0 ? roundValue(entry.sum) : null, count: entry?.count ?? 0 })
  }

  return {
    mealCount: meals.length,
    itemCount: meals.length,
    sourceCounts: { verified: 0, estimated: 0, unknown: meals.length },
    totals,
    dailySeries: Array.from(dayBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, b]) => ({
        date,
        mealCount: b.mealCount,
        calories: b.calC > 0 ? roundValue(b.calories) : null,
        proteinG: b.proC > 0 ? roundValue(b.proteinG) : null,
        carbsG: b.carbC > 0 ? roundValue(b.carbsG) : null,
        fatG: b.fatC > 0 ? roundValue(b.fatG) : null,
        fiberG: null,
      })),
  }
}

export async function getPersonalizedNutritionReport(
  userId: string,
  options: { date?: string; rangeDays?: 1 | 7 | 30; postgresEnabled: boolean },
): Promise<PersonalizedNutritionReport> {
  const rangeDays = options.rangeDays ?? 1
  const snapshot = await getOrCreateDailyGoalSnapshot(userId, options.date)
  if (!snapshot) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User settings could not be loaded.')
  }

  const endDateKey = snapshot.dateKey
  const startDateKey = rangeDays === 1 ? endDateKey : shiftDateKey(endDateKey, -(rangeDays - 1))
  const { startIso, endIso } = utcBoundsForDateRange(startDateKey, endDateKey, snapshot.timezone)

  const consumedData = options.postgresEnabled
    ? (await readPostgresTotals(userId, startIso, endIso, snapshot.timezone)) ?? (await readMongoTotals(userId, startIso, endIso, snapshot.timezone))
    : await readMongoTotals(userId, startIso, endIso, snapshot.timezone)

  const nutrients: TrackedNutrientSummary[] = snapshot.result.goals.map((goal) => {
    const metric = consumedData.totals.get(goal.key) ?? { value: null, count: 0 }
    const scaledTarget = goal.dailyTarget !== null ? roundValue(goal.dailyTarget * rangeDays) : null
    const scaledUpper = goal.upperLimit !== null ? roundValue(goal.upperLimit * rangeDays) : null
    const evalResult = evaluateNutrientStatus(goal, metric.value, rangeDays)
    return {
      key: goal.key,
      name: goal.name,
      unit: goal.unit,
      category: MACRO_KEYS.has(goal.key) ? 'MACRO' : 'MICRO',
      dailyTarget: scaledTarget,
      upperLimit: scaledUpper,
      referenceType: goal.referenceType,
      source: goal.source,
      availability: goal.availability,
      note: goal.note,
      consumed: metric.value,
      remaining: evalResult.remaining,
      exceededBy: evalResult.exceededBy,
      percentage: evalResult.percentage,
      recordedMeals: metric.count,
      status: evalResult.status,
    }
  })

  const macroSummary = nutrients.filter((n) => n.category === 'MACRO')
  const microSummary = nutrients.filter((n) => n.category === 'MICRO')
  const nutrientsNeedingAttention = nutrients
    .filter((n) => n.status === 'LOW' || n.status === 'ABOVE_UPPER_LIMIT' || n.status === 'NEAR_UPPER_LIMIT')
    .sort((a, b) => {
      const rank = (s: NutrientStatus) => (s === 'ABOVE_UPPER_LIMIT' ? 0 : s === 'LOW' ? 1 : 2)
      return rank(a.status) - rank(b.status) || (a.percentage ?? 0) - (b.percentage ?? 0)
    })

  return {
    dateKey: endDateKey,
    timezone: snapshot.timezone,
    rangeDays,
    isHistoricalSnapshot: snapshot.isHistoricalSnapshot,
    referenceStandard: snapshot.result.referenceStandard,
    referenceVersion: snapshot.result.referenceVersion,
    calculationMethod: snapshot.result.calculationMethod,
    medicalDisclaimer: snapshot.result.medicalDisclaimer,
    mealCount: consumedData.mealCount,
    itemCount: consumedData.itemCount,
    sourceCounts: consumedData.sourceCounts,
    nutrients,
    overallSummary: {
      targetsAvailableCount: nutrients.filter((n) => n.dailyTarget !== null || n.upperLimit !== null).length,
      recordedCount: nutrients.filter((n) => n.consumed !== null).length,
      onTrackCount: nutrients.filter((n) => n.status === 'ON_TRACK').length,
      belowTargetCount: nutrients.filter((n) => n.status === 'LOW').length,
      nearOrAboveUpperLimitCount: nutrients.filter((n) => n.status === 'NEAR_UPPER_LIMIT' || n.status === 'ABOVE_UPPER_LIMIT').length,
    },
    macroSummary,
    microSummary,
    nutrientsNeedingAttention,
    dailySeries: consumedData.dailySeries,
  }
}
