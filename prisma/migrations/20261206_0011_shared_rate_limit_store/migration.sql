BEGIN;

CREATE TABLE public.rate_limit_entries (
  key varchar(64) PRIMARY KEY,
  count integer NOT NULL DEFAULT 0,
  pending_count integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  blocked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT rate_limit_entries_nonnegative_counts_check
    CHECK (count >= 0 AND pending_count >= 0),
  CONSTRAINT rate_limit_entries_expiry_after_start_check
    CHECK (expires_at > window_started_at)
);

CREATE INDEX rate_limit_entries_expires_at_idx
  ON public.rate_limit_entries (expires_at);

COMMIT;
