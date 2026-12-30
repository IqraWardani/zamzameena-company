BEGIN;

ALTER TABLE public.admin_users
  ADD COLUMN "last_active_at" TIMESTAMPTZ(6);

CREATE TABLE public.admin_presence_sessions (
    "admin_user_id" UUID NOT NULL,
    "session_hash" VARCHAR(64) NOT NULL,
    "last_heartbeat_at" TIMESTAMPTZ(6) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_presence_sessions_pkey"
      PRIMARY KEY ("admin_user_id", "session_hash"),
    CONSTRAINT "admin_presence_sessions_session_hash_check"
      CHECK ("session_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "admin_presence_sessions_expiry_check"
      CHECK ("expires_at" > "last_heartbeat_at"),
    CONSTRAINT "admin_presence_sessions_admin_user_id_fkey"
      FOREIGN KEY ("admin_user_id")
      REFERENCES public.admin_users("id")
      ON DELETE CASCADE
      ON UPDATE CASCADE
);

CREATE INDEX "admin_presence_sessions_expires_at_idx"
  ON public.admin_presence_sessions("expires_at");

CREATE INDEX "admin_presence_sessions_admin_expires_idx"
  ON public.admin_presence_sessions("admin_user_id", "expires_at");

COMMIT;
