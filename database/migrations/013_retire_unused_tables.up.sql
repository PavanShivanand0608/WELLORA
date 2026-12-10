-- Phase 1 conservative cleanup: retire verified-unused relational tables with
-- zero active application workflows:
--   1. public.recommendations (superseded by MongoDB recommendationfeedbacks)
--   2. public.health_onboarding_completions (unused; assessment lives in MongoDB)
--   3. public.weight_checkin_requests (unused; weight tracking uses body_metrics)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.recommendations)
    OR EXISTS (SELECT 1 FROM public.health_onboarding_completions)
    OR EXISTS (SELECT 1 FROM public.weight_checkin_requests) THEN
    RAISE EXCEPTION 'Migration 013 cannot retire candidate tables while rows exist.';
  END IF;
END $$;

DROP TABLE IF EXISTS public.weight_checkin_requests;
DROP TABLE IF EXISTS public.health_onboarding_completions;
DROP TABLE IF EXISTS public.recommendations;
