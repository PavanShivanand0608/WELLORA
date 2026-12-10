DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.meal_plan_entries) THEN
    RAISE EXCEPTION 'Cannot roll back meal planning while user plan entries exist.';
  END IF;
END $$;

DROP INDEX public.meal_plan_entries_user_planned_for_idx;
DROP TABLE public.meal_plan_entries;
