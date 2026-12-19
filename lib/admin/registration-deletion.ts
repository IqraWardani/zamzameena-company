export const ADMIN_DELETED_REGISTRATION_REASON =
  "Registrasi unpaid dihapus oleh admin dari dashboard peserta";

export type RegistrationDeletionInvoice = {
  id: string;
  status: string;
  amountDue: string;
  transferCode: number | null;
  payments: Array<{ id: string; status: string }>;
};

export type RegistrationDeletionRecord = {
  id: string;
  eventId: string;
  registrationNumber: string;
  participantProfileId: string;
  status: string;
  ticketPrice: string;
  invoices: RegistrationDeletionInvoice[];
  hasPaymentProof: boolean;
  hasCheckIn: boolean;
  hasInvitationCollection: boolean;
  hasTicket: boolean;
  hasSalesCommission: boolean;
};

export type RegistrationDeletionAudit = {
  actorAdminUserId: string;
  eventId: string;
  registrationId: string;
  registrationNumber: string;
  invoiceIds: string[];
};

export interface RegistrationDeletionTransaction {
  lockRegistration(registrationId: string): Promise<void>;
  findRegistration(registrationId: string): Promise<RegistrationDeletionRecord | null>;
  getTimestamp(): Promise<Date>;
  cancelRegistration(input: {
    registrationId: string;
    cancelledAt: Date;
    cancellationReason: string;
  }): Promise<void>;
  voidInvoice(input: { invoiceId: string; voidedAt: Date; voidReason: string }): Promise<void>;
  voidTransferCodeUsage(invoiceId: string, transferCode: number): Promise<void>;
  deactivateInvitationCodes(registrationId: string): Promise<void>;
  recordAudit(input: RegistrationDeletionAudit): Promise<void>;
}

export interface RegistrationDeletionDatabase {
  findRegistrationEventId(registrationId: string): Promise<string | null>;
  isAdminAuthorized(adminUserId: string, eventId: string): Promise<boolean>;
  transaction<T>(
    work: (transaction: RegistrationDeletionTransaction) => Promise<T>,
  ): Promise<T>;
}

export type RegistrationDeletionResult =
  | "deleted"
  | "not_found"
  | "forbidden"
  | "ineligible";

export function isRegistrationDeletionEligible(
  registration: RegistrationDeletionRecord,
): boolean {
  return (
    registration.status === "pending_payment" &&
    Number(registration.ticketPrice) > 0 &&
    registration.invoices.every((invoice) =>
      invoice.status === "pending" &&
      Number(invoice.amountDue) > 0 &&
      invoice.payments.length === 0,
    ) &&
    !registration.hasPaymentProof &&
    !registration.hasCheckIn &&
    !registration.hasInvitationCollection &&
    !registration.hasTicket &&
    !registration.hasSalesCommission
  );
}

export async function softDeleteUnpaidRegistration(
  database: RegistrationDeletionDatabase,
  input: { registrationId: string; actorAdminUserId: string },
): Promise<RegistrationDeletionResult> {
  const eventId = await database.findRegistrationEventId(input.registrationId);
  if (!eventId) return "not_found";
  if (!await database.isAdminAuthorized(input.actorAdminUserId, eventId)) {
    return "forbidden";
  }

  return database.transaction(async (transaction) => {
    await transaction.lockRegistration(input.registrationId);
    const registration = await transaction.findRegistration(input.registrationId);
    if (!registration) return "not_found";
    if (registration.eventId !== eventId) return "not_found";
    if (!isRegistrationDeletionEligible(registration)) return "ineligible";

    const now = await transaction.getTimestamp();
    await transaction.cancelRegistration({
      registrationId: registration.id,
      cancelledAt: now,
      cancellationReason: ADMIN_DELETED_REGISTRATION_REASON,
    });

    for (const invoice of registration.invoices) {
      await transaction.voidInvoice({
        invoiceId: invoice.id,
        voidedAt: now,
        voidReason: ADMIN_DELETED_REGISTRATION_REASON,
      });
      if (invoice.transferCode !== null) {
        await transaction.voidTransferCodeUsage(invoice.id, invoice.transferCode);
      }
    }

    await transaction.deactivateInvitationCodes(registration.id);
    await transaction.recordAudit({
      actorAdminUserId: input.actorAdminUserId,
      eventId: registration.eventId,
      registrationId: registration.id,
      registrationNumber: registration.registrationNumber,
      invoiceIds: registration.invoices.map((invoice) => invoice.id),
    });
    return "deleted";
  });
}
