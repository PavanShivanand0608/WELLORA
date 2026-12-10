DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.body_metrics WHERE height_cm IS NOT NULL) THEN
    RAISE EXCEPTION 'Cannot roll back height snapshots while body metrics contain captured heights.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.food_items
    WHERE nutrition_data_status <> 'UNKNOWN'
      OR nutrition_source_name IS NOT NULL OR nutrition_source_url IS NOT NULL
      OR nutrition_source_license IS NOT NULL OR nutrition_source_checked_at IS NOT NULL
      OR vitamin_a_ug IS NOT NULL OR vitamin_b1_mg IS NOT NULL OR vitamin_b2_mg IS NOT NULL
      OR vitamin_b3_mg IS NOT NULL OR vitamin_b5_mg IS NOT NULL OR vitamin_b6_mg IS NOT NULL
      OR vitamin_b7_ug IS NOT NULL OR vitamin_b9_ug IS NOT NULL OR vitamin_b12_ug IS NOT NULL
      OR vitamin_c_mg IS NOT NULL OR vitamin_d_ug IS NOT NULL OR vitamin_e_mg IS NOT NULL
      OR vitamin_k_ug IS NOT NULL OR calcium_mg IS NOT NULL OR iron_mg IS NOT NULL
      OR magnesium_mg IS NOT NULL OR potassium_mg IS NOT NULL OR zinc_mg IS NOT NULL
      OR phosphorus_mg IS NOT NULL OR selenium_ug IS NOT NULL OR copper_mg IS NOT NULL
      OR manganese_mg IS NOT NULL OR cholesterol_mg IS NOT NULL OR water_g IS NOT NULL
  ) OR EXISTS (
    SELECT 1 FROM public.meal_nutrition_snapshots
    WHERE nutrition_data_status <> 'UNKNOWN'
      OR nutrition_source_name IS NOT NULL OR nutrition_source_url IS NOT NULL
      OR nutrition_source_license IS NOT NULL OR nutrition_source_checked_at IS NOT NULL
      OR vitamin_a_ug IS NOT NULL OR vitamin_b1_mg IS NOT NULL OR vitamin_b2_mg IS NOT NULL
      OR vitamin_b3_mg IS NOT NULL OR vitamin_b5_mg IS NOT NULL OR vitamin_b6_mg IS NOT NULL
      OR vitamin_b7_ug IS NOT NULL OR vitamin_b9_ug IS NOT NULL OR vitamin_b12_ug IS NOT NULL
      OR vitamin_c_mg IS NOT NULL OR vitamin_d_ug IS NOT NULL OR vitamin_e_mg IS NOT NULL
      OR vitamin_k_ug IS NOT NULL OR calcium_mg IS NOT NULL OR iron_mg IS NOT NULL
      OR magnesium_mg IS NOT NULL OR potassium_mg IS NOT NULL OR zinc_mg IS NOT NULL
      OR phosphorus_mg IS NOT NULL OR selenium_ug IS NOT NULL OR copper_mg IS NOT NULL
      OR manganese_mg IS NOT NULL OR cholesterol_mg IS NOT NULL OR water_g IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Cannot roll back nutrition detail while catalog or meal snapshots contain detail values.';
  END IF;
END $$;

ALTER TABLE public.body_metrics DROP COLUMN height_cm;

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
    EXECUTE format('ALTER TABLE public.food_items DROP COLUMN %I', nutrient_column);
    EXECUTE format('ALTER TABLE public.meal_nutrition_snapshots DROP COLUMN %I', nutrient_column);
  END LOOP;
END $$;

ALTER TABLE public.meal_nutrition_snapshots
  DROP COLUMN nutrition_data_status,
  DROP COLUMN nutrition_source_name,
  DROP COLUMN nutrition_source_url,
  DROP COLUMN nutrition_source_license,
  DROP COLUMN nutrition_source_checked_at;

ALTER TABLE public.food_items
  DROP CONSTRAINT food_items_nutrition_source_check,
  DROP COLUMN nutrition_source_checked_at,
  DROP COLUMN nutrition_source_license,
  DROP COLUMN nutrition_source_url,
  DROP COLUMN nutrition_source_name,
  DROP COLUMN nutrition_data_status;
