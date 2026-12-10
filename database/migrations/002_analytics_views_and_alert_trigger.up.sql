CREATE VIEW public.vw_daily_nutrients AS
WITH utc_today AS (
  SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AS day
), user_bounds AS (
  SELECT
    u.user_id,
    LEAST(
      (u.created_at AT TIME ZONE 'UTC')::date,
      COALESCE((SELECT MIN((m.logged_at AT TIME ZONE 'UTC')::date) FROM public.meal_logs AS m WHERE m.user_id = u.user_id), (u.created_at AT TIME ZONE 'UTC')::date)
    ) AS first_day,
    GREATEST(
      utc_today.day,
      COALESCE((SELECT MAX((m.logged_at AT TIME ZONE 'UTC')::date) FROM public.meal_logs AS m WHERE m.user_id = u.user_id), utc_today.day)
    ) AS last_day
  FROM public.users AS u
  CROSS JOIN utc_today
), calendar AS (
  SELECT bounds.user_id, dates.day::date AS day
  FROM user_bounds AS bounds
  CROSS JOIN LATERAL generate_series(bounds.first_day::timestamp, bounds.last_day::timestamp, interval '1 day') AS dates(day)
), meal_totals AS (
  SELECT
    m.user_id,
    (m.logged_at AT TIME ZONE 'UTC')::date AS day,
    COUNT(*)::bigint AS meal_count,
    COUNT(*) FILTER (WHERE m.log_type = 'REGULAR') AS regular_meal_count,
    COUNT(*) FILTER (WHERE m.log_type = 'UNPLANNED') AS unplanned_meal_count,
    SUM(f.calories * m.quantity)::numeric(14, 2) AS calories_total,
    SUM(f.protein_g * m.quantity)::numeric(14, 2) AS protein_g_total,
    SUM(f.carbs_g * m.quantity)::numeric(14, 2) AS carbs_g_total,
    SUM(f.fat_g * m.quantity)::numeric(14, 2) AS fat_g_total,
    SUM(f.fiber_g * m.quantity)::numeric(14, 2) AS fiber_g_total
  FROM public.meal_logs AS m
  JOIN public.food_items AS f ON f.food_id = m.food_id
  GROUP BY m.user_id, (m.logged_at AT TIME ZONE 'UTC')::date
)
SELECT
  calendar.user_id,
  calendar.day,
  COALESCE(meals.meal_count, 0)::bigint AS meal_count,
  COALESCE(meals.regular_meal_count, 0)::bigint AS regular_meal_count,
  COALESCE(meals.unplanned_meal_count, 0)::bigint AS unplanned_meal_count,
  COALESCE(meals.calories_total, 0)::numeric(14, 2) AS calories_total,
  COALESCE(meals.protein_g_total, 0)::numeric(14, 2) AS protein_g_total,
  COALESCE(meals.carbs_g_total, 0)::numeric(14, 2) AS carbs_g_total,
  COALESCE(meals.fat_g_total, 0)::numeric(14, 2) AS fat_g_total,
  COALESCE(meals.fiber_g_total, 0)::numeric(14, 2) AS fiber_g_total
FROM calendar
LEFT JOIN meal_totals AS meals ON meals.user_id = calendar.user_id AND meals.day = calendar.day;

CREATE VIEW public.vw_rolling_5day AS
SELECT
  daily.*,
  COUNT(*) OVER five_days AS days_in_window,
  AVG(daily.calories_total) OVER five_days AS calories_5day_avg,
  AVG(daily.protein_g_total) OVER five_days AS protein_g_5day_avg,
  AVG(daily.carbs_g_total) OVER five_days AS carbs_g_5day_avg,
  AVG(daily.fat_g_total) OVER five_days AS fat_g_5day_avg,
  AVG(daily.fiber_g_total) OVER five_days AS fiber_g_5day_avg
FROM public.vw_daily_nutrients AS daily
WINDOW five_days AS (
  PARTITION BY daily.user_id
  ORDER BY daily.day
  ROWS BETWEEN 4 PRECEDING AND CURRENT ROW
);

CREATE VIEW public.vw_weekly_baseline AS
SELECT
  m.user_id,
  date_trunc('week', m.logged_at AT TIME ZONE 'UTC')::date AS week_start,
  COUNT(*)::bigint AS regular_meal_count,
  AVG(f.calories * m.quantity)::numeric(14, 2) AS avg_calories_per_meal,
  AVG(f.protein_g * m.quantity)::numeric(14, 2) AS avg_protein_g_per_meal,
  AVG(f.carbs_g * m.quantity)::numeric(14, 2) AS avg_carbs_g_per_meal,
  AVG(f.fat_g * m.quantity)::numeric(14, 2) AS avg_fat_g_per_meal,
  AVG(f.fiber_g * m.quantity)::numeric(14, 2) AS avg_fiber_g_per_meal
