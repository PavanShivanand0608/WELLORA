DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.water_intake_logs) THEN
    RAISE EXCEPTION 'Cannot roll back water intake while user records exist.';
  END IF;
END $$;

DROP INDEX public.water_intake_logs_user_logged_at_idx;
DROP TABLE public.water_intake_logs;
