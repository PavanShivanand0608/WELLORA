import { AppError } from '../../utils/AppError.js'
import { requirePostgresPool } from './usersRepository.js'

export type AlertNutrient = 'CALORIES' | 'PROTEIN' | 'CARBS' | 'FAT' | 'FIBER'
export type NutrientAlertStatus = 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED'

export interface NutrientAlertFilters {
  nutrient?: AlertNutrient
  status?: NutrientAlertStatus
  startDate?: string
  endDate?: string
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

export interface NutrientAlertRecord {
  alertId: string
  nutrient: AlertNutrient
  windowDays: number
  averageValue: number
  targetValue: number
  severity: 'LOW' | 'HIGH'
  status: NutrientAlertStatus
  createdAt: string
  calculatedFor: string | null
}

interface DbNutrientAlert {
  alert_id: string
  nutrient: AlertNutrient
  window_days: number
  avg_value: string
  target_value: string
  severity: 'LOW' | 'HIGH'
  status: NutrientAlertStatus
  created_at: Date
  calculated_for: string | null
}

const select = `SELECT alert_id, nutrient, window_days, avg_value, target_value, severity, status, created_at, calculated_for::text
  FROM public.nutrient_alerts`
const mapAlert = (row: DbNutrientAlert): NutrientAlertRecord => ({
  alertId: row.alert_id,
  nutrient: row.nutrient,
  windowDays: row.window_days,
  averageValue: Number(row.avg_value),
  targetValue: Number(row.target_value),
  severity: row.severity,
  status: row.status,
  createdAt: new Date(row.created_at).toISOString(),
  calculatedFor: row.calculated_for,
})

export async function listNutrientAlerts(userId: string, filters: NutrientAlertFilters) {
  const values: unknown[] = [userId]
  const conditions = ['user_id = $1']
  if (filters.nutrient) {
    values.push(filters.nutrient)
    conditions.push(`nutrient = $${values.length}`)
  }
  if (filters.status) {
    values.push(filters.status)
    conditions.push(`status = $${values.length}`)
  }
  if (filters.startDate) {
    values.push(filters.startDate)
    conditions.push(`COALESCE(calculated_for::timestamp AT TIME ZONE 'UTC', created_at) >= $${values.length}::timestamptz`)
    values.push(filters.endDate)
    conditions.push(`COALESCE(calculated_for::timestamp AT TIME ZONE 'UTC', created_at) <= $${values.length}::timestamptz`)
  }
  const where = conditions.join(' AND ')
  const orderBy = `COALESCE(calculated_for::timestamp AT TIME ZONE 'UTC', created_at) ${filters.sort === 'asc' ? 'ASC' : 'DESC'}, alert_id ${filters.sort === 'asc' ? 'ASC' : 'DESC'}`
  const pool = requirePostgresPool()
  const [count, rows] = await Promise.all([
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM public.nutrient_alerts WHERE ${where}`, values),
    pool.query<DbNutrientAlert>(`${select} WHERE ${where} ORDER BY ${orderBy} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.limit, (filters.page - 1) * filters.limit]),
  ])
  const total = Number(count.rows[0]?.total ?? 0)
  return { alerts: rows.rows.map(mapAlert), pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) } }
}

export async function updateNutrientAlertStatus(userId: string, alertId: string, status: NutrientAlertStatus): Promise<NutrientAlertRecord> {
  const result = await requirePostgresPool().query<DbNutrientAlert>(
    `UPDATE public.nutrient_alerts SET status = $3 WHERE user_id = $1 AND alert_id = $2
     RETURNING alert_id, nutrient, window_days, avg_value, target_value, severity, status, created_at, calculated_for::text`,
    [userId, alertId, status],
  )
  if (!result.rows[0]) throw new AppError(404, 'NUTRIENT_ALERT_NOT_FOUND', 'Nutrient alert not found.')
  return mapAlert(result.rows[0])
}
