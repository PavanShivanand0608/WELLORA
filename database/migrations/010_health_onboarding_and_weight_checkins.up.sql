-- Phase 2: persist the approved onboarding calculation snapshot and make
-- weight check-ins idempotent. This migration is additive; existing goal and
-- body-metric rows are preserved and tagged appropriately without changing
-- their measured values.

ALTER TABLE public.health_goals
  ADD COLUMN goal_source TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN calculation_method TEXT,
  ADD COLUMN calculation_version TEXT,
  ADD COLUMN calculation_inputs JSONB,
  ADD COLUMN calculation_results JSONB,
  ADD COLUMN macro_policy_version TEXT,
  ADD COLUMN creation_idempotency_key UUID,
  ADD COLUMN protein_share_percent NUMERIC(5, 2),
  ADD COLUMN carbohydrate_share_percent NUMERIC(5, 2),
  ADD COLUMN fat_share_percent NUMERIC(5, 2),
  ADD COLUMN retired_at TIMESTAMPTZ,
  ADD CONSTRAINT health_goals_goal_source_check
    CHECK (goal_source IN ('MANUAL', 'ESTIMATED')),
  ADD CONSTRAINT health_goals_estimated_snapshot_check
    CHECK (
      goal_source <> 'ESTIMATED'
      OR (
        NULLIF(btrim(calculation_method), '') IS NOT NULL
        AND NULLIF(btrim(calculation_version), '') IS NOT NULL
        AND calculation_inputs IS NOT NULL
        AND jsonb_typeof(calculation_inputs) = 'object'
        AND calculation_results IS NOT NULL
        AND jsonb_typeof(calculation_results) = 'object'
        AND NULLIF(btrim(macro_policy_version), '') IS NOT NULL
        AND protein_share_percent IS NOT NULL
        AND carbohydrate_share_percent IS NOT NULL
        AND fat_share_percent IS NOT NULL
      )
    ),
  ADD CONSTRAINT health_goals_macro_split_check CHECK (
    (protein_share_percent IS NULL AND carbohydrate_share_percent IS NULL AND fat_share_percent IS NULL)
    OR (
      protein_share_percent IS NOT NULL
      AND carbohydrate_share_percent IS NOT NULL
      AND fat_share_percent IS NOT NULL
      AND protein_share_percent BETWEEN 0 AND 100
      AND carbohydrate_share_percent BETWEEN 0 AND 100
      AND fat_share_percent BETWEEN 0 AND 100
      AND protein_share_percent + carbohydrate_share_percent + fat_share_percent = 100
    )
  );

CREATE INDEX health_goals_user_active_start_idx
  ON public.health_goals (user_id, start_date DESC, goal_id DESC)
  WHERE retired_at IS NULL;

CREATE UNIQUE INDEX health_goals_user_creation_idempotency_key_idx
  ON public.health_goals (user_id, creation_idempotency_key)
  WHERE creation_idempotency_key IS NOT NULL;

COMMENT ON COLUMN public.health_goals.goal_source IS
  'MANUAL is a user-configured goal; ESTIMATED stores an explicitly accepted calculation.';
COMMENT ON COLUMN public.health_goals.calculation_inputs IS
  'Minimal, reproducible calculation inputs; never store credentials or unnecessary profile data here.';
COMMENT ON COLUMN public.health_goals.calculation_results IS
  'Calculation outputs and assumptions, including REE/TDEE/target values when applicable.';
COMMENT ON COLUMN public.health_goals.creation_idempotency_key IS
  'Optional client operation key, scoped to the user, prevents replay from appending a duplicate goal.';
COMMENT ON COLUMN public.health_goals.protein_share_percent IS
  'Accepted protein share of estimated daily energy; default macro policy uses 20/50/30.';
COMMENT ON COLUMN public.health_goals.carbohydrate_share_percent IS
  'Accepted carbohydrate share of estimated daily energy; default macro policy uses 20/50/30.';
COMMENT ON COLUMN public.health_goals.fat_share_percent IS
  'Accepted fat share of estimated daily energy; default macro policy uses 20/50/30.';
COMMENT ON COLUMN public.health_goals.retired_at IS
  'Retirement timestamp. Goal history is retained; application updates must retire and append instead of deleting.';

-- Historical rows have no trustworthy creation timestamp separate from the
-- entered measurement timestamp. Keep them explicitly LEGACY with a NULL
-- saved-at timestamp so they do not falsely reset a new weekly check-in.
ALTER TABLE public.body_metrics
  ADD COLUMN entry_source TEXT,
  ADD COLUMN created_at TIMESTAMPTZ,
  ADD COLUMN checkin_due_date DATE;

UPDATE public.body_metrics SET entry_source = 'LEGACY';

