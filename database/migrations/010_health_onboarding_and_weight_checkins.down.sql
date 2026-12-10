-- Do not erase accepted calculations, goal history, measurements, or
-- idempotency receipts. Rollback is allowed only before migration 010 data has
-- been used. A failed guard aborts the migration transaction without changes.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.health_onboarding_completions)
    OR EXISTS (SELECT 1 FROM public.weight_checkin_requests)
    OR EXISTS (
      SELECT 1 FROM public.body_metrics
      WHERE entry_source <> 'LEGACY' OR created_at IS NOT NULL OR checkin_due_date IS NOT NULL
    )
    OR EXISTS (
      SELECT 1 FROM public.health_goals
      WHERE goal_source <> 'MANUAL'
        OR retired_at IS NOT NULL
        OR calculation_method IS NOT NULL
        OR calculation_version IS NOT NULL
        OR calculation_inputs IS NOT NULL
        OR calculation_results IS NOT NULL
        OR macro_policy_version IS NOT NULL
        OR creation_idempotency_key IS NOT NULL
        OR protein_share_percent IS NOT NULL
        OR carbohydrate_share_percent IS NOT NULL
        OR fat_share_percent IS NOT NULL
    ) THEN
    RAISE EXCEPTION 'Refusing to roll back migration 010: onboarding, check-in, measured-weight, retired-goal, or estimated-goal data would be lost.';
  END IF;
END;
$$;

DROP TABLE public.weight_checkin_requests;
DROP TABLE public.health_onboarding_completions;

DROP INDEX public.body_metrics_user_saved_at_idx;
DROP INDEX public.body_metrics_one_checkin_per_due_period_idx;
DROP INDEX public.body_metrics_one_onboarding_baseline_idx;
ALTER TABLE public.body_metrics
  DROP CONSTRAINT body_metrics_checkin_due_date_check,
  DROP CONSTRAINT body_metrics_created_at_source_check,
  DROP CONSTRAINT body_metrics_entry_source_check,
  DROP COLUMN checkin_due_date,
  DROP COLUMN created_at,
  DROP COLUMN entry_source;

DROP INDEX public.health_goals_user_active_start_idx;
DROP INDEX public.health_goals_user_creation_idempotency_key_idx;
ALTER TABLE public.health_goals
  DROP CONSTRAINT health_goals_estimated_snapshot_check,
  DROP CONSTRAINT health_goals_macro_split_check,
  DROP CONSTRAINT health_goals_goal_source_check,
  DROP COLUMN retired_at,
  DROP COLUMN fat_share_percent,
  DROP COLUMN carbohydrate_share_percent,
  DROP COLUMN protein_share_percent,
  DROP COLUMN creation_idempotency_key,
  DROP COLUMN macro_policy_version,
  DROP COLUMN calculation_results,
  DROP COLUMN calculation_inputs,
  DROP COLUMN calculation_version,
  DROP COLUMN calculation_method,
  DROP COLUMN goal_source;

-- Restore the migration 007 function exactly apart from the function's
-- existing schema; migration 007 itself remains unchanged.
CREATE OR REPLACE FUNCTION public.recalculate_nutrient_alerts_for_day(
  p_user_id BIGINT,
  p_calculated_for DATE
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  goal_row public.health_goals%ROWTYPE;
  trend_row public.vw_rolling_5day%ROWTYPE;
  nutrient_row RECORD;
BEGIN
  IF p_user_id IS NULL OR p_calculated_for IS NULL THEN
    RETURN;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_calculated_for::text, 0));

  SELECT * INTO trend_row
  FROM public.vw_rolling_5day
  WHERE user_id = p_user_id AND day = p_calculated_for;

  IF NOT FOUND OR trend_row.days_in_window < 5 THEN
    UPDATE public.nutrient_alerts
    SET status = 'RESOLVED'
    WHERE user_id = p_user_id AND window_days = 5 AND calculated_for = p_calculated_for AND status IN ('ACTIVE', 'ACKNOWLEDGED');
    RETURN;
  END IF;

  SELECT * INTO goal_row
  FROM public.health_goals
  WHERE user_id = p_user_id
    AND start_date <= p_calculated_for
    AND (end_date IS NULL OR end_date >= p_calculated_for)
  ORDER BY start_date DESC, goal_id DESC
  LIMIT 1;

  IF NOT FOUND THEN
    UPDATE public.nutrient_alerts
    SET status = 'RESOLVED'
    WHERE user_id = p_user_id AND window_days = 5 AND calculated_for = p_calculated_for AND status IN ('ACTIVE', 'ACKNOWLEDGED');
    RETURN;
  END IF;

  FOR nutrient_row IN
    SELECT nutrient_values.nutrient, nutrient_values.average_value, nutrient_values.target_value
    FROM (VALUES
      ('CALORIES'::text, trend_row.calories_5day_avg, goal_row.daily_calories),
      ('PROTEIN'::text, trend_row.protein_g_5day_avg, goal_row.protein_g),
      ('CARBS'::text, trend_row.carbs_g_5day_avg, goal_row.carbs_g),
      ('FAT'::text, trend_row.fat_g_5day_avg, goal_row.fat_g),
      ('FIBER'::text, trend_row.fiber_g_5day_avg, goal_row.fiber_g)
    ) AS nutrient_values(nutrient, average_value, target_value)
  LOOP
    IF nutrient_row.target_value IS NULL
      OR nutrient_row.average_value IS NULL
      OR nutrient_row.average_value = nutrient_row.target_value THEN
      UPDATE public.nutrient_alerts
      SET status = 'RESOLVED'
      WHERE user_id = p_user_id
        AND nutrient = nutrient_row.nutrient
        AND window_days = 5
        AND calculated_for = p_calculated_for
        AND status IN ('ACTIVE', 'ACKNOWLEDGED');
      CONTINUE;
    END IF;

    UPDATE public.nutrient_alerts
    SET avg_value = round(nutrient_row.average_value, 2),
        target_value = nutrient_row.target_value,
        severity = CASE WHEN nutrient_row.average_value < nutrient_row.target_value THEN 'LOW' ELSE 'HIGH' END
    WHERE user_id = p_user_id
      AND nutrient = nutrient_row.nutrient
      AND window_days = 5
      AND calculated_for = p_calculated_for
      AND status IN ('ACTIVE', 'ACKNOWLEDGED');

    IF NOT FOUND THEN
      INSERT INTO public.nutrient_alerts (
        user_id, nutrient, window_days, avg_value, target_value, severity, calculated_for
      ) VALUES (
        p_user_id,
        nutrient_row.nutrient,
        5,
        round(nutrient_row.average_value, 2),
        nutrient_row.target_value,
        CASE WHEN nutrient_row.average_value < nutrient_row.target_value THEN 'LOW' ELSE 'HIGH' END,
        p_calculated_for
      );
    END IF;
  END LOOP;
END;
$$;
