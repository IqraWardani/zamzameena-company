-- LOCAL CMS-TEST ONLY.
-- Preparation SQL; not a Prisma migration and never executed by the launcher.
-- Run only after separately verifying the CMS-Test stack and receiving approval.
-- This file does not alter legacy audit_logs, notification_deliveries, passwords, or roles.

BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.admin_users') IS NULL THEN
    RAISE EXCEPTION 'CMS-Test preflight failed: public.admin_users is missing.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'admin_users'
      AND column_name = 'auth_user_id'
      AND udt_name <> 'uuid'
  ) THEN
    RAISE EXCEPTION 'CMS-Test preflight failed: admin_users.auth_user_id is not UUID.';
  END IF;
END;
$preflight$;

ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS auth_user_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS admin_users_auth_user_id_unique
  ON public.admin_users (auth_user_id);

CREATE TABLE IF NOT EXISTS public.cms_audit_logs (
  id BIGSERIAL NOT NULL,
  actor_admin_user_id UUID,
  event_id UUID,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}',
  user_agent TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT cms_audit_logs_pkey PRIMARY KEY (id),
  CONSTRAINT cms_audit_logs_actor_admin_user_id_fkey
    FOREIGN KEY (actor_admin_user_id)
    REFERENCES public.admin_users (id)
    ON DELETE SET NULL
    ON UPDATE CASCADE
);

DO $postflight$
DECLARE
  expected_column_count INTEGER := 9;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'admin_users'
      AND column_name = 'auth_user_id'
      AND udt_name = 'uuid'
      AND is_nullable = 'YES'
  ) THEN
    RAISE EXCEPTION 'CMS-Test postflight failed: auth_user_id does not match Prisma.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class idx ON idx.oid = i.indexrelid
    WHERE i.indrelid = 'public.admin_users'::regclass
      AND idx.relname = 'admin_users_auth_user_id_unique'
      AND i.indisunique
      AND i.indnkeyatts = 1
      AND i.indpred IS NULL
      AND pg_get_indexdef(i.indexrelid) ~ '\(auth_user_id\)'
  ) THEN
    RAISE EXCEPTION 'CMS-Test postflight failed: auth_user_id unique index is missing or incompatible.';
  END IF;

  IF (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'cms_audit_logs'
  ) <> expected_column_count THEN
    RAISE EXCEPTION 'CMS-Test postflight failed: cms_audit_logs column count differs from Prisma.';
  END IF;

  IF EXISTS (
    WITH expected(column_name, data_type, is_nullable, max_length) AS (
      VALUES
        ('id', 'bigint', 'NO', NULL::INTEGER),
        ('actor_admin_user_id', 'uuid', 'YES', NULL::INTEGER),
        ('event_id', 'uuid', 'YES', NULL::INTEGER),
        ('action', 'character varying', 'NO', 120),
        ('entity_type', 'character varying', 'NO', 80),
        ('entity_id', 'uuid', 'YES', NULL::INTEGER),
        ('metadata', 'jsonb', 'NO', NULL::INTEGER),
        ('user_agent', 'text', 'YES', NULL::INTEGER),
        ('created_at', 'timestamp with time zone', 'NO', NULL::INTEGER)
    )
    SELECT 1
    FROM expected e
    LEFT JOIN information_schema.columns c
      ON c.table_schema = 'public'
     AND c.table_name = 'cms_audit_logs'
     AND c.column_name = e.column_name
    WHERE c.column_name IS NULL
       OR c.data_type <> e.data_type
       OR c.is_nullable <> e.is_nullable
       OR (e.max_length IS NOT NULL AND c.character_maximum_length <> e.max_length)
  ) THEN
    RAISE EXCEPTION 'CMS-Test postflight failed: cms_audit_logs columns differ from Prisma.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'cms_audit_logs'
      AND column_name = 'id'
      AND column_default LIKE 'nextval(%'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'cms_audit_logs'
      AND column_name = 'metadata'
      AND column_default LIKE '%{}%jsonb%'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'cms_audit_logs'
      AND column_name = 'created_at'
      AND column_default ILIKE '%CURRENT_TIMESTAMP%'
  ) THEN
    RAISE EXCEPTION 'CMS-Test postflight failed: cms_audit_logs defaults differ from Prisma.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.cms_audit_logs'::regclass
      AND contype = 'p'
      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (id)'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.cms_audit_logs'::regclass
      AND contype = 'f'
      AND pg_get_constraintdef(oid) ILIKE
        '%FOREIGN KEY (actor_admin_user_id)%REFERENCES%admin_users(id)%ON UPDATE CASCADE%ON DELETE SET NULL%'
  ) THEN
    RAISE EXCEPTION 'CMS-Test postflight failed: cms_audit_logs constraints differ from Prisma.';
  END IF;
END;
$postflight$;

COMMIT;
