-- Adds concurrency-safe, soft-delete lifecycle and a dedicated group outbox.
-- Existing rows keep revision 1 and are not rewritten or deleted.
ALTER TABLE public.meal_groups
  ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  ADD COLUMN deleted_at TIMESTAMPTZ,
  ADD COLUMN eating_cue_detail TEXT CHECK (eating_cue_detail IN ('PHYSICAL_HUNGER', 'CRAVINGS', 'STRESS', 'BOREDOM', 'EMOTIONAL_EATING', 'SOCIAL_OCCASION', 'CONVENIENCE', 'OTHER')),
  ADD COLUMN hunger_level SMALLINT CHECK (hunger_level IS NULL OR hunger_level BETWEEN 1 AND 5),
  ADD COLUMN mood_before TEXT CHECK (mood_before IS NULL OR length(mood_before) <= 80),
  ADD COLUMN mood_after TEXT CHECK (mood_after IS NULL OR length(mood_after) <= 80),
  ADD COLUMN hybrid_sync_state TEXT NOT NULL DEFAULT 'NOT_APPLICABLE'
    CHECK (hybrid_sync_state IN ('NOT_APPLICABLE', 'PENDING', 'READY', 'FAILED')),
  ADD CONSTRAINT meal_groups_sync_type_check CHECK (
    (log_type = 'REGULAR' AND hybrid_sync_state = 'NOT_APPLICABLE')
    OR (log_type = 'UNPLANNED' AND hybrid_sync_state <> 'NOT_APPLICABLE')
  );

CREATE INDEX meal_groups_user_active_logged_at_idx
  ON public.meal_groups (user_id, logged_at DESC, meal_group_id DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE public.meal_group_mutation_requests (
  user_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE RESTRICT,
  idempotency_key UUID NOT NULL,
  meal_group_id BIGINT NOT NULL,
  group_public_id UUID NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('UPDATE', 'DELETE')),
  request_fingerprint CHAR(64) NOT NULL CHECK (request_fingerprint ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idempotency_key),
  FOREIGN KEY (meal_group_id, user_id) REFERENCES public.meal_groups(meal_group_id, user_id) ON DELETE RESTRICT
);
CREATE INDEX meal_group_mutation_group_idx
  ON public.meal_group_mutation_requests (user_id, meal_group_id, created_at DESC);

CREATE TABLE public.meal_group_sync_outbox (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE RESTRICT,
  meal_group_id BIGINT NOT NULL,
  group_public_id UUID NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('UPSERT', 'DELETE')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_by TEXT,
  claimed_until TIMESTAMPTZ,
  last_error_code TEXT CHECK (last_error_code IS NULL OR last_error_code ~ '^[A-Z0-9_]{1,80}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  UNIQUE (group_public_id, revision, operation),
  FOREIGN KEY (meal_group_id, user_id) REFERENCES public.meal_groups(meal_group_id, user_id) ON DELETE RESTRICT,
  CHECK ((status = 'PROCESSING') = (claimed_until IS NOT NULL AND claimed_by IS NOT NULL)),
  CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL))
);
CREATE INDEX meal_group_sync_outbox_claim_idx
  ON public.meal_group_sync_outbox (available_at, created_at, event_id)
  WHERE status IN ('PENDING', 'PROCESSING');
CREATE INDEX meal_group_sync_outbox_group_idx
  ON public.meal_group_sync_outbox (group_public_id, revision DESC);

COMMENT ON TABLE public.meal_group_sync_outbox IS
  'Transactional group-level sync events for MongoDB behavioral supplements; PostgreSQL remains authoritative for meal items and nutrition.';
COMMENT ON COLUMN public.meal_groups.deleted_at IS
  'Soft deletion preserves meal history and linked provenance while excluding the group from active reads and analytics.';
