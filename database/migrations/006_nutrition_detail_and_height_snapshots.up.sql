-- Nullable nutrient detail preserves the distinction between unknown and zero.
-- The existing catalog has no verified source metadata, so historical rows stay
-- UNKNOWN until a source is actually documented.
ALTER TABLE public.food_items
  ADD COLUMN nutrition_data_status TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (nutrition_data_status IN ('UNKNOWN', 'USER_ENTERED', 'VERIFIED_SOURCE')),
  ADD COLUMN nutrition_source_name TEXT,
  ADD COLUMN nutrition_source_url TEXT,
  ADD COLUMN nutrition_source_license TEXT,
  ADD COLUMN nutrition_source_checked_at TIMESTAMPTZ,
  ADD CONSTRAINT food_items_nutrition_source_check CHECK (
    nutrition_data_status <> 'VERIFIED_SOURCE'
    OR (btrim(COALESCE(nutrition_source_name, '')) <> ''
      AND btrim(COALESCE(nutrition_source_url, '')) <> ''
      AND btrim(COALESCE(nutrition_source_license, '')) <> ''
      AND nutrition_source_checked_at IS NOT NULL)
  );

ALTER TABLE public.meal_nutrition_snapshots
  ADD COLUMN nutrition_data_status TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (nutrition_data_status IN ('UNKNOWN', 'USER_ENTERED', 'VERIFIED_SOURCE')),
  ADD COLUMN nutrition_source_name TEXT,
  ADD COLUMN nutrition_source_url TEXT,
  ADD COLUMN nutrition_source_license TEXT,
  ADD COLUMN nutrition_source_checked_at TIMESTAMPTZ;

ALTER TABLE public.body_metrics
  ADD COLUMN height_cm NUMERIC(5, 2) CHECK (height_cm BETWEEN 50 AND 250);

DO $$
DECLARE
  nutrient_column TEXT;
  nutrient_columns TEXT[] := ARRAY[
    'vitamin_a_ug', 'vitamin_b1_mg', 'vitamin_b2_mg', 'vitamin_b3_mg',
    'vitamin_b5_mg', 'vitamin_b6_mg', 'vitamin_b7_ug', 'vitamin_b9_ug',
    'vitamin_b12_ug', 'vitamin_c_mg', 'vitamin_d_ug', 'vitamin_e_mg',
    'vitamin_k_ug', 'calcium_mg', 'iron_mg', 'magnesium_mg', 'potassium_mg',
    'zinc_mg', 'phosphorus_mg', 'selenium_ug', 'copper_mg', 'manganese_mg',
    'cholesterol_mg', 'water_g'
  ];
BEGIN
  FOREACH nutrient_column IN ARRAY nutrient_columns LOOP
    EXECUTE format(
      'ALTER TABLE public.food_items ADD COLUMN %I NUMERIC(14, 4) CHECK (%I IS NULL OR %I >= 0)',
      nutrient_column, nutrient_column, nutrient_column
    );
    EXECUTE format(
      'ALTER TABLE public.meal_nutrition_snapshots ADD COLUMN %I NUMERIC(14, 4) CHECK (%I IS NULL OR %I >= 0)',
      nutrient_column, nutrient_column, nutrient_column
    );
  END LOOP;
END $$;
