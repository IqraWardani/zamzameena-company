BEGIN;

CREATE TABLE public.invoice_transfer_code_usages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL UNIQUE
    REFERENCES public.invoices(id) ON DELETE RESTRICT,
  transfer_code smallint NOT NULL
    CHECK (transfer_code BETWEEN 1 AND 999),
  status public.invoice_status NOT NULL,
  allocated_at timestamptz NOT NULL,
  payment_verified_at timestamptz,
  reusable_at timestamptz,
  released_at timestamptz,
  CONSTRAINT invoice_transfer_code_usages_reusable_at_policy_check
    CHECK (
      reusable_at IS NULL
      OR (
        payment_verified_at IS NOT NULL
        AND reusable_at = payment_verified_at + INTERVAL '336 hours'
      )
    ),
  CONSTRAINT invoice_transfer_code_usages_release_after_eligibility_check
    CHECK (
      released_at IS NULL
      OR (reusable_at IS NOT NULL AND released_at >= reusable_at)
    ),
  CONSTRAINT invoice_transfer_code_usages_only_paid_release_check
    CHECK (released_at IS NULL OR status = 'paid')
);

INSERT INTO public.invoice_transfer_code_usages (
  invoice_id,
  transfer_code,
  status,
  allocated_at,
  payment_verified_at,
  reusable_at,
  released_at
)
SELECT
  invoice.id,
  invoice.transfer_code,
  invoice.status,
  invoice.issued_at,
  CASE WHEN invoice.status = 'paid' THEN invoice.paid_at ELSE NULL END,
  CASE
    WHEN invoice.status = 'paid' AND invoice.paid_at IS NOT NULL
      THEN invoice.paid_at + INTERVAL '336 hours'
    ELSE NULL
  END,
  CASE
    WHEN invoice.status = 'paid'
      AND invoice.paid_at IS NOT NULL
      AND invoice.paid_at + INTERVAL '336 hours' <= CURRENT_TIMESTAMP
      THEN CURRENT_TIMESTAMP
    ELSE NULL
  END
FROM public.invoices AS invoice
WHERE invoice.transfer_code IS NOT NULL;

CREATE UNIQUE INDEX invoice_transfer_code_usages_active_code_unique
  ON public.invoice_transfer_code_usages (transfer_code)
  WHERE released_at IS NULL;

CREATE INDEX invoice_transfer_code_usages_released_reusable_idx
  ON public.invoice_transfer_code_usages (released_at, reusable_at, transfer_code);

DROP INDEX public.invoices_transfer_code_unique;

COMMIT;
