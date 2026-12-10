-- Mongo remains the authentication authority. This unique external key lets
-- relational rows be scoped to the verified Mongo identity without copying
-- password hashes into PostgreSQL.
ALTER TABLE public.users
  ADD COLUMN mongo_user_id TEXT,
  ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE public.users
  ADD CONSTRAINT users_mongo_user_id_format_check
    CHECK (mongo_user_id IS NULL OR mongo_user_id ~ '^[a-f0-9]{24}$'),
  ADD CONSTRAINT users_mongo_user_id_key UNIQUE (mongo_user_id),
  ADD CONSTRAINT users_auth_identity_check CHECK (
    (mongo_user_id IS NULL AND password_hash IS NOT NULL)
    OR (mongo_user_id IS NOT NULL AND password_hash IS NULL)
  );

-- The settings UI permits targets to be unset independently. NULL means
-- unconfigured; zero remains a real, separately represented value where the
-- field's validation permits it.
ALTER TABLE public.health_goals
  ALTER COLUMN goal_type SET DEFAULT 'MAINTAIN',
  ALTER COLUMN daily_calories DROP NOT NULL,
  ALTER COLUMN protein_g DROP NOT NULL,
  ALTER COLUMN carbs_g DROP NOT NULL,
  ALTER COLUMN fat_g DROP NOT NULL,
  ALTER COLUMN fiber_g DROP NOT NULL;

ALTER TABLE public.meal_logs
  ADD COLUMN notes TEXT,
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE public.meal_nutrition_snapshots (
  meal_id BIGINT PRIMARY KEY REFERENCES public.meal_logs(meal_id) ON DELETE CASCADE,
  calories NUMERIC(10, 2) NOT NULL CHECK (calories >= 0),
  protein_g NUMERIC(10, 2) NOT NULL CHECK (protein_g >= 0),
  carbs_g NUMERIC(10, 2) NOT NULL CHECK (carbs_g >= 0),
  fat_g NUMERIC(10, 2) NOT NULL CHECK (fat_g >= 0),
  fiber_g NUMERIC(10, 2) NOT NULL CHECK (fiber_g >= 0),
  sugar_g NUMERIC(10, 2) NOT NULL CHECK (sugar_g >= 0),
  sodium_mg NUMERIC(10, 2) NOT NULL CHECK (sodium_mg >= 0),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.prevent_food_item_mutation_after_use()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.meal_logs WHERE food_id = OLD.food_id) THEN
    RAISE EXCEPTION 'A food item referenced by a meal is immutable; create a new catalog item.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER food_items_immutable_after_meal_use
BEFORE UPDATE ON public.food_items
FOR EACH ROW
EXECUTE FUNCTION public.prevent_food_item_mutation_after_use();

-- A partially configured goal does not generate alerts for targets that are
-- absent. This replaces the Phase 5.1 function without changing its trigger.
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
    IF nutrient_row.target_value IS NULL OR nutrient_row.average_value = nutrient_row.target_value THEN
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
