BEGIN;

ALTER TABLE public.invoices
  DROP CONSTRAINT invoices_snapshot_amounts_consistent,
  ADD CONSTRAINT invoices_snapshot_amounts_consistent CHECK (
    (unit_price_amount IS NULL AND subtotal_amount IS NULL)
    OR (
      unit_price_amount IS NOT NULL
      AND subtotal_amount IS NOT NULL
      AND quantity IS NOT NULL
      AND discount_amount IS NOT NULL
      AND unit_price_amount * quantity = subtotal_amount
      AND subtotal_amount - discount_amount + COALESCE(transfer_code, 0) = amount_due
    )
  ) NOT VALID;

COMMIT;
