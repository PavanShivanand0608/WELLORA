-- Refuse rollback when Phase 5.2 data depends on the additive schema. A failed
-- down migration is safer than discarding mappings, partial goals, or snapshots.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE mongo_user_id IS NOT NULL OR password_hash IS NULL) THEN
    RAISE EXCEPTION 'Cannot roll back PostgreSQL identity mapping while mapped users exist.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.health_goals
    WHERE daily_calories IS NULL OR protein_g IS NULL OR carbs_g IS NULL OR fat_g IS NULL OR fiber_g IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot roll back nullable health goals while incomplete goals exist.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.meal_nutrition_snapshots) THEN
    RAISE EXCEPTION 'Cannot roll back nutrition snapshots while meal snapshot records exist.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.meal_logs WHERE notes IS NOT NULL) THEN
    RAISE EXCEPTION 'Cannot roll back meal notes while journal notes exist.';
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS food_items_immutable_after_meal_use ON public.food_items;
DROP FUNCTION IF EXISTS public.prevent_food_item_mutation_after_use();
DROP TABLE IF EXISTS public.meal_nutrition_snapshots;
ALTER TABLE public.meal_logs DROP COLUMN notes;

ALTER TABLE public.health_goals
  ALTER COLUMN daily_calories SET NOT NULL,
  ALTER COLUMN protein_g SET NOT NULL,
  ALTER COLUMN carbs_g SET NOT NULL,
  ALTER COLUMN fat_g SET NOT NULL,
  ALTER COLUMN fiber_g SET NOT NULL,
  ALTER COLUMN goal_type DROP DEFAULT;

ALTER TABLE public.meal_logs
  DROP COLUMN updated_at,
  DROP COLUMN created_at;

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

ALTER TABLE public.users
  DROP CONSTRAINT users_auth_identity_check,
  DROP CONSTRAINT users_mongo_user_id_key,
  DROP CONSTRAINT users_mongo_user_id_format_check,
  DROP COLUMN mongo_user_id,
  ALTER COLUMN password_hash SET NOT NULL;
