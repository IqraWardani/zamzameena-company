import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  ADMIN_DELETED_REGISTRATION_REASON,
  isRegistrationDeletionEligible,
  softDeleteUnpaidRegistration,
  type RegistrationDeletionDatabase,
  type RegistrationDeletionRecord,
  type RegistrationDeletionTransaction,
} from "../lib/admin/registration-deletion";

type FakeState = {
  registration: RegistrationDeletionRecord;
  authorized: boolean;
  participantProfileExists: boolean;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  auditCount: number;
  invitationCodesActive: boolean;
  transferCodeStatus: string | null;
  failOnVoidInvoice: string | null;
};

function eligibleRegistration(
  overrides: Partial<RegistrationDeletionRecord> = {},
): RegistrationDeletionRecord {
  return {
    id: "registration-1",
    eventId: "event-1",
    registrationNumber: "ZAS-2027-0001",
    participantProfileId: "profile-1",
    status: "pending_payment",
    ticketPrice: "250000.00",
    invoices: [{
      id: "invoice-1",
      status: "pending",
      amountDue: "250042.00",
      transferCode: 42,
      payments: [],
    }],
    hasPaymentProof: false,
    hasCheckIn: false,
    hasInvitationCollection: false,
    hasTicket: false,
    hasSalesCommission: false,
    ...overrides,
  };
}

function createFakeDatabase(
  overrides: Partial<FakeState> = {},
): { database: RegistrationDeletionDatabase; state: FakeState } {
  const state: FakeState = {
    registration: eligibleRegistration(),
    authorized: true,
    participantProfileExists: true,
    cancelledAt: null,
    cancellationReason: null,
    auditCount: 0,
    invitationCodesActive: true,
    transferCodeStatus: "pending",
    failOnVoidInvoice: null,
    ...overrides,
  };

  const database: RegistrationDeletionDatabase = {
    findRegistrationEventId: async () => state.registration.eventId,
    isAdminAuthorized: async () => state.authorized,
    async transaction<T>(
      work: (transaction: RegistrationDeletionTransaction) => Promise<T>,
    ): Promise<T> {
      const staged = structuredClone(state);
      const transaction: RegistrationDeletionTransaction = {
        lockRegistration: async () => {},
        findRegistration: async () => structuredClone(staged.registration),
        getTimestamp: async () => new Date("2027-01-01T00:00:00.000Z"),
        cancelRegistration: async ({ cancelledAt, cancellationReason }) => {
          staged.registration.status = "cancelled";
          staged.cancelledAt = cancelledAt;
          staged.cancellationReason = cancellationReason;
        },
        voidInvoice: async ({ invoiceId }) => {
          if (staged.failOnVoidInvoice === invoiceId) {
            throw new Error("simulated transaction failure");
          }
          const invoice = staged.registration.invoices.find((item) => item.id === invoiceId);
          if (!invoice) throw new Error("invoice not found");
          invoice.status = "void";
        },
        voidTransferCodeUsage: async (invoiceId, transferCode) => {
          if (!staged.registration.invoices.some((invoice) =>
            invoice.id === invoiceId && invoice.transferCode === transferCode,
          )) {
            throw new Error("transfer-code usage not found");
          }
          staged.transferCodeStatus = "void";
        },
        deactivateInvitationCodes: async () => {
          staged.invitationCodesActive = false;
        },
        recordAudit: async () => {
          staged.auditCount += 1;
        },
      };
      const result = await work(transaction);
      Object.assign(state, staged);
      return result;
    },
  };

  return { database, state };
}

test("new unpaid registration is soft-deleted and its invoice history is preserved as void", async () => {
  const { database, state } = createFakeDatabase();

  const result = await softDeleteUnpaidRegistration(database, {
    registrationId: state.registration.id,
    actorAdminUserId: "admin-1",
  });

  assert.equal(result, "deleted");
  assert.equal(state.registration.status, "cancelled");
  assert.equal(state.cancellationReason, ADMIN_DELETED_REGISTRATION_REASON);
  assert.equal(state.registration.invoices[0]?.status, "void");
  assert.equal(state.transferCodeStatus, "void");
  assert.equal(state.invitationCodesActive, false);
  assert.equal(state.auditCount, 1);
});

