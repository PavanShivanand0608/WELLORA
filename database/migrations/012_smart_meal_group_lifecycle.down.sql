DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.meal_group_sync_outbox)
    OR EXISTS (SELECT 1 FROM public.meal_group_mutation_requests)
    OR EXISTS (SELECT 1 FROM public.meal_groups WHERE deleted_at IS NOT NULL OR revision > 1 OR hybrid_sync_state <> 'NOT_APPLICABLE') THEN
    RAISE EXCEPTION 'Migration 012 cannot be rolled back after Smart Meal lifecycle or synchronization activity exists.';
  END IF;
END $$;

DROP INDEX IF EXISTS public.meal_group_sync_outbox_group_idx;
DROP INDEX IF EXISTS public.meal_group_sync_outbox_claim_idx;
DROP TABLE public.meal_group_sync_outbox;
DROP INDEX IF EXISTS public.meal_group_mutation_group_idx;
DROP TABLE public.meal_group_mutation_requests;
DROP INDEX IF EXISTS public.meal_groups_user_active_logged_at_idx;
ALTER TABLE public.meal_groups
  DROP CONSTRAINT meal_groups_sync_type_check,
  DROP COLUMN hybrid_sync_state,
  DROP COLUMN deleted_at,
  DROP COLUMN mood_after,
  DROP COLUMN mood_before,
  DROP COLUMN hunger_level,
  DROP COLUMN eating_cue_detail,
  DROP COLUMN revision;
