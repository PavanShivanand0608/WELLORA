ALTER TABLE public.meal_logs
  ADD COLUMN public_id UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN hybrid_sync_state TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;

-- Existing unplanned rows are legacy records and have no Mongo supplement link.
-- Backfill their transitional state before enforcing the new type/state check.
UPDATE public.meal_logs
SET hybrid_sync_state = 'LEGACY_UNLINKED'
WHERE log_type = 'UNPLANNED';

ALTER TABLE public.meal_logs
  ADD CONSTRAINT meal_logs_hybrid_sync_state_check
    CHECK (hybrid_sync_state IN ('NOT_APPLICABLE', 'LEGACY_UNLINKED', 'PENDING', 'READY', 'FAILED')),
  ADD CONSTRAINT meal_logs_revision_check CHECK (revision > 0),
  ADD CONSTRAINT meal_logs_sync_type_check CHECK (
    (log_type = 'REGULAR' AND hybrid_sync_state = 'NOT_APPLICABLE')
    OR (log_type = 'UNPLANNED' AND hybrid_sync_state <> 'NOT_APPLICABLE')
  );

CREATE UNIQUE INDEX meal_logs_public_id_key ON public.meal_logs (public_id);
CREATE INDEX meal_logs_hybrid_sync_lookup_idx
  ON public.meal_logs (user_id, logged_at DESC, meal_id DESC)
  WHERE log_type = 'UNPLANNED';

ALTER TABLE public.food_items
  ADD COLUMN public_id UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX food_items_public_id_key ON public.food_items (public_id);

CREATE TABLE public.meal_write_requests (
  user_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE RESTRICT,
  idempotency_key UUID NOT NULL,
  request_fingerprint CHAR(64) NOT NULL CHECK (request_fingerprint ~ '^[a-f0-9]{64}$'),
  meal_public_id UUID NOT NULL,
  state TEXT NOT NULL DEFAULT 'SYNC_PENDING'
    CHECK (state IN ('SYNC_PENDING', 'READY', 'FAILED', 'DELETED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  PRIMARY KEY (user_id, idempotency_key),
  UNIQUE (user_id, meal_public_id),
  CHECK (expires_at > created_at)
);
CREATE INDEX meal_write_requests_expiry_idx ON public.meal_write_requests (expires_at);

CREATE TABLE public.meal_sync_outbox (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE RESTRICT,
  meal_id BIGINT NOT NULL,
  meal_public_id UUID NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('UPSERT', 'DELETE')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_by TEXT,
  claimed_until TIMESTAMPTZ,
  last_error_code TEXT CHECK (last_error_code IS NULL OR last_error_code ~ '^[A-Z0-9_]{1,80}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  UNIQUE (meal_public_id, revision, operation),
  CHECK ((status = 'PROCESSING') = (claimed_until IS NOT NULL AND claimed_by IS NOT NULL)),
  CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL))
);
CREATE INDEX meal_sync_outbox_claim_idx
  ON public.meal_sync_outbox (available_at, created_at, event_id)
  WHERE status IN ('PENDING', 'PROCESSING');
CREATE INDEX meal_sync_outbox_event_lookup_idx
  ON public.meal_sync_outbox (meal_public_id, revision DESC);
