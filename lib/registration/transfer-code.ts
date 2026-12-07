import "server-only";

import { Prisma } from "@prisma/client";
import type { InvoiceStatus } from "@prisma/client";

const TRANSFER_CODE_ADVISORY_LOCK_KEY = "zas:sps27:transfer-code";

export async function getDatabaseTimestamp(
  transaction: Prisma.TransactionClient,
): Promise<Date> {
  const [result] = await transaction.$queryRaw<{ now: Date }[]>(
    Prisma.sql`SELECT statement_timestamp() AS now`,
  );
  if (!result) throw new Error("PostgreSQL did not return its current timestamp.");
  return result.now;
}

export async function allocateSpsTransferCode(
  transaction: Prisma.TransactionClient,
): Promise<number | null> {
  await transaction.$executeRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${TRANSFER_CODE_ADVISORY_LOCK_KEY}, 0))`,
  );

  const [neverUsed] = await transaction.$queryRaw<{ code: number }[]>(
    Prisma.sql`
      SELECT candidate.code AS code
      FROM generate_series(1, 999) AS candidate(code)
      WHERE NOT EXISTS (
        SELECT 1
        FROM invoice_transfer_code_usages AS allocation
        WHERE allocation.transfer_code = candidate.code
      )
      ORDER BY candidate.code
      LIMIT 1
    `,
  );
  if (neverUsed) return neverUsed.code;

  await transaction.$executeRaw(
    Prisma.sql`
      UPDATE invoice_transfer_code_usages AS allocation
      SET status = 'paid',
          payment_verified_at = invoice.paid_at,
          reusable_at = invoice.paid_at + INTERVAL '336 hours',
          released_at = statement_timestamp()
      FROM invoices AS invoice
      WHERE allocation.invoice_id = invoice.id
        AND allocation.released_at IS NULL
        AND invoice.status = 'paid'
        AND invoice.paid_at IS NOT NULL
        AND allocation.payment_verified_at = invoice.paid_at
        AND allocation.reusable_at <= statement_timestamp()
        AND invoice.paid_at + INTERVAL '336 hours' <= statement_timestamp()
    `,
  );

  const [reusable] = await transaction.$queryRaw<{ code: number }[]>(
    Prisma.sql`
      SELECT candidate.code AS code
      FROM generate_series(1, 999) AS candidate(code)
      WHERE EXISTS (
        SELECT 1
        FROM invoice_transfer_code_usages AS allocation
        WHERE allocation.transfer_code = candidate.code
      )
        AND NOT EXISTS (
          SELECT 1
          FROM invoice_transfer_code_usages AS allocation
          WHERE allocation.transfer_code = candidate.code
            AND allocation.released_at IS NULL
        )
      ORDER BY (
        SELECT MIN(allocation.reusable_at)
        FROM invoice_transfer_code_usages AS allocation
        WHERE allocation.transfer_code = candidate.code
          AND allocation.released_at IS NOT NULL
      ) ASC NULLS LAST, candidate.code
      LIMIT 1
    `,
  );
  return reusable?.code ?? null;
}

export async function createInvoiceTransferCodeUsage(
  transaction: Prisma.TransactionClient,
  input: {
    invoiceId: string;
    transferCode: number;
    allocatedAt: Date;
  },
): Promise<void> {
  await transaction.invoiceTransferCodeUsage.create({
    data: {
      invoiceId: input.invoiceId,
      transferCode: input.transferCode,
      status: "pending",
      allocatedAt: input.allocatedAt,
    },
    select: { id: true },
  });
}

export async function updateInvoiceTransferCodeUsage(
  transaction: Prisma.TransactionClient,
  input: {
    invoiceId: string;
    transferCode: number;
    status: InvoiceStatus;
    paymentVerifiedAt?: Date | null;
  },
): Promise<void> {
  const paymentVerifiedAt = input.status === "paid"
    ? input.paymentVerifiedAt ?? null
    : null;
  if (input.status === "paid" && paymentVerifiedAt === null) {
    throw new Error("A paid transfer-code usage must have a verification time.");
  }

  const updatedRows = await transaction.$executeRaw(
    Prisma.sql`
      UPDATE invoice_transfer_code_usages
      SET status = ${input.status}::public.invoice_status,
          payment_verified_at = ${paymentVerifiedAt},
          reusable_at = CASE
            WHEN ${paymentVerifiedAt}::timestamptz IS NULL THEN NULL
            ELSE ${paymentVerifiedAt}::timestamptz + INTERVAL '336 hours'
          END
      WHERE invoice_id = ${input.invoiceId}::uuid
        AND transfer_code = ${input.transferCode}
        AND released_at IS NULL
    `,
  );
  if (updatedRows !== 1) {
    throw new Error("The invoice transfer-code usage could not be updated.");
  }
}
