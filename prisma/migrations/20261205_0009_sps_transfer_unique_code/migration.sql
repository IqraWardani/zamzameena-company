BEGIN;

ALTER TABLE public.invoices
  ADD COLUMN transfer_code smallint;

ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_transfer_code_range_check
  CHECK (transfer_code IS NULL OR transfer_code BETWEEN 1 AND 999);

CREATE UNIQUE INDEX invoices_transfer_code_unique
  ON public.invoices (transfer_code);

COMMIT;
