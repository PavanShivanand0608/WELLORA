import type { PoolClient } from 'pg'
import { requirePostgresPool } from './usersRepository.js'

export interface HealthGoalRecord {
  goalId: string
  goalType: 'LOSE' | 'MAINTAIN' | 'GAIN'
  dailyCalories: number | null
  proteinG: number | null
  carbsG: number | null
  fatG: number | null
  fiberG: number | null
  startDate: string
  endDate: string | null
}

export interface HealthGoalPatch {
  goalType?: 'LOSE' | 'MAINTAIN' | 'GAIN'
  dailyCalories?: number | null
  proteinG?: number | null
  carbsG?: number | null
  fatG?: number | null
  fiberG?: number | null
  startDate?: string
  endDate?: string | null
}

interface DbHealthGoal {
  goal_id: string
  goal_type: HealthGoalRecord['goalType']
  daily_calories: string | null
  protein_g: string | null
  carbs_g: string | null
  fat_g: string | null
  fiber_g: string | null
  start_date: string
  end_date: string | null
}

function toHealthGoal(row: DbHealthGoal): HealthGoalRecord {
  return {
    goalId: row.goal_id,
    goalType: row.goal_type,
    dailyCalories: row.daily_calories === null ? null : Number(row.daily_calories),
    proteinG: row.protein_g === null ? null : Number(row.protein_g),
    carbsG: row.carbs_g === null ? null : Number(row.carbs_g),
    fatG: row.fat_g === null ? null : Number(row.fat_g),
    fiberG: row.fiber_g === null ? null : Number(row.fiber_g),
    startDate: String(row.start_date).slice(0, 10),
    endDate: row.end_date === null ? null : String(row.end_date).slice(0, 10),
  }
}

async function lockUser(client: PoolClient, relationalUserId: string): Promise<void> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wellora:health-goals:${relationalUserId}`])
}

export async function listHealthGoals(relationalUserId: string): Promise<HealthGoalRecord[]> {
  const result = await requirePostgresPool().query<DbHealthGoal>(
    `SELECT goal_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date, end_date
     FROM public.health_goals WHERE user_id = $1 ORDER BY start_date DESC, goal_id DESC`,
    [relationalUserId],
  )
  return result.rows.map(toHealthGoal)
}

export async function getCurrentHealthGoal(relationalUserId: string): Promise<HealthGoalRecord | null> {
  const result = await requirePostgresPool().query<DbHealthGoal>(
    `SELECT goal_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date, end_date
     FROM public.health_goals
     WHERE user_id = $1
       AND start_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
       AND (end_date IS NULL OR end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)
     ORDER BY start_date DESC, goal_id DESC LIMIT 1`,
    [relationalUserId],
  )
  return result.rows[0] ? toHealthGoal(result.rows[0]) : null
}

export async function upsertCurrentHealthGoal(relationalUserId: string, input: HealthGoalPatch): Promise<HealthGoalRecord> {
  const pool = requirePostgresPool()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await lockUser(client, relationalUserId)
    const current = await client.query<DbHealthGoal>(
      `SELECT goal_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date, end_date
       FROM public.health_goals
       WHERE user_id = $1
         AND start_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
         AND (end_date IS NULL OR end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)
       ORDER BY start_date DESC, goal_id DESC LIMIT 1 FOR UPDATE`,
      [relationalUserId],
    )

    let saved: DbHealthGoal
    if (current.rows[0]) {
      const row = await client.query<DbHealthGoal>(
        `UPDATE public.health_goals SET
          goal_type = CASE WHEN $2::boolean THEN $3::text ELSE goal_type END,
          daily_calories = CASE WHEN $4::boolean THEN $5::numeric ELSE daily_calories END,
          protein_g = CASE WHEN $6::boolean THEN $7::numeric ELSE protein_g END,
          carbs_g = CASE WHEN $8::boolean THEN $9::numeric ELSE carbs_g END,
          fat_g = CASE WHEN $10::boolean THEN $11::numeric ELSE fat_g END,
          fiber_g = CASE WHEN $12::boolean THEN $13::numeric ELSE fiber_g END,
          start_date = CASE WHEN $14::boolean THEN $15::date ELSE start_date END,
          end_date = CASE WHEN $16::boolean THEN $17::date ELSE end_date END
         WHERE goal_id = $1
         RETURNING goal_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date, end_date`,
        [
          current.rows[0].goal_id,
          input.goalType !== undefined, input.goalType ?? null,
          input.dailyCalories !== undefined, input.dailyCalories ?? null,
          input.proteinG !== undefined, input.proteinG ?? null,
          input.carbsG !== undefined, input.carbsG ?? null,
          input.fatG !== undefined, input.fatG ?? null,
          input.fiberG !== undefined, input.fiberG ?? null,
          input.startDate !== undefined, input.startDate ?? null,
          input.endDate !== undefined, input.endDate ?? null,
        ],
      )
      saved = row.rows[0]!
    } else {
      const row = await client.query<DbHealthGoal>(
        `INSERT INTO public.health_goals
          (user_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date, end_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::date, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date), $9)
         RETURNING goal_id, goal_type, daily_calories, protein_g, carbs_g, fat_g, fiber_g, start_date, end_date`,
        [
          relationalUserId, input.goalType ?? 'MAINTAIN', input.dailyCalories ?? null,
          input.proteinG ?? null, input.carbsG ?? null, input.fatG ?? null, input.fiberG ?? null,
          input.startDate ?? null, input.endDate ?? null,
        ],
      )
      saved = row.rows[0]!
    }

    await client.query('COMMIT')
    return toHealthGoal(saved)
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve the original error. */ }
    throw error
  } finally {
    client.release()
  }
}

export async function deleteCurrentHealthGoal(relationalUserId: string): Promise<boolean> {
  const pool = requirePostgresPool()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await lockUser(client, relationalUserId)
    const result = await client.query(
      `DELETE FROM public.health_goals
       WHERE goal_id = (
         SELECT goal_id FROM public.health_goals
         WHERE user_id = $1
           AND start_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
           AND (end_date IS NULL OR end_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)
         ORDER BY start_date DESC, goal_id DESC LIMIT 1 FOR UPDATE
       )`,
      [relationalUserId],
    )
    await client.query('COMMIT')
    return (result.rowCount ?? 0) > 0
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* Preserve the original error. */ }
    throw error
  } finally {
    client.release()
  }
}
