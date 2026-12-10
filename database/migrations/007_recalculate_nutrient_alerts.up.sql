-- Preserve historical alert rows. The calculation date is nullable because
-- older rows did not record which five-day window produced them.
ALTER TABLE public.nutrient_alerts
  ADD COLUMN calculated_for DATE;

-- Replace the original insert-only trigger so one meal mutation cannot emit
-- both an untracked legacy alert and a calculation-date-aware alert.
DROP TRIGGER IF EXISTS meal_logs_create_nutrient_alerts ON public.meal_logs;

CREATE UNIQUE INDEX nutrient_alerts_one_active_calculation_idx
  ON public.nutrient_alerts (user_id, nutrient, window_days, calculated_for)
  WHERE status = 'ACTIVE' AND calculated_for IS NOT NULL;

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

CREATE OR REPLACE FUNCTION public.recalculate_nutrient_alerts_after_meal_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  affected_day RECORD;
  day_offset INTEGER;
BEGIN
  IF TG_OP = 'INSERT' THEN
    FOR day_offset IN 0..4 LOOP
      PERFORM public.recalculate_nutrient_alerts_for_day(
        NEW.user_id,
        (NEW.logged_at AT TIME ZONE 'UTC')::date + day_offset
      );
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    FOR day_offset IN 0..4 LOOP
      PERFORM public.recalculate_nutrient_alerts_for_day(
        OLD.user_id,
        (OLD.logged_at AT TIME ZONE 'UTC')::date + day_offset
      );
    END LOOP;
    RETURN OLD;
  END IF;

  FOR affected_day IN
    SELECT DISTINCT changed.user_id, changed.event_day + offsets.day_offset AS calculated_for
    FROM (
      SELECT OLD.user_id, (OLD.logged_at AT TIME ZONE 'UTC')::date AS event_day
      UNION ALL
      SELECT NEW.user_id, (NEW.logged_at AT TIME ZONE 'UTC')::date AS event_day
    ) AS changed
    CROSS JOIN generate_series(0, 4) AS offsets(day_offset)
  LOOP
    PERFORM public.recalculate_nutrient_alerts_for_day(affected_day.user_id, affected_day.calculated_for);
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER meal_logs_recalculate_nutrient_alerts
AFTER INSERT OR UPDATE OR DELETE ON public.meal_logs
FOR EACH ROW
EXECUTE FUNCTION public.recalculate_nutrient_alerts_after_meal_change();

CREATE OR REPLACE FUNCTION public.recalculate_nutrient_alerts_for_goal_period(
  p_user_id BIGINT,
  p_start_date DATE,
  p_end_date DATE
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  affected_day RECORD;
  utc_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date;
BEGIN
  -- Recalculate dates with existing managed alerts, plus the present day when
  -- the revised goal is currently effective. Do not synthesize alerts for an
  -- entire historical account calendar merely because a goal was edited.
  FOR affected_day IN
    SELECT DISTINCT alerts.calculated_for AS day
    FROM public.nutrient_alerts AS alerts
    WHERE alerts.user_id = p_user_id
      AND alerts.window_days = 5
      AND alerts.status IN ('ACTIVE', 'ACKNOWLEDGED', 'RESOLVED')
      AND alerts.calculated_for IS NOT NULL
      AND alerts.calculated_for >= p_start_date
      AND (p_end_date IS NULL OR alerts.calculated_for <= p_end_date)
    UNION
    SELECT utc_today
    WHERE utc_today >= p_start_date
      AND (p_end_date IS NULL OR utc_today <= p_end_date)
  LOOP
    PERFORM public.recalculate_nutrient_alerts_for_day(p_user_id, affected_day.day);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.recalculate_nutrient_alerts_after_goal_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
    PERFORM public.recalculate_nutrient_alerts_for_goal_period(OLD.user_id, OLD.start_date, OLD.end_date);
  END IF;

  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    PERFORM public.recalculate_nutrient_alerts_for_goal_period(NEW.user_id, NEW.start_date, NEW.end_date);
    RETURN NEW;
  END IF;

  RETURN OLD;
END;
$$;

CREATE TRIGGER health_goals_recalculate_nutrient_alerts
AFTER INSERT OR UPDATE OR DELETE ON public.health_goals
FOR EACH ROW
EXECUTE FUNCTION public.recalculate_nutrient_alerts_after_goal_change();
