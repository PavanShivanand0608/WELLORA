-- Alert records remain intact if this migration is rolled back. Only the
-- derived calculation-date metadata and recalculation triggers are removed.
DROP TRIGGER IF EXISTS health_goals_recalculate_nutrient_alerts ON public.health_goals;
DROP TRIGGER IF EXISTS meal_logs_recalculate_nutrient_alerts ON public.meal_logs;
DROP FUNCTION IF EXISTS public.recalculate_nutrient_alerts_after_goal_change();
DROP FUNCTION IF EXISTS public.recalculate_nutrient_alerts_for_goal_period(BIGINT, DATE, DATE);
DROP FUNCTION IF EXISTS public.recalculate_nutrient_alerts_after_meal_change();
DROP FUNCTION IF EXISTS public.recalculate_nutrient_alerts_for_day(BIGINT, DATE);
DROP INDEX IF EXISTS public.nutrient_alerts_one_active_calculation_idx;
ALTER TABLE public.nutrient_alerts DROP COLUMN IF EXISTS calculated_for;
CREATE TRIGGER meal_logs_create_nutrient_alerts
AFTER INSERT ON public.meal_logs
FOR EACH ROW
EXECUTE FUNCTION public.create_nutrient_alerts_after_meal_insert();
