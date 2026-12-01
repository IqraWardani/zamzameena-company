ALTER TYPE sales_member_position ADD VALUE IF NOT EXISTS 'marketing';

BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.sales_member_code_mkt_seq
  AS bigint INCREMENT BY 1 MINVALUE 1 START WITH 1 NO CYCLE;

SELECT setval(
  'public.sales_member_code_mkt_seq'::regclass,
  GREATEST(COALESCE(MAX(substring(upper(member_code) FROM '^MKT-([0-9]{3,})$')::bigint), 1), 1),
  COALESCE(MAX(substring(upper(member_code) FROM '^MKT-([0-9]{3,})$')::bigint), 0) >= 1
)
FROM public.sales_persons
WHERE upper(member_code) ~ '^MKT-[0-9]{3,}$';

CREATE OR REPLACE FUNCTION public.allocate_sales_referral_code(
  p_event_id uuid,
  p_position sales_member_position
)
RETURNS varchar(40)
LANGUAGE plpgsql
AS $$
DECLARE
  event_code_value varchar(12);
  prefix_value varchar(3);
  sequence_value integer;
  referral_code_value varchar(40);
  inserted_rows integer;
BEGIN
  SELECT event_code INTO event_code_value
  FROM public.events
  WHERE id = p_event_id
  FOR UPDATE;

  IF event_code_value IS NULL THEN
    RAISE EXCEPTION 'Set a stable event code before adding sales members.';
  END IF;

  prefix_value := CASE p_position
    WHEN 'director' THEN 'DIR'
    WHEN 'arm' THEN 'ARM'
    WHEN 'marketing' THEN 'MKT'
    WHEN 'branch_manager' THEN 'KCB'
    WHEN 'sales' THEN 'SLS'
  END;

  IF prefix_value IS NULL THEN
    RAISE EXCEPTION 'Unsupported sales member position.';
  END IF;

  LOOP
    INSERT INTO public.sales_referral_sequences (event_id, position, last_value)
    VALUES (p_event_id, p_position, 1)
    ON CONFLICT (event_id, position)
    DO UPDATE SET last_value = public.sales_referral_sequences.last_value + 1
    RETURNING last_value INTO sequence_value;

    referral_code_value := prefix_value || '-' || event_code_value || '-' ||
      lpad(sequence_value::text, 3, '0');

    INSERT INTO public.sales_referral_codes (
      event_id, position, sequence_number, referral_code
    ) VALUES (
      p_event_id, p_position, sequence_value, referral_code_value
    ) ON CONFLICT DO NOTHING;

    GET DIAGNOSTICS inserted_rows = ROW_COUNT;
    EXIT WHEN inserted_rows = 1;
  END LOOP;

  RETURN referral_code_value;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_sales_member_hierarchy()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_position sales_member_position;
  parent_status sales_member_status;
  active_count integer;
  required_parent_position sales_member_position;
  max_reports integer;
BEGIN
  PERFORM 1 FROM public.events WHERE id = NEW.event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sales member event does not exist.';
  END IF;

  IF NEW.position = 'director' THEN
    IF NEW.supervisor_member_id IS NOT NULL THEN
      RAISE EXCEPTION 'A Marketing Director cannot have a sales-member supervisor.';
    END IF;
    SELECT count(*) INTO active_count
      FROM public.sales_members
      WHERE event_id = NEW.event_id
        AND position = 'director'
        AND status = 'active'
        AND (TG_OP = 'INSERT' OR id <> NEW.id);
    IF NEW.status = 'active' AND active_count >= 1 THEN
      RAISE EXCEPTION 'An event can have only one active Marketing Director.';
    END IF;
  ELSIF NEW.position = 'marketing' THEN
    IF NEW.supervisor_member_id IS NOT NULL THEN
      RAISE EXCEPTION 'Marketing cannot have a sales-member supervisor.';
    END IF;
    SELECT count(*) INTO active_count
      FROM public.sales_members
      WHERE event_id = NEW.event_id
        AND position = 'marketing'
        AND status = 'active'
        AND (TG_OP = 'INSERT' OR id <> NEW.id);
    IF NEW.status = 'active' AND active_count >= 5 THEN
      RAISE EXCEPTION 'An event can have at most five active Marketing members.';
    END IF;
  ELSIF NEW.position = 'arm' THEN
    IF NEW.supervisor_member_id IS NOT NULL THEN
      SELECT position, status INTO parent_position, parent_status
        FROM public.sales_members
        WHERE id = NEW.supervisor_member_id AND event_id = NEW.event_id;
      IF parent_position IS DISTINCT FROM 'director'::sales_member_position THEN
        RAISE EXCEPTION 'An ARM supervisor must be the event Marketing Director.';
      END IF;
      IF NEW.status = 'active' AND parent_status <> 'active' THEN
        RAISE EXCEPTION 'An active ARM with a supervisor requires an active Marketing Director.';
      END IF;
    END IF;

    SELECT count(*) INTO active_count
      FROM public.sales_members
      WHERE event_id = NEW.event_id
        AND position = 'arm'
        AND status = 'active'
        AND (TG_OP = 'INSERT' OR id <> NEW.id);
    IF NEW.status = 'active' AND active_count >= 5 THEN
      RAISE EXCEPTION 'An event can have at most five active ARMs.';
    END IF;
  ELSE
    IF NEW.supervisor_member_id IS NULL THEN
      RAISE EXCEPTION 'A sales member must have a direct supervisor.';
    END IF;
    SELECT position, status INTO parent_position, parent_status
      FROM public.sales_members
      WHERE id = NEW.supervisor_member_id AND event_id = NEW.event_id;
    required_parent_position := CASE NEW.position
      WHEN 'branch_manager' THEN 'arm'::sales_member_position
      WHEN 'sales' THEN 'branch_manager'::sales_member_position
      ELSE NULL
    END;
    IF parent_position IS DISTINCT FROM required_parent_position THEN
      RAISE EXCEPTION 'The selected supervisor has an invalid position.';
    END IF;
    IF NEW.status = 'active' AND parent_status <> 'active' THEN
      RAISE EXCEPTION 'An active sales member requires an active supervisor.';
    END IF;

    max_reports := CASE NEW.position WHEN 'branch_manager' THEN 5 ELSE 2 END;
    SELECT count(*) INTO active_count
      FROM public.sales_members
      WHERE supervisor_member_id = NEW.supervisor_member_id
        AND status = 'active'
        AND (TG_OP = 'INSERT' OR id <> NEW.id);
    IF NEW.status = 'active' AND active_count >= max_reports THEN
      RAISE EXCEPTION 'The selected supervisor has reached the position limit.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.position <> OLD.position AND EXISTS (
    SELECT 1 FROM public.sales_members WHERE supervisor_member_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Reassign or deactivate direct reports before changing this position.';
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;
