BEGIN;

DO $$
DECLARE
  missing_table text;
BEGIN
  SELECT expected.name INTO missing_table
  FROM unnest(ARRAY[
    'events',
    'event_staff_assignments',
    'event_key_visuals',
    'payments',
    'sales_commissions',
    'private_documents',
    'invitation_collections',
    'check_ins'
  ]) AS expected(name)
  WHERE to_regclass('public.' || expected.name) IS NULL
  LIMIT 1;

  IF missing_table IS NOT NULL THEN
    RAISE EXCEPTION 'Event split migration requires the existing Event table: %', missing_table;
  END IF;
END
$$;

ALTER TABLE events
  DROP CONSTRAINT IF EXISTS events_created_by_admin_user_id_fkey;
ALTER TABLE event_staff_assignments
  DROP CONSTRAINT IF EXISTS event_staff_assignments_admin_user_id_fkey,
  DROP CONSTRAINT IF EXISTS event_staff_assignments_assigned_by_admin_user_id_fkey;
ALTER TABLE event_key_visuals
  DROP CONSTRAINT IF EXISTS event_key_visuals_uploaded_by_admin_user_id_fkey;
ALTER TABLE payments
  DROP CONSTRAINT IF EXISTS payments_reviewed_by_admin_user_id_fkey;
ALTER TABLE sales_commissions
  DROP CONSTRAINT IF EXISTS sales_commissions_created_by_admin_user_id_fkey;
ALTER TABLE private_documents
  DROP CONSTRAINT IF EXISTS private_documents_uploaded_by_admin_user_id_fkey;
ALTER TABLE invitation_collections
  DROP CONSTRAINT IF EXISTS invitation_collections_collected_by_admin_user_id_fkey;
ALTER TABLE check_ins
  DROP CONSTRAINT IF EXISTS check_ins_checked_in_by_admin_user_id_fkey;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint AS constraint_row
    WHERE constraint_row.contype = 'f'
      AND constraint_row.confrelid = to_regclass('public.admin_users')
      AND constraint_row.conrelid IN (
        to_regclass('public.events'),
        to_regclass('public.event_staff_assignments'),
        to_regclass('public.event_key_visuals'),
        to_regclass('public.payments'),
        to_regclass('public.sales_commissions'),
        to_regclass('public.private_documents'),
        to_regclass('public.invitation_collections'),
        to_regclass('public.check_ins')
      )
  ) THEN
    RAISE EXCEPTION 'Event runtime tables still have foreign keys to admin_users; inspect the Event clone before retrying.';
  END IF;
END
$$;

CREATE TABLE event_audit_logs (
  id bigserial PRIMARY KEY,
  actor_admin_user_id uuid,
  event_id uuid,
  action varchar(120) NOT NULL,
  entity_type varchar(80) NOT NULL,
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}',
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