ALTER TABLE public.body_metrics
  ALTER COLUMN entry_source SET DEFAULT 'MANUAL',
  ALTER COLUMN entry_source SET NOT NULL,
  ALTER COLUMN created_at SET DEFAULT now(),
  ADD CONSTRAINT body_metrics_entry_source_check
    CHECK (entry_source IN ('LEGACY', 'MANUAL', 'ONBOARDING_BASELINE', 'WEEKLY_CHECKIN')),
  ADD CONSTRAINT body_metrics_created_at_source_check
    CHECK (entry_source = 'LEGACY' OR created_at IS NOT NULL),
  ADD CONSTRAINT body_metrics_checkin_due_date_check
    CHECK (
      (entry_source = 'WEEKLY_CHECKIN' AND checkin_due_date IS NOT NULL)
      OR (entry_source <> 'WEEKLY_CHECKIN' AND checkin_due_date IS NULL)
    );

CREATE UNIQUE INDEX body_metrics_one_onboarding_baseline_idx
  ON public.body_metrics (user_id)
  WHERE entry_source = 'ONBOARDING_BASELINE';

CREATE UNIQUE INDEX body_metrics_one_checkin_per_due_period_idx
  ON public.body_metrics (user_id, checkin_due_date)
  WHERE entry_source = 'WEEKLY_CHECKIN';

CREATE INDEX body_metrics_user_saved_at_idx
  ON public.body_metrics (user_id, created_at DESC)
  WHERE entry_source IN ('MANUAL', 'ONBOARDING_BASELINE', 'WEEKLY_CHECKIN');

COMMENT ON COLUMN public.body_metrics.recorded_at IS
  'When the measurement was taken; this may be backdated and does not determine check-in scheduling.';
COMMENT ON COLUMN public.body_metrics.created_at IS
  'When a new measurement was saved. New MANUAL, ONBOARDING_BASELINE, and WEEKLY_CHECKIN rows use this timestamp to determine the next due date; editing or deleting an old row does not reset it.';
COMMENT ON COLUMN public.body_metrics.entry_source IS
  'LEGACY rows predate source tracking; new API-created measurements default to MANUAL.';
COMMENT ON COLUMN public.body_metrics.checkin_due_date IS
  'Saved account-local due date for a WEEKLY_CHECKIN; unique per user so concurrent requests cannot create two measurements for one due period.';

-- A single initial completion row per relational user is the durable receipt
-- for a cross-store onboarding operation. The Mongo assessment remains the
-- assessment authority. The caller must reuse the same key on retry and compare
-- payload_sha256 before returning the recorded PostgreSQL result.
CREATE TABLE public.health_onboarding_completions (
  completion_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL UNIQUE REFERENCES public.users(user_id) ON DELETE CASCADE,
  idempotency_key UUID NOT NULL,
  payload_sha256 VARCHAR(64) NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  assessment_version TEXT NOT NULL CHECK (btrim(assessment_version) <> ''),
  baseline_metric_id BIGINT NOT NULL UNIQUE
    REFERENCES public.body_metrics(metric_id) ON DELETE RESTRICT,
  estimated_goal_id BIGINT UNIQUE
    REFERENCES public.health_goals(goal_id) ON DELETE RESTRICT,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT health_onboarding_completions_user_key_key UNIQUE (user_id, idempotency_key)
);

