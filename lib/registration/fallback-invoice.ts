import { Prisma } from "@prisma/client";

const SPS_2027_EVENT_SLUG = "synergy-preneur-summit-2027";

export type FallbackInvoiceData = {
  invoiceNumber: string;
  registrationId: string;
  unitPriceAmount: string;
  quantity: 1;
  currency: string;
  subtotalAmount: string;
  discountAmount: string;
  amountDue: string;
  transferCode: number | null;
};

export interface FallbackInvoiceTransaction<TInvoice extends { id: string }> {
  allocateTransferCode(): Promise<number | null>;
  createInvoice(data: FallbackInvoiceData): Promise<TInvoice>;
  createInvoiceTransferCodeUsage(input: {
    invoiceId: string;
    transferCode: number;
    allocatedAt: Date;
  }): Promise<void>;
}

export type FallbackInvoiceResult<TInvoice> =
  | {
      kind: "created";
      invoice: TInvoice;
      amountDue: string;
      transferCode: number | null;
    }
  | { kind: "transfer_code_unavailable" };

export async function createFallbackInvoice<TInvoice extends { id: string }>(
  transaction: FallbackInvoiceTransaction<TInvoice>,
  input: {
    eventSlug: string;
    invoiceNumber: string;
    registrationId: string;
    unitPriceAmount: string;
    currency: string;
    getDatabaseTimestamp(): Promise<Date>;
  },
): Promise<FallbackInvoiceResult<TInvoice>> {
  const unitPriceAmount = new Prisma.Decimal(input.unitPriceAmount);
  const transferCodeRequired =
    input.eventSlug === SPS_2027_EVENT_SLUG && unitPriceAmount.greaterThan(0);
  const transferCode = transferCodeRequired
    ? await transaction.allocateTransferCode()
    : null;
  if (transferCodeRequired && transferCode === null) {
    return { kind: "transfer_code_unavailable" };
  }

  const subtotalAmount = unitPriceAmount.toFixed(2);
  const discountAmount = "0.00";
  const amountDue = unitPriceAmount.add(transferCode ?? 0).toFixed(2);
  const allocatedAt = transferCode === null
    ? null
    : await input.getDatabaseTimestamp();
  const invoice = await transaction.createInvoice({
    invoiceNumber: input.invoiceNumber,
    registrationId: input.registrationId,
    unitPriceAmount: subtotalAmount,
    quantity: 1,
    currency: input.currency,
    subtotalAmount,
    discountAmount,
    amountDue,
    transferCode,
  });

  if (transferCode !== null && allocatedAt !== null) {
    await transaction.createInvoiceTransferCodeUsage({
      invoiceId: invoice.id,
      transferCode,
      allocatedAt,
    });
  }

  return { kind: "created", invoice, amountDue, transferCode };
}
