ALTER TABLE public.food_items
  ADD COLUMN owner_user_id BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL;

CREATE INDEX food_items_owner_name_idx
  ON public.food_items (owner_user_id, name);
