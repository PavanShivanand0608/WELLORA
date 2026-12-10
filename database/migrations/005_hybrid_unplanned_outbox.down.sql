DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.meal_write_requests)
     OR EXISTS (SELECT 1 FROM public.meal_sync_outbox)
     OR EXISTS (
       SELECT 1 FROM public.meal_logs
       WHERE log_type = 'UNPLANNED' AND hybrid_sync_state IN ('PENDING', 'READY', 'FAILED')
     ) THEN
    RAISE EXCEPTION 'Cannot roll back hybrid unplanned persistence while hybrid records or outbox history exist.';
  END IF;
END;
$$;

DROP TABLE public.meal_sync_outbox;
DROP TABLE public.meal_write_requests;
DROP INDEX public.meal_logs_hybrid_sync_lookup_idx;
DROP INDEX public.meal_logs_public_id_key;
ALTER TABLE public.meal_logs
  DROP CONSTRAINT meal_logs_sync_type_check,
  DROP CONSTRAINT meal_logs_revision_check,
  DROP CONSTRAINT meal_logs_hybrid_sync_state_check,
  DROP COLUMN revision,
  DROP COLUMN hybrid_sync_state,
  DROP COLUMN public_id;
DROP INDEX public.food_items_public_id_key;
ALTER TABLE public.food_items DROP COLUMN public_id;
