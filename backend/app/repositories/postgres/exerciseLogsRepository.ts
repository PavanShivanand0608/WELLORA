import { AppError } from '../../utils/AppError.js'
import { requirePostgresPool } from './usersRepository.js'

export interface ExerciseLogInput {
  activityType: string
  durationMin: number
  caloriesBurned: number
  loggedAt: string
}

export interface ExerciseLogRecord extends ExerciseLogInput {
  exerciseId: string
}

export interface ExerciseLogFilters {
  startDate?: string
  endDate?: string
  activityType?: string
  page: number
  limit: number
  sort: 'asc' | 'desc'
}

interface DbExerciseLog {
  exercise_id: string
  activity_type: string
  duration_min: string
  calories_burned: string
  logged_at: Date
}

const select = `SELECT exercise_id, activity_type, duration_min, calories_burned, logged_at
  FROM public.exercise_logs`

function mapExercise(row: DbExerciseLog): ExerciseLogRecord {
  return {
    exerciseId: row.exercise_id,
    activityType: row.activity_type,
    durationMin: Number(row.duration_min),
    caloriesBurned: Number(row.calories_burned),
    loggedAt: new Date(row.logged_at).toISOString(),
  }
}

export async function listExerciseLogs(userId: string, filters: ExerciseLogFilters) {
  const values: unknown[] = [userId]
  const conditions = ['user_id = $1']
  if (filters.startDate) {
    values.push(filters.startDate)
    conditions.push(`logged_at >= $${values.length}::timestamptz`)
    values.push(filters.endDate)
    conditions.push(`logged_at <= $${values.length}::timestamptz`)
  }
  if (filters.activityType) {
    values.push(filters.activityType)
    conditions.push(`lower(activity_type) = lower($${values.length})`)
  }
  const where = conditions.join(' AND ')
  const pool = requirePostgresPool()
  const [count, rows] = await Promise.all([
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM public.exercise_logs WHERE ${where}`, values),
    pool.query<DbExerciseLog>(`${select} WHERE ${where} ORDER BY logged_at ${filters.sort === 'asc' ? 'ASC' : 'DESC'}, exercise_id ${filters.sort === 'asc' ? 'ASC' : 'DESC'} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, filters.limit, (filters.page - 1) * filters.limit]),
  ])
  const total = Number(count.rows[0]?.total ?? 0)
  return { exerciseLogs: rows.rows.map(mapExercise), pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) } }
}

export async function getExerciseLog(userId: string, exerciseId: string): Promise<ExerciseLogRecord> {
  const result = await requirePostgresPool().query<DbExerciseLog>(`${select} WHERE user_id = $1 AND exercise_id = $2`, [userId, exerciseId])
  if (!result.rows[0]) throw new AppError(404, 'EXERCISE_LOG_NOT_FOUND', 'Exercise record not found.')
  return mapExercise(result.rows[0])
}

export async function createExerciseLog(userId: string, input: ExerciseLogInput): Promise<ExerciseLogRecord> {
  const result = await requirePostgresPool().query<DbExerciseLog>(
    `INSERT INTO public.exercise_logs (user_id, activity_type, duration_min, calories_burned, logged_at)
     VALUES ($1, $2, $3, $4, $5::timestamptz)
     RETURNING exercise_id, activity_type, duration_min, calories_burned, logged_at`,
    [userId, input.activityType, input.durationMin, input.caloriesBurned, input.loggedAt],
  )
  return mapExercise(result.rows[0]!)
}

export async function updateExerciseLog(userId: string, exerciseId: string, input: Partial<ExerciseLogInput>): Promise<ExerciseLogRecord> {
  const result = await requirePostgresPool().query<DbExerciseLog>(
    `UPDATE public.exercise_logs SET
       activity_type = CASE WHEN $3::boolean THEN $4::text ELSE activity_type END,
       duration_min = CASE WHEN $5::boolean THEN $6::numeric ELSE duration_min END,
       calories_burned = CASE WHEN $7::boolean THEN $8::numeric ELSE calories_burned END,
       logged_at = CASE WHEN $9::boolean THEN $10::timestamptz ELSE logged_at END
     WHERE user_id = $1 AND exercise_id = $2
     RETURNING exercise_id, activity_type, duration_min, calories_burned, logged_at`,
    [userId, exerciseId, input.activityType !== undefined, input.activityType ?? null,
      input.durationMin !== undefined, input.durationMin ?? null, input.caloriesBurned !== undefined,
      input.caloriesBurned ?? null, input.loggedAt !== undefined, input.loggedAt ?? null],
  )
  if (!result.rows[0]) throw new AppError(404, 'EXERCISE_LOG_NOT_FOUND', 'Exercise record not found.')
  return mapExercise(result.rows[0])
}

export async function deleteExerciseLog(userId: string, exerciseId: string): Promise<void> {
  const result = await requirePostgresPool().query('DELETE FROM public.exercise_logs WHERE user_id = $1 AND exercise_id = $2', [userId, exerciseId])
  if (!result.rowCount) throw new AppError(404, 'EXERCISE_LOG_NOT_FOUND', 'Exercise record not found.')
}