test("payment proof, payment record, paid state, check-in, invitation collection, ticket, and commission block deletion", () => {
  const blockers: Partial<RegistrationDeletionRecord>[] = [
    { hasPaymentProof: true },
    { invoices: [{ id: "invoice-1", status: "pending", amountDue: "250000.00", transferCode: null, payments: [{ id: "payment-1", status: "rejected" }] }] },
    { status: "confirmed" },
    { hasCheckIn: true },
    { hasInvitationCollection: true },
    { hasTicket: true },
    { hasSalesCommission: true },
    { invoices: [{ id: "invoice-1", status: "paid", amountDue: "250000.00", transferCode: null, payments: [] }] },
  ];

  for (const blocker of blockers) {
    assert.equal(isRegistrationDeletionEligible(eligibleRegistration(blocker)), false);
  }
});

test("unpaid registration with an invoice outside pending state is not eligible", () => {
  assert.equal(
    isRegistrationDeletionEligible(eligibleRegistration({
      invoices: [{ id: "invoice-1", status: "rejected", amountDue: "250000.00", transferCode: null, payments: [] }],
    })),
    false,
  );
});

test("zero-value registration is not eligible for unpaid-registration deletion", () => {
  assert.equal(
    isRegistrationDeletionEligible(eligibleRegistration({ ticketPrice: "0" })),
    false,
  );
});

test("invoice with no amount due is not eligible for unpaid-registration deletion", () => {
  assert.equal(
    isRegistrationDeletionEligible(eligibleRegistration({
      invoices: [{
        id: "invoice-1",
        status: "pending",
        amountDue: "0",
        transferCode: null,
        payments: [],
      }],
    })),
    false,
  );
});

test("unauthorized admin cannot mutate a registration", async () => {
  const { database, state } = createFakeDatabase({ authorized: false });

  const result = await softDeleteUnpaidRegistration(database, {
    registrationId: state.registration.id,
    actorAdminUserId: "admin-unauthorized",
  });

  assert.equal(result, "forbidden");
  assert.equal(state.registration.status, "pending_payment");
  assert.equal(state.auditCount, 0);
});

test("shared participant profile is retained when a registration is soft-deleted", async () => {
  const { database, state } = createFakeDatabase();

  await softDeleteUnpaidRegistration(database, {
    registrationId: state.registration.id,
    actorAdminUserId: "admin-1",
  });

  assert.equal(state.participantProfileExists, true);
});

test("transaction failure leaves registration, invoice, and transfer-code history unchanged", async () => {
  const registration = eligibleRegistration({
    invoices: [
      { id: "invoice-1", status: "pending", amountDue: "250042.00", transferCode: 42, payments: [] },
      { id: "invoice-2", status: "pending", amountDue: "250043.00", transferCode: 43, payments: [] },
    ],
  });
  const { database, state } = createFakeDatabase({
    registration,
    failOnVoidInvoice: "invoice-2",
  });

  await assert.rejects(
    softDeleteUnpaidRegistration(database, {
      registrationId: registration.id,
      actorAdminUserId: "admin-1",
    }),
    /simulated transaction failure/,
  );

  assert.equal(state.registration.status, "pending_payment");
  assert.deepEqual(state.registration.invoices.map(({ status }) => status), ["pending", "pending"]);
  assert.equal(state.transferCodeStatus, "pending");
  assert.equal(state.auditCount, 0);
});

test("table renders the delete control only for server-computed eligible rows", async () => {
  const source = await readFile(
    new URL("../components/admin/participant-management-table.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    source,
    /\{participant\.canDeleteRegistration && \(\s*<DeleteRegistrationButton/,
  );
});

test("delete server action checks route permission before invoking the transaction service", async () => {
  const source = await readFile(
    new URL("../app/admin/payments/actions.ts", import.meta.url),
    "utf8",
  );
  const action = source.slice(source.indexOf("export async function deleteUnpaidRegistration"));
  const permissionCheck = action.indexOf("await requireAdminPermission(");
  const transactionCall = action.indexOf("softDeleteUnpaidRegistration(");

  assert.ok(permissionCheck >= 0);
  assert.ok(transactionCall > permissionCheck);
  assert.match(action, /if \(!session\) redirect\("\/admin\/login"\)/);
  assert.match(action, /if \(!decision\.allowed\) redirect\("\/admin\/access-denied"\)/);
});
