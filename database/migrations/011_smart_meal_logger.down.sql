DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.meal_groups)
    OR EXISTS (SELECT 1 FROM public.meal_nutrition_analysis_requests)
    OR EXISTS (SELECT 1 FROM public.meal_group_items) THEN
    RAISE EXCEPTION 'Migration 011 cannot be rolled back while Smart Meal Logger records exist.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.food_items
    WHERE serving_g IS NULL OR calories IS NULL OR protein_g IS NULL OR carbs_g IS NULL
       OR fat_g IS NULL OR fiber_g IS NULL OR sugar_g IS NULL OR sodium_mg IS NULL
  ) OR EXISTS (
    SELECT 1 FROM public.meal_nutrition_snapshots
    WHERE calories IS NULL OR protein_g IS NULL OR carbs_g IS NULL OR fat_g IS NULL
       OR fiber_g IS NULL OR sugar_g IS NULL OR sodium_mg IS NULL
  ) THEN
    RAISE EXCEPTION 'Migration 011 cannot restore NOT NULL nutrition columns while unknown nutrition values exist.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.food_items AS a
    JOIN public.food_items AS b
      ON a.food_id < b.food_id
     AND a.name = b.name
     AND a.serving_label = b.serving_label
  ) THEN
    RAISE EXCEPTION 'Migration 011 cannot restore catalog-wide uniqueness while scoped duplicate foods exist.';
  END IF;
END $$;

DROP INDEX IF EXISTS public.food_items_owner_name_serving_key;
DROP INDEX IF EXISTS public.food_items_shared_name_serving_key;
ALTER TABLE public.food_items
  ADD CONSTRAINT food_items_name_serving_label_key UNIQUE (name, serving_label);

DROP INDEX IF EXISTS public.meal_group_items_analysis_id_key;
DROP INDEX IF EXISTS public.meal_group_items_group_idx;
DROP TABLE public.meal_group_items;
DROP INDEX IF EXISTS public.meal_logs_user_smart_group_idx;
ALTER TABLE public.meal_logs
  DROP CONSTRAINT meal_logs_smart_group_owner_fk,
  DROP CONSTRAINT meal_logs_id_group_key,
  DROP COLUMN smart_group_id;

DROP INDEX IF EXISTS public.meal_snapshot_estimate_id_key;
ALTER TABLE public.meal_nutrition_snapshots
  DROP CONSTRAINT meal_snapshot_verified_core_check,
  DROP CONSTRAINT meal_snapshot_estimate_provenance_check,
  DROP COLUMN added_sugars_g,
  DROP COLUMN trans_fat_g,
  DROP COLUMN polyunsaturated_fat_g,
  DROP COLUMN monounsaturated_fat_g,
  DROP COLUMN saturated_fat_g,
  DROP COLUMN nutrition_estimated_at,
  DROP COLUMN nutrition_estimate_uncertainty_note,
  DROP COLUMN nutrition_estimate_assumptions,
  DROP COLUMN nutrition_estimate_model,
  DROP COLUMN nutrition_estimate_provider,
  DROP COLUMN nutrition_estimate_id,
  DROP CONSTRAINT meal_nutrition_snapshots_nutrition_data_status_check,
  ADD CONSTRAINT meal_nutrition_snapshots_nutrition_data_status_check
    CHECK (nutrition_data_status IN ('UNKNOWN', 'USER_ENTERED', 'VERIFIED_SOURCE'));

ALTER TABLE public.food_items
  ALTER COLUMN serving_g SET NOT NULL,
  ALTER COLUMN calories SET NOT NULL,
  ALTER COLUMN protein_g SET NOT NULL,
  ALTER COLUMN carbs_g SET NOT NULL,
  ALTER COLUMN fat_g SET NOT NULL,
  ALTER COLUMN fiber_g SET NOT NULL,
  ALTER COLUMN sugar_g SET NOT NULL,
  ALTER COLUMN sodium_mg SET NOT NULL;

ALTER TABLE public.meal_nutrition_snapshots
  ALTER COLUMN calories SET NOT NULL,
  ALTER COLUMN protein_g SET NOT NULL,
  ALTER COLUMN carbs_g SET NOT NULL,
  ALTER COLUMN fat_g SET NOT NULL,
  ALTER COLUMN fiber_g SET NOT NULL,
  ALTER COLUMN sugar_g SET NOT NULL,
  ALTER COLUMN sodium_mg SET NOT NULL;

DROP INDEX IF EXISTS public.meal_nutrition_analysis_expiry_idx;
DROP INDEX IF EXISTS public.meal_nutrition_analysis_user_status_idx;
DROP TABLE public.meal_nutrition_analysis_requests;
DROP INDEX IF EXISTS public.meal_groups_user_logged_at_idx;
DROP TABLE public.meal_groups;
