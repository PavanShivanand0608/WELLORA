DROP TRIGGER IF EXISTS meal_logs_create_nutrient_alerts ON public.meal_logs;
DROP FUNCTION IF EXISTS public.create_nutrient_alerts_after_meal_insert();
DROP VIEW IF EXISTS public.vw_unplanned_vs_baseline;
DROP VIEW IF EXISTS public.vw_weekly_baseline;
DROP VIEW IF EXISTS public.vw_rolling_5day;
DROP VIEW IF EXISTS public.vw_daily_nutrients;
