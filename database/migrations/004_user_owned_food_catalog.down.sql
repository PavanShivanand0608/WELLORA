DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.food_items WHERE owner_user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Cannot roll back user-owned food catalog while user-owned food items exist.';
  END IF;
END;
$$;

DROP INDEX public.food_items_owner_name_idx;
ALTER TABLE public.food_items DROP COLUMN owner_user_id;