CREATE TABLE public.weight_checkin_requests (
  request_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  idempotency_key UUID NOT NULL,
  payload_sha256 VARCHAR(64) NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  action TEXT NOT NULL CHECK (action IN ('CHECK_IN', 'SKIP')),
  timezone_name TEXT NOT NULL CHECK (btrim(timezone_name) <> ''),
  request_local_date DATE NOT NULL,
  due_period_date DATE,
  body_metric_id BIGINT REFERENCES public.body_metrics(metric_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT weight_checkin_requests_action_shape_check CHECK (
    (action = 'CHECK_IN' AND due_period_date IS NOT NULL AND body_metric_id IS NOT NULL)
    OR (action = 'SKIP' AND due_period_date IS NULL AND body_metric_id IS NULL)
  ),
  CONSTRAINT weight_checkin_requests_user_key_key UNIQUE (user_id, idempotency_key)
);

-- The scheduled due date identifies a weekly period. A separate unique index
-- on body_metrics also protects the actual measurement row. The application
-- must take a per-user transaction lock, re-read due state, then insert both
-- rows in one transaction; the constraints are the final race-condition guard.
CREATE UNIQUE INDEX weight_checkin_requests_one_checkin_per_due_period_idx
  ON public.weight_checkin_requests (user_id, due_period_date)
  WHERE action = 'CHECK_IN';

-- A skip is effective only for request_local_date in the stored account
-- timezone. On the next local calendar day the check-in is visible again.
-- This row contains no measurement and must never create a body_metrics row.
CREATE UNIQUE INDEX weight_checkin_requests_one_skip_per_local_day_idx
  ON public.weight_checkin_requests (user_id, request_local_date)
  WHERE action = 'SKIP';

CREATE INDEX weight_checkin_requests_user_created_idx
  ON public.weight_checkin_requests (user_id, created_at DESC);

COMMENT ON TABLE public.health_onboarding_completions IS
  'Idempotency receipt for the initial cross-database onboarding completion; stores only a payload digest and relational result references.';
COMMENT ON TABLE public.weight_checkin_requests IS
  'Idempotency and due-period ledger for weight check-ins and one-local-day skips. Account IANA timezone is read from MongoDB settings and snapshotted here.';

-- Retired goals must no longer drive the existing nutrient-alert trigger.
-- This is a forward replacement in migration 010; migration 007 stays intact.
CREATE OR REPLACE FUNCTION public.recalculate_nutrient_alerts_for_day(
  p_user_id BIGINT,
  p_calculated_for DATE
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  goal_row public.health_goals%ROWTYPE;
  trend_row public.vw_rolling_5day%ROWTYPE;
  nutrient_row RECORD;
BEGIN
  IF p_user_id IS NULL OR p_calculated_for IS NULL THEN
    RETURN;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_calculated_for::text, 0));

  SELECT * INTO trend_row
  FROM public.vw_rolling_5day
  WHERE user_id = p_user_id AND day = p_calculated_for;

  IF NOT FOUND OR trend_row.days_in_window < 5 THEN
    UPDATE public.nutrient_alerts
    SET status = 'RESOLVED'
    WHERE user_id = p_user_id AND window_days = 5 AND calculated_for = p_calculated_for AND status IN ('ACTIVE', 'ACKNOWLEDGED');
    RETURN;
  END IF;

  SELECT * INTO goal_row
  FROM public.health_goals
  WHERE user_id = p_user_id
    AND start_date <= p_calculated_for
    AND (end_date IS NULL OR end_date >= p_calculated_for)
    AND retired_at IS NULL
  ORDER BY start_date DESC, goal_id DESC
  LIMIT 1;

  IF NOT FOUND THEN
    UPDATE public.nutrient_alerts
    SET status = 'RESOLVED'
    WHERE user_id = p_user_id AND window_days = 5 AND calculated_for = p_calculated_for AND status IN ('ACTIVE', 'ACKNOWLEDGED');
    RETURN;
  END IF;

  FOR nutrient_row IN
    SELECT nutrient_values.nutrient, nutrient_values.average_value, nutrient_values.target_value
    FROM (VALUES
      ('CALORIES'::text, trend_row.calories_5day_avg, goal_row.daily_calories),
      ('PROTEIN'::text, trend_row.protein_g_5day_avg, goal_row.protein_g),
      ('CARBS'::text, trend_row.carbs_g_5day_avg, goal_row.carbs_g),
      ('FAT'::text, trend_row.fat_g_5day_avg, goal_row.fat_g),
      ('FIBER'::text, trend_row.fiber_g_5day_avg, goal_row.fiber_g)
    ) AS nutrient_values(nutrient, average_value, target_value)
  LOOP
    IF nutrient_row.target_value IS NULL
      OR nutrient_row.average_value IS NULL
      OR nutrient_row.average_value = nutrient_row.target_value THEN
      UPDATE public.nutrient_alerts
      SET status = 'RESOLVED'
      WHERE user_id = p_user_id
        AND nutrient = nutrient_row.nutrient
        AND window_days = 5
        AND calculated_for = p_calculated_for
        AND status IN ('ACTIVE', 'ACKNOWLEDGED');
      CONTINUE;
    END IF;

    UPDATE public.nutrient_alerts
    SET avg_value = round(nutrient_row.average_value, 2),
        target_value = nutrient_row.target_value,
        severity = CASE WHEN nutrient_row.average_value < nutrient_row.target_value THEN 'LOW' ELSE 'HIGH' END
    WHERE user_id = p_user_id
      AND nutrient = nutrient_row.nutrient
      AND window_days = 5
      AND calculated_for = p_calculated_for
      AND status IN ('ACTIVE', 'ACKNOWLEDGED');

    IF NOT FOUND THEN
      INSERT INTO public.nutrient_alerts (
        user_id, nutrient, window_days, avg_value, target_value, severity, calculated_for
      ) VALUES (
        p_user_id,
        nutrient_row.nutrient,
        5,
        round(nutrient_row.average_value, 2),
        nutrient_row.target_value,
        CASE WHEN nutrient_row.average_value < nutrient_row.target_value THEN 'LOW' ELSE 'HIGH' END,
        p_calculated_for
      );
    END IF;
  END LOOP;
END;
$$;