FROM public.meal_logs AS m
JOIN public.food_items AS f ON f.food_id = m.food_id
WHERE m.log_type = 'REGULAR'
GROUP BY m.user_id, date_trunc('week', m.logged_at AT TIME ZONE 'UTC')::date;

CREATE VIEW public.vw_unplanned_vs_baseline AS
WITH unplanned AS (
  SELECT
    m.user_id,
    date_trunc('week', m.logged_at AT TIME ZONE 'UTC')::date AS week_start,
    COUNT(*)::bigint AS unplanned_meal_count,
    AVG(f.calories * m.quantity)::numeric(14, 2) AS avg_calories_per_meal,
    AVG(f.protein_g * m.quantity)::numeric(14, 2) AS avg_protein_g_per_meal,
    AVG(f.carbs_g * m.quantity)::numeric(14, 2) AS avg_carbs_g_per_meal,
    AVG(f.fat_g * m.quantity)::numeric(14, 2) AS avg_fat_g_per_meal,
    AVG(f.fiber_g * m.quantity)::numeric(14, 2) AS avg_fiber_g_per_meal
  FROM public.meal_logs AS m
  JOIN public.food_items AS f ON f.food_id = m.food_id
  WHERE m.log_type = 'UNPLANNED'
  GROUP BY m.user_id, date_trunc('week', m.logged_at AT TIME ZONE 'UTC')::date
)
SELECT
  COALESCE(b.user_id, u.user_id) AS user_id,
  COALESCE(b.week_start, u.week_start) AS week_start,
  COALESCE(b.regular_meal_count, 0)::bigint AS regular_meal_count,
  COALESCE(u.unplanned_meal_count, 0)::bigint AS unplanned_meal_count,
  b.avg_calories_per_meal AS regular_avg_calories,
  u.avg_calories_per_meal AS unplanned_avg_calories,
  b.avg_protein_g_per_meal AS regular_avg_protein_g,
  u.avg_protein_g_per_meal AS unplanned_avg_protein_g,
  b.avg_carbs_g_per_meal AS regular_avg_carbs_g,
  u.avg_carbs_g_per_meal AS unplanned_avg_carbs_g,
  b.avg_fat_g_per_meal AS regular_avg_fat_g,
  u.avg_fat_g_per_meal AS unplanned_avg_fat_g,
  b.avg_fiber_g_per_meal AS regular_avg_fiber_g,
  u.avg_fiber_g_per_meal AS unplanned_avg_fiber_g
FROM public.vw_weekly_baseline AS b
FULL OUTER JOIN unplanned AS u USING (user_id, week_start);

CREATE OR REPLACE FUNCTION public.create_nutrient_alerts_after_meal_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  target_day DATE := (NEW.logged_at AT TIME ZONE 'UTC')::date;
  goal_row public.health_goals%ROWTYPE;
  trend_row public.vw_rolling_5day%ROWTYPE;
  nutrient_row RECORD;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':' || target_day::text, 0));

  SELECT * INTO trend_row
  FROM public.vw_rolling_5day
  WHERE user_id = NEW.user_id AND day = target_day;

  IF NOT FOUND OR trend_row.days_in_window < 5 THEN
    RETURN NEW;
  END IF;

  SELECT * INTO goal_row
  FROM public.health_goals
  WHERE user_id = NEW.user_id
    AND start_date <= target_day
    AND (end_date IS NULL OR end_date >= target_day)
  ORDER BY start_date DESC, goal_id DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NEW;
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
    IF nutrient_row.average_value = nutrient_row.target_value THEN
      CONTINUE;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.nutrient_alerts AS existing
      WHERE existing.user_id = NEW.user_id
        AND existing.nutrient = nutrient_row.nutrient
        AND existing.window_days = 5
        AND existing.status = 'ACTIVE'
        AND existing.created_at >= (target_day::timestamp AT TIME ZONE 'UTC')
        AND existing.created_at < ((target_day + 1)::timestamp AT TIME ZONE 'UTC')
    ) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.nutrient_alerts (user_id, nutrient, window_days, avg_value, target_value, severity)
    VALUES (
      NEW.user_id,
      nutrient_row.nutrient,
      5,
      round(nutrient_row.average_value, 2),
      nutrient_row.target_value,
      CASE WHEN nutrient_row.average_value < nutrient_row.target_value THEN 'LOW' ELSE 'HIGH' END
    );
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE TRIGGER meal_logs_create_nutrient_alerts
AFTER INSERT ON public.meal_logs
FOR EACH ROW
EXECUTE FUNCTION public.create_nutrient_alerts_after_meal_insert();
