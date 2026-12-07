import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Prisma } from "@prisma/client";
import type { SalesPosition } from "../lib/sales/labels";
import {
  registerParticipant,
  registrationConfirmationForClient,
  type RegistrationRepository,
  type RegistrationTransaction,
} from "../lib/registration/registration-service";
import { validateParticipantRegistration } from "../lib/registration/validation";
import {
  createInvoiceNumber,
  getEventYear,
} from "../lib/registration/invoice-number";
import {
  createFallbackInvoice,
  type FallbackInvoiceData,
} from "../lib/registration/fallback-invoice";

const NOW = new Date("2026-11-15T07:00:00.000Z");
const EVENT_ID = "00000000-0000-4000-8000-000000000001";
const OTHER_EVENT_ID = "00000000-0000-4000-8000-000000000002";
const TICKET_ID = "00000000-0000-4000-8000-000000000003";
const OTHER_TICKET_ID = "00000000-0000-4000-8000-000000000004";
const SELLER_ID = "00000000-0000-4000-8000-000000000005";

type InvoiceAmountSnapshot = Pick<
  Parameters<RegistrationTransaction["createInvoice"]>[0],
  | "unitPriceAmount"
  | "quantity"
  | "subtotalAmount"
  | "discountAmount"
  | "amountDue"
  | "transferCode"
>;

function assertInvoiceAmountSnapshot(snapshot: InvoiceAmountSnapshot): void {
  assert.equal(
    new Prisma.Decimal(snapshot.unitPriceAmount)
      .mul(snapshot.quantity)
      .toFixed(2),
    snapshot.subtotalAmount,
  );
  assert.equal(
    new Prisma.Decimal(snapshot.subtotalAmount)
      .minus(snapshot.discountAmount)
      .add(snapshot.transferCode ?? 0)
      .toFixed(2),
    snapshot.amountDue,
  );
}

test("participant missing-invoice fallback allocates an SPS code in the invoice transaction", async () => {
  const createdInvoices: FallbackInvoiceData[] = [];
  const transferCodeUsages: Array<Record<string, unknown>> = [];
  let allocationCalls = 0;
  const result = await createFallbackInvoice(
    {
      allocateTransferCode: async () => {
        allocationCalls += 1;
        return 127;
      },
      createInvoice: async (data) => {
        createdInvoices.push(data);
        return { id: "invoice-fallback-participant", ...data };
      },
      createInvoiceTransferCodeUsage: async (usage) => {
        transferCodeUsages.push(usage);
      },
    },
    {
      eventSlug: "synergy-preneur-summit-2027",
      invoiceNumber: "SPS27-FALLBACK-001",
      registrationId: "registration-fallback-participant",
      unitPriceAmount: "3500000.00",
      currency: "IDR",
      getDatabaseTimestamp: async () => NOW,
    },
  );

  assert.equal(result.kind, "created");
  if (result.kind !== "created") return;
  assert.equal(allocationCalls, 1);
  assert.equal(result.transferCode, 127);
  assert.equal(result.amountDue, "3500127.00");
  assert.equal(createdInvoices.length, 1);
  assert.equal(createdInvoices[0]?.transferCode, 127);
  assert.equal(createdInvoices[0]?.quantity, 1);
  const createdInvoice = createdInvoices[0];
  assert.ok(createdInvoice);
  assertInvoiceAmountSnapshot(createdInvoice);
  assert.deepEqual(transferCodeUsages, [{
    invoiceId: "invoice-fallback-participant",
    transferCode: 127,
    allocatedAt: NOW,
  }]);
});

test("participant zero-price fallback invoice does not request or store a transfer code", async () => {
  const createdInvoices: FallbackInvoiceData[] = [];
  let allocationCalls = 0;
  let usageCalls = 0;
  const result = await createFallbackInvoice(
    {
      allocateTransferCode: async () => {
        allocationCalls += 1;
        return 127;
      },
      createInvoice: async (data) => {
        createdInvoices.push(data);
        return { id: "invoice-fallback-free", ...data };
      },
      createInvoiceTransferCodeUsage: async () => {
        usageCalls += 1;
      },
    },
    {
      eventSlug: "synergy-preneur-summit-2027",
      invoiceNumber: "SPS27-FALLBACK-FREE",
      registrationId: "registration-fallback-free",
      unitPriceAmount: "0.00",
      currency: "IDR",
      getDatabaseTimestamp: async () => NOW,
    },
  );

  assert.equal(result.kind, "created");
  if (result.kind !== "created") return;
  assert.equal(result.transferCode, null);
  assert.equal(result.amountDue, "0.00");
  assert.equal(allocationCalls, 0);
  assert.equal(usageCalls, 0);
  const createdInvoice = createdInvoices[0];
  assert.ok(createdInvoice);
  assert.equal(createdInvoice.transferCode, null);
  assertInvoiceAmountSnapshot(createdInvoice);
});

function registrationForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    fullName: "Ada Lovelace",
    email: "ADA@example.com",
    phone: "+62 812-3456-7890",
    ticketTypeId: TICKET_ID,
    referralCode: "ARM-IQRA",
    agreedToPrivacy: "on",
    event_goals: "Learn and collaborate",
    accessibility_needs: "",
    ...overrides,
  })) {
    form.set(key, value);
  }
  return form;
}

function validInput() {
  const validation = validateParticipantRegistration(registrationForm());
  if (!validation.success) throw new Error("The shared registration form fixture is invalid.");
  return validation.data;
}

class MemoryRegistrationRepository implements RegistrationRepository {
  event = {
    id: EVENT_ID,
    slug: "zas-summit",
    name: "ZAS Summit",
    status: "published",
    startsAt: new Date("2027-01-15T02:00:00.000Z"),
    timezone: "Asia/Makassar",
    registrationOpensAt: null,
    registrationClosesAt: null,
  };
  ticket = {
    id: TICKET_ID,
    eventId: EVENT_ID,
    priceAmount: "125000.00",
    currency: "IDR",
    isActive: true,
    capacity: 100,
    salesOpensAt: null,
    salesClosesAt: null,
  };
  participants = new Map<
    string,
    { id: string; organizationName?: string | null; jobTitle?: string | null }
  >();
  registrations = new Map<
    string,
    {
      registrationNumber: string;
      eventId: string;
      participantId: string;
      ticketId: string;
      sellerMemberId: string | null;
      referralCodeSnapshot: string | null;
      status: string;
    }
  >();
  answers: Array<{ registrationId: string; fieldKey: string; answer: string }> = [];
  createdParticipantProfiles: Array<{
    email: string;
    organizationName: string | null;
    jobTitle: string | null;
  }> = [];
  invoices: Array<{
    registrationId: string;
    invoiceNumber: string;
    unitPriceAmount: string;
    quantity: number;
    subtotalAmount: string;
    discountAmount: string;
    amountDue: string;
    transferCode: number | null;
    allocatedAt: Date;
    currency: string;
  }> = [];
  usedTransferCodes = new Set<number>();
  allocationNow = NOW;
  transferCodeUsages: Array<{
    invoiceId: string;
    transferCode: number;
    status: string;
    paymentVerifiedAt: Date | null;
    reusableAt: Date | null;
    releasedAt: Date | null;
  }> = [];
  invoiceNotifications: Array<{ invoiceId: string; registrationId: string; recipient: string }> = [];
  issuedTickets: string[] = [];
  privacyConsents = new Set<string>();
  nextId = 0;
  nextInvoiceSequenceValue = BigInt(0);
  private transactionTail: Promise<void> = Promise.resolve();
  activeReferral: {
    id: string;
    referralCode: string;
    position: SalesPosition;
  } | null = {
    id: SELLER_ID,
    referralCode: "ARM-IQRA",
    position: "arm",
  };

  transaction<T>(work: (transaction: RegistrationTransaction) => Promise<T>): Promise<T> {
    const transaction: RegistrationTransaction = {
      lockParticipantEmail: async () => {},
      nextInvoiceSequence: async () => ++this.nextInvoiceSequenceValue,
      findEventBySlug: async (slug) => (slug === this.event.slug ? this.event : null),
      lockEventAvailability: async () => {},
      allocateTransferCode: async () => {
        const now = this.allocationNow;
        const reuseDelayMs = 14 * 24 * 60 * 60 * 1000;
        for (const usage of this.transferCodeUsages) {
          if (
            usage.releasedAt === null &&
            usage.status === "paid" &&
            usage.paymentVerifiedAt !== null &&
            usage.paymentVerifiedAt.getTime() + reuseDelayMs <= now.getTime()
          ) {
            usage.reusableAt = new Date(usage.paymentVerifiedAt.getTime() + reuseDelayMs);
            usage.releasedAt = now;
          }
        }
        for (let code = 1; code <= 999; code += 1) {
          if (!this.usedTransferCodes.has(code)) return code;
        }
        const activeCodes = new Set(
          this.transferCodeUsages
            .filter((usage) => usage.releasedAt === null)
            .map((usage) => usage.transferCode),
        );
        const reusable = this.transferCodeUsages
          .filter((usage) =>
            usage.releasedAt !== null && !activeCodes.has(usage.transferCode),
          )
          .sort((left, right) =>
            (left.reusableAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
              (right.reusableAt?.getTime() ?? Number.MAX_SAFE_INTEGER) ||
            left.transferCode - right.transferCode,
          );
        return reusable[0]?.transferCode ?? null;
      },
      findTicketType: async (id) => (id === this.ticket.id ? this.ticket : null),
      findActiveSalesMemberByReferralCode: async (_eventId, referralCode) =>
        this.activeReferral?.referralCode.toUpperCase() === referralCode
          ? this.activeReferral
          : null,
      findActiveSalesMemberById: async (_eventId, salesMemberId) =>
        this.activeReferral?.id === salesMemberId ? this.activeReferral : null,
      lockTicketCapacity: async () => {},
      findParticipantByEmail: async (email) => this.participants.get(email) ?? null,
      findRegistration: async (eventId, participantProfileId) =>
        [...this.registrations.values()].find(
          (registration) =>
            registration.eventId === eventId &&
            registration.participantId === participantProfileId,
        ) ?? null,
      countCapacityReservations: async (ticketTypeId) =>
        [...this.registrations.values()].filter(
          (registration) => registration.ticketId === ticketTypeId,
        ).length,
      createParticipantProfile: async (profile) => {
        const participant = {
          id: `participant-${++this.nextId}`,
          organizationName: profile.organizationName,
          jobTitle: profile.jobTitle,
        };
        this.createdParticipantProfiles.push({
          email: profile.email,
          organizationName: profile.organizationName,
          jobTitle: profile.jobTitle,
        });
        this.participants.set(profile.email, participant);
        return participant;
      },
      capturePrivacyConsent: async (participantProfileId) => {
        this.privacyConsents.add(participantProfileId);
      },
      createRegistration: async (registration) => {
        const id = `registration-${++this.nextId}`;
        this.registrations.set(id, {
          registrationNumber: registration.registrationNumber,
          eventId: registration.eventId,
          participantId: registration.participantProfileId,
          ticketId: registration.ticketTypeId,
          sellerMemberId: registration.sellerMemberId,
          referralCodeSnapshot: registration.referralCodeSnapshot,
          status: registration.status,
        });
        return { id };
      },
      issueFreeTicket: async (registrationId) => {
        const registration = [...this.registrations.entries()].find(([id]) => id === registrationId);
        if (!registration || registration[1].status !== "confirmed") {
          throw new Error("Cannot issue a free ticket before confirmation.");
        }
        this.issuedTickets.push(registrationId);
      },
      createInvoice: async (invoice) => {
        this.invoices.push(invoice);
        const id = `invoice-${++this.nextId}`;
        if (invoice.transferCode !== null) {
          this.usedTransferCodes.add(invoice.transferCode);
          this.transferCodeUsages.push({
            invoiceId: id,
            transferCode: invoice.transferCode,
            status: "pending",
            paymentVerifiedAt: null,
            reusableAt: null,
            releasedAt: null,
          });
        }
        return { id };
      },
      queueInvoiceEmail: async (notification) => {
        this.invoiceNotifications.push({
          invoiceId: notification.invoiceId,
          registrationId: notification.registrationId,
          recipient: notification.recipient,
        });
        return { id: `notification-${++this.nextId}` };
      },
      createAnswers: async (registrationId, answers) => {
        this.answers.push(
          ...answers.map(({ fieldKey, answer }) => ({ registrationId, fieldKey, answer })),
        );
      },
    };
    const previousTransaction = this.transactionTail;
    let releaseTransaction: () => void = () => {};
    this.transactionTail = new Promise<void>((resolve) => {
      releaseTransaction = resolve;
    });
    return previousTransaction.then(async () => {
      try {
        return await work(transaction);
      } finally {
        releaseTransaction();
      }
    });
  }
}

test("valid participant registration creates one profile, registration, and answer snapshot", async () => {
  const repository = new MemoryRegistrationRepository();
  const result = await registerParticipant(repository, "zas-summit", validInput(), {
    now: NOW,
    registrationNumber: () => "ZAS-2026-UNIQUE001",
  });
  assert.deepEqual(result, {
    success: true,
    registrationNumber: "ZAS-2026-UNIQUE001",
    invoiceNumber: "ZAS-2027-0001",
    invoiceId: "invoice-3",
    invoiceNotificationId: "notification-4",
    registrationId: "registration-2",
    participantProfileId: "participant-1",
  });
  assert.equal(repository.participants.size, 1);
  assert.equal(repository.privacyConsents.size, 1);
  assert.equal(repository.registrations.size, 1);
  assert.deepEqual(repository.invoices, [{
    invoiceNumber: "ZAS-2027-0001",
    registrationId: "registration-2",
    unitPriceAmount: "125000.00",
    quantity: 1,
    subtotalAmount: "125000.00",
    discountAmount: "0.00",
    amountDue: "125000.00",
    transferCode: null,
    allocatedAt: NOW,
    currency: "IDR",
  }]);
  assert.deepEqual(repository.invoiceNotifications, [{
    invoiceId: "invoice-3",
    registrationId: "registration-2",
    recipient: "ada@example.com",
  }]);
  assert.deepEqual(repository.answers.map(({ fieldKey, answer }) => ({ fieldKey, answer })), [
    { fieldKey: "event_goals", answer: "Learn and collaborate" },
  ]);
});

test("SPS orders receive distinct codes and prioritize codes never used before rotation", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.event.slug = "synergy-preneur-summit-2027";
  for (let code = 1; code < 999; code += 1) {
    repository.usedTransferCodes.add(code);
    repository.transferCodeUsages.push({
      invoiceId: `used-invoice-${code}`,
      transferCode: code,
      status: code === 1 ? "paid" : "pending",
      paymentVerifiedAt: code === 1
        ? new Date(NOW.getTime() - 14 * 24 * 60 * 60 * 1000)
        : null,
      reusableAt: null,
      releasedAt: null,
    });
  }
  const firstInput = validInput();
  const secondInput = { ...validInput(), email: "second@example.com" };

  const [first, second] = await Promise.all([
    registerParticipant(repository, repository.event.slug, firstInput, {
      now: NOW,
      registrationNumber: () => "ZAS-2027-SPS001",
    }),
    registerParticipant(repository, repository.event.slug, secondInput, {
      now: NOW,
      registrationNumber: () => "ZAS-2027-SPS002",
    }),
  ]);

  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.deepEqual(
    repository.invoices.map(({ transferCode, amountDue }) => ({
      transferCode,
      amountDue,
    })),
    [
      { transferCode: 999, amountDue: "125999.00" },
      { transferCode: 1, amountDue: "125001.00" },
    ],
  );
  for (const invoice of repository.invoices) {
    assertInvoiceAmountSnapshot(invoice);
  }
  assert.equal(
    repository.transferCodeUsages.filter((usage) => usage.transferCode === 1).length,
    2,
  );
  assert.equal(repository.transferCodeUsages[0]?.releasedAt?.getTime(), NOW.getTime());
});

test("SPS rotation releases only Paid codes after 14 full days", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.event.slug = "synergy-preneur-summit-2027";
  const verifiedAt = new Date(NOW.getTime() - 14 * 24 * 60 * 60 * 1000 + 1);
  const statuses: Record<number, string> = {
    1: "paid",
    2: "void",
    3: "expired",
    4: "payment_submitted",
    5: "rejected",
  };
  for (let code = 1; code <= 999; code += 1) {
    const status = statuses[code] ?? "pending";
    repository.usedTransferCodes.add(code);
    repository.transferCodeUsages.push({
      invoiceId: `used-invoice-${code}`,
      transferCode: code,
      status,
      paymentVerifiedAt: code === 1 ? verifiedAt : null,
      reusableAt: code === 1
        ? new Date(verifiedAt.getTime() + 14 * 24 * 60 * 60 * 1000)
        : null,
      releasedAt: null,
    });
  }

  const tooEarly = await registerParticipant(
    repository,
    repository.event.slug,
    validInput(),
    { now: NOW },
  );
  assert.equal(tooEarly.success, false);
  assert.equal(repository.transferCodeUsages[0]?.releasedAt, null);

  repository.transferCodeUsages[0]!.paymentVerifiedAt = new Date(
    NOW.getTime() - 14 * 24 * 60 * 60 * 1000,
  );
  const eligible = await registerParticipant(
    repository,
    repository.event.slug,
    { ...validInput(), email: "eligible@example.com" },
    { now: NOW },
  );
  assert.equal(eligible.success, true);
  assert.equal(repository.invoices[0]?.transferCode, 1);
  const releasedUsage = repository.transferCodeUsages.find(
    (usage) => usage.transferCode === 1 && usage.releasedAt !== null,
  );
  assert.equal(releasedUsage?.releasedAt?.getTime(), NOW.getTime());
  assert.ok(
    repository.transferCodeUsages
      .filter((usage) => usage.transferCode >= 2 && usage.transferCode <= 5)
      .every((usage) => usage.releasedAt === null),
  );
  assert.equal(repository.transferCodeUsages.at(-1)?.status, "pending");
});

test("reusing a transfer code leaves the previous invoice amount and code unchanged", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.event.slug = "synergy-preneur-summit-2027";
  const previousInvoice = {
    invoiceNumber: "SPS27-OLD-0001",
    registrationId: "registration-old",
    unitPriceAmount: "3500000.00",
    quantity: 1,
    subtotalAmount: "3500000.00",
    discountAmount: "0.00",
    amountDue: "3500127.00",
    transferCode: 127,
    allocatedAt: new Date(NOW.getTime() - 30 * 24 * 60 * 60 * 1000),
    currency: "IDR",
  };
  repository.invoices.push(previousInvoice);

  for (let code = 1; code <= 999; code += 1) {
    repository.usedTransferCodes.add(code);
    repository.transferCodeUsages.push({
      invoiceId: `used-invoice-${code}`,
      transferCode: code,
      status: code === 127 ? "paid" : "pending",
      paymentVerifiedAt: code === 127
        ? new Date(NOW.getTime() - 14 * 24 * 60 * 60 * 1000)
        : null,
      reusableAt: code === 127 ? NOW : null,
      releasedAt: null,
    });
  }

  const result = await registerParticipant(
    repository,
    repository.event.slug,
    validInput(),
    { now: NOW },
  );

  assert.equal(result.success, true);
  assert.equal(repository.invoices[0]?.transferCode, 127);
  assert.equal(repository.invoices[0]?.amountDue, "3500127.00");
  assert.equal(repository.invoices.at(-1)?.transferCode, 127);
  assert.equal(repository.invoices.at(-1)?.amountDue, "125127.00");
});

test("free SPS registrations do not consume a transfer code", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.event.slug = "synergy-preneur-summit-2027";
  repository.ticket = { ...repository.ticket, priceAmount: "0.00" };

  const result = await registerParticipant(
    repository,
    repository.event.slug,
    validInput(),
    { now: NOW },
  );

  assert.equal(result.success, true);
  assert.equal(repository.invoices.length, 0);
  assert.equal(repository.usedTransferCodes.size, 0);
});

test("SPS code exhaustion rejects the order before creating participant data", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.event.slug = "synergy-preneur-summit-2027";
  for (let code = 1; code <= 999; code += 1) {
    repository.usedTransferCodes.add(code);
    repository.transferCodeUsages.push({
      invoiceId: `used-invoice-${code}`,
      transferCode: code,
      status: "pending",
      paymentVerifiedAt: null,
      reusableAt: null,
      releasedAt: null,
    });
  }

  const result = await registerParticipant(
    repository,
    repository.event.slug,
    validInput(),
    { now: NOW },
  );

  assert.deepEqual(result, {
    success: false,
    reason: "transfer_code_exhausted",
    error:
      "Saat ini semua kode unik transfer sedang digunakan atau masih dalam masa tunggu 14 hari. Pesanan belum dibuat; silakan coba lagi nanti.",
  });
  assert.equal(repository.createdParticipantProfiles.length, 0);
  assert.equal(repository.registrations.size, 0);
});

test("SPS transfer-code uniqueness conflicts retry a bounded number of transactions", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.event.slug = "synergy-preneur-summit-2027";
  let conflictsRemaining = 2;
  let attempts = 0;
  const retryingRepository: RegistrationRepository = {
    async transaction(work) {
      attempts += 1;
      if (conflictsRemaining > 0) {
        conflictsRemaining -= 1;
        throw {
          code: "P2002",
          meta: { target: "invoice_transfer_code_usages_active_code_unique" },
        };
      }
      return repository.transaction(work);
    },
  };

  const result = await registerParticipant(
    retryingRepository,
    repository.event.slug,
    validInput(),
    { now: NOW },
  );

  assert.equal(result.success, true);
  assert.equal(attempts, 3);
  assert.equal(repository.invoices[0]?.transferCode, 1);

  let exhaustedAttempts = 0;
  const alwaysConflictingRepository: RegistrationRepository = {
    async transaction() {
      exhaustedAttempts += 1;
      throw {
        code: "P2002",
        meta: { target: ["invoice_transfer_code_usages_active_code_unique"] },
      };
    },
  };
  const exhausted = await registerParticipant(
    alwaysConflictingRepository,
    repository.event.slug,
    { ...validInput(), email: "retry-exhausted@example.com" },
    { now: NOW },
  );
  assert.deepEqual(exhausted, {
    success: false,
    reason: "transfer_code_conflict",
    error: "Kode unik transfer belum dapat dialokasikan. Silakan coba kembali.",
  });
  assert.equal(exhaustedAttempts, 3);
});

test("a zero-price registration is confirmed and receives one ticket without a payment invoice", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.ticket = { ...repository.ticket, priceAmount: "0.00" };
  const result = await registerParticipant(repository, "zas-summit", validInput(), {
    now: NOW,
    registrationNumber: () => "ZAS-2026-FREE00001",
  });

  assert.equal(result.success, true);
  assert.deepEqual(repository.issuedTickets, ["registration-2"]);
  assert.equal(repository.registrations.get("registration-2")?.status, "confirmed");
  assert.equal(repository.invoices.length, 0);
});

test("referral codes are validated before creating participant or registration records", async () => {
  const repository = new MemoryRegistrationRepository();
  const input = validateParticipantRegistration(
    registrationForm({ referralCode: "NOTFOUND" }),
  );
  if (!input.success) throw new Error(input.error);
  const result = await registerParticipant(repository, "zas-summit", input.data, {
    now: NOW,
  });

  assert.deepEqual(result, {
    success: false,
    reason: "invalid_referral",
    error: "Pilih penjual aktif yang terdaftar pada event ini atau masukkan kode referral yang valid.",
  });
  assert.equal(repository.createdParticipantProfiles.length, 0);
  assert.equal(repository.registrations.size, 0);
});

test("registrations without a referral are rejected during input validation", () => {
  const validation = validateParticipantRegistration(
    registrationForm({ referralCode: "" }),
  );
  assert.equal(validation.success, false);
});

test("active referral attribution and invoice price snapshots are saved at order creation", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.activeReferral = {
    id: SELLER_ID,
    referralCode: "ARM-IQRA",
    position: "arm",
  };
  const input = validateParticipantRegistration(
    registrationForm({ referralCode: "arm-iqra" }),
  );
  if (!input.success) throw new Error(input.error);
  await registerParticipant(repository, "zas-summit", input.data, { now: NOW });

  const registration = [...repository.registrations.values()][0];
  assert.equal(registration.sellerMemberId, SELLER_ID);
  assert.equal(registration.referralCodeSnapshot, "ARM-IQRA");
  assert.deepEqual(
    {
      unitPriceAmount: repository.invoices[0]?.unitPriceAmount,
      quantity: repository.invoices[0]?.quantity,
      subtotalAmount: repository.invoices[0]?.subtotalAmount,
      discountAmount: repository.invoices[0]?.discountAmount,
      amountDue: repository.invoices[0]?.amountDue,
      transferCode: repository.invoices[0]?.transferCode,
    },
    {
      unitPriceAmount: "125000.00",
      quantity: 1,
      subtotalAmount: "125000.00",
      discountAmount: "0.00",
      amountDue: "125000.00",
      transferCode: null,
    },
  );
  const invoice = repository.invoices[0];
  assert.ok(invoice);
  assertInvoiceAmountSnapshot(invoice);
});

test("a selected seller ID resolves to the same event membership and referral snapshot", async () => {
  const repository = new MemoryRegistrationRepository();
  const input = validateParticipantRegistration(registrationForm({
    referralCode: "",
    salesMemberId: SELLER_ID,
  }));
  if (!input.success) throw new Error(input.error);
  const result = await registerParticipant(repository, "zas-summit", input.data, {
    now: NOW,
  });

  assert.equal(result.success, true);
  const registration = [...repository.registrations.values()][0];
  assert.equal(registration.sellerMemberId, SELLER_ID);
  assert.equal(registration.referralCodeSnapshot, "ARM-IQRA");
});

test("referral code and seller selection cannot be submitted together", () => {
  const validation = validateParticipantRegistration(registrationForm({
    referralCode: "ARM-OTHER",
    salesMemberId: SELLER_ID,
  }));
  assert.deepEqual(validation, {
    success: false,
    error: "Gunakan hanya satu metode referral: pilih nama penjual atau masukkan kode referral.",
  });
});

test("registration service rejects both referral methods even if called without form validation", async () => {
  const repository = new MemoryRegistrationRepository();
  const input = validInput();
  const result = await registerParticipant(
    repository,
    "zas-summit",
    { ...input, salesMemberId: SELLER_ID },
    { now: NOW },
  );

  assert.equal(result.success, false);
  if (!result.success) assert.equal(result.reason, "invalid_referral");
  assert.equal(repository.createdParticipantProfiles.length, 0);
});

test("privacy consent is captured once per participant profile across registrations", async () => {
  const repository = new MemoryRegistrationRepository();
  await registerParticipant(repository, "zas-summit", validInput(), {
    now: NOW,
    registrationNumber: () => "ZAS-2026-CONSENT01",
  });

  test("event order addresses and optional business comment are validated and saved as registration answers", async () => {
    const form = registrationForm({
      domicileAddress: "Jl. Merdeka No. 10, Makassar",
      identityAddress: "Jl. KTP No. 20, Makassar",
      businessComment: "Usaha kuliner, tertarik berkolaborasi.",
    });
    const validation = validateParticipantRegistration(form);
    if (!validation.success) throw new Error(validation.error);

    const repository = new MemoryRegistrationRepository();
    await registerParticipant(repository, "zas-summit", validation.data, {
      now: NOW,
      registrationNumber: () => "ZAS-2026-ADDRESSES01",
    });

    assert.deepEqual(
      repository.answers.map(({ fieldKey, answer }) => ({ fieldKey, answer })),
      [
        { fieldKey: "event_goals", answer: "Learn and collaborate" },
        { fieldKey: "domicile_address", answer: "Jl. Merdeka No. 10, Makassar" },
        { fieldKey: "identity_address", answer: "Jl. KTP No. 20, Makassar" },
        {
          fieldKey: "business_comment",
          answer: "Usaha kuliner, tertarik berkolaborasi.",
        },
      ],
    );
  });

  test("event order registration succeeds without an optional business comment", async () => {
    const form = registrationForm({
      domicileAddress: "Alamat domisili",
      identityAddress: "Alamat sesuai KTP",
    });
    const validation = validateParticipantRegistration(form);
    if (!validation.success) throw new Error(validation.error);
    assert.equal(
      validation.data.answers.some(({ fieldKey }) => fieldKey === "business_comment"),
      false,
    );

    const result = await registerParticipant(
      new MemoryRegistrationRepository(),
      "zas-summit",
      validation.data,
      { now: NOW, registrationNumber: () => "ZAS-2026-NOCOMMENT01" },
    );
    assert.equal(result.success, true);
  });

  test("new event addresses do not overwrite existing organization and job-title profile data", async () => {
    const repository = new MemoryRegistrationRepository();
    const existingProfile = {
      id: "participant-existing",
      organizationName: "Organisasi lama",
      jobTitle: "Jabatan lama",
    };
    repository.participants.set("ada@example.com", existingProfile);
    const validation = validateParticipantRegistration(
      registrationForm({
        domicileAddress: "Alamat domisili baru",
        identityAddress: "Alamat KTP baru",
        businessComment: "Komentar baru",
      }),
    );
    if (!validation.success) throw new Error(validation.error);

    const result = await registerParticipant(
      repository,
      "zas-summit",
      validation.data,
      { now: NOW, registrationNumber: () => "ZAS-2026-LEGACYSAFE01" },
    );

    assert.equal(result.success, true);
    assert.equal(repository.createdParticipantProfiles.length, 0);
    assert.deepEqual(repository.participants.get("ada@example.com"), existingProfile);
    assert.deepEqual(
      repository.answers.map(({ fieldKey, answer }) => ({ fieldKey, answer })),
      [
        { fieldKey: "event_goals", answer: "Learn and collaborate" },
        { fieldKey: "domicile_address", answer: "Alamat domisili baru" },
        { fieldKey: "identity_address", answer: "Alamat KTP baru" },
        { fieldKey: "business_comment", answer: "Komentar baru" },
      ],
    );
  });
  repository.event = { ...repository.event, id: OTHER_EVENT_ID };
  repository.ticket = { ...repository.ticket, eventId: OTHER_EVENT_ID };
  const secondEvent = await registerParticipant(repository, "zas-summit", validInput(), {
    now: NOW,
    registrationNumber: () => "ZAS-2026-CONSENT02",
  });

  assert.equal(secondEvent.success, true);
  assert.equal(repository.participants.size, 1);
  assert.equal(repository.privacyConsents.size, 1);
});

test("invalid participant input is rejected before any profile data is written", () => {
  const invalidCases = [
    registrationForm({ fullName: "" }),
    registrationForm({ email: "not-an-email" }),
    registrationForm({ agreedToPrivacy: "" }),
    registrationForm({ phone: "12" }),
    registrationForm({ ticketTypeId: "not-a-uuid" }),
    registrationForm({ event_goals: "x".repeat(1001) }),
    registrationForm({ website: "spam.example" }),
  ];

  for (const form of invalidCases) {
    assert.equal(validateParticipantRegistration(form).success, false);
  }
});

test("repeated registration for the same event and email is rejected without duplicating rows", async () => {
  const repository = new MemoryRegistrationRepository();
  const options = { now: NOW, registrationNumber: () => "ZAS-2026-FIRST0001" };

  assert.equal((await registerParticipant(repository, "zas-summit", validInput(), options)).success, true);
  const repeated = await registerParticipant(repository, "zas-summit", validInput(), options);

  assert.deepEqual(repeated, {
    success: false,
    reason: "already_registered",
    error: "This email address is already registered for this event.",
  });
  assert.equal(repository.participants.size, 1);
  assert.equal(repository.registrations.size, 1);
});

test("closed events do not accept registrations", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.event.status = "closed";
  const result = await registerParticipant(repository, "zas-summit", validInput(), { now: NOW });

  assert.equal(result.success, false);
  if (!result.success) assert.equal(result.reason, "event_unavailable");
  assert.equal(repository.participants.size, 0);
  assert.equal(repository.registrations.size, 0);
});

test("a ticket type belonging to another event is rejected", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.ticket = { ...repository.ticket, eventId: OTHER_EVENT_ID };
  const result = await registerParticipant(repository, "zas-summit", validInput(), { now: NOW });

  assert.equal(result.success, false);
  if (!result.success) assert.equal(result.reason, "ticket_unavailable");
  assert.equal(repository.participants.size, 0);
  assert.equal(repository.registrations.size, 0);
});

test("the public registration result does not expose participant or other-registration data", async () => {
  const repository = new MemoryRegistrationRepository();
  repository.participants.set("another@example.com", { id: "private-participant-id" });
  repository.registrations.set("private-registration", {
    registrationNumber: "PRIVATE-NUMBER",
    eventId: OTHER_EVENT_ID,
    participantId: "private-participant-id",
    ticketId: OTHER_TICKET_ID,
    sellerMemberId: null,
    referralCodeSnapshot: null,
    status: "confirmed",
  });

  const result = await registerParticipant(repository, "zas-summit", validInput(), {
    now: NOW,
    registrationNumber: () => "ZAS-2026-PUBLIC0001",
  });

  assert.equal(result.success, true);
  if (!result.success) throw new Error("Expected participant registration to succeed.");
  const publicResult = registrationConfirmationForClient(
    result.registrationNumber,
    result.invoiceNumber,
    result.invoiceId,
  );
  assert.deepEqual(Object.keys(publicResult), [
    "registrationNumber",
    "invoiceNumber",
    "invoiceId",
  ]);
  assert.equal(publicResult.invoiceNumber, result.invoiceNumber);
  assert.equal(JSON.stringify(publicResult).includes("private-participant-id"), false);
  assert.equal(JSON.stringify(publicResult).includes("PRIVATE-NUMBER"), false);
});

test("invoice numbers use the event year and a monotonically allocated sequence", () => {
  assert.equal(createInvoiceNumber(2027, BigInt(1)), "ZAS-2027-0001");
  assert.equal(createInvoiceNumber(2027, BigInt(2)), "ZAS-2027-0002");
  assert.equal(createInvoiceNumber(2027, BigInt(10000)), "ZAS-2027-10000");
  assert.equal(
    getEventYear(new Date("2026-12-31T16:30:00.000Z"), "Asia/Makassar"),
    2027,
  );
  assert.throws(() => createInvoiceNumber(2027, BigInt(0)));
  assert.throws(() => createInvoiceNumber(10_000, BigInt(1)));

  const submittedInvoice = validateParticipantRegistration(
    registrationForm({ invoiceNumber: "PARTICIPANT-CONTROLLED" }),
  );
  assert.equal(submittedInvoice.success, true);
  if (submittedInvoice.success) {
    assert.equal("invoiceNumber" in submittedInvoice.data, false);
  }
});

test("the public registration page has no participant or registration lookup projection", async () => {
  const page = await readFile(
    new URL("../app/events/[eventSlug]/register/page.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(page, /participantProfile|participant_profiles|registrationNumber/);
  assert.match(page, /ticketTypes/);
});

test("SPS transfer-code advisory lock uses executeRaw for its void result", async () => {
  const transferCodeSource = await readFile(
    new URL("../lib/registration/transfer-code.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    transferCodeSource,
    /transaction\.\$executeRaw\([\s\S]{0,100}pg_advisory_xact_lock/,
  );
  assert.doesNotMatch(
    transferCodeSource,
    /transaction\.\$queryRaw\([\s\S]{0,100}pg_advisory_xact_lock/,
  );
  assert.match(
    transferCodeSource,
    /pg_advisory_xact_lock\(hashtextextended\(\$\{TRANSFER_CODE_ADVISORY_LOCK_KEY\}, 0\)\)/,
  );
});

test("invoice snapshot migration accounts for optional transfer codes", async () => {
  const migration = await readFile(
    new URL(
      "../prisma/migrations/20261207_0012_invoice_transfer_code_snapshot_amounts/migration.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(migration, /unit_price_amount \* quantity = subtotal_amount/);
  assert.match(
    migration,
    /subtotal_amount - discount_amount \+ COALESCE\(transfer_code, 0\) = amount_due/,
  );
  assert.match(migration, /\)\s+NOT VALID;/);
});

test("independent Marketing referral codes attribute registrations without ARM or Branch Manager", async () => {
  const marketingId = "00000000-0000-4000-8000-000000000055";
  const repository = new MemoryRegistrationRepository();
  repository.activeReferral = {
    id: marketingId,
    referralCode: "MKT-SPS-001",
    position: "marketing",
  };
  const input = validateParticipantRegistration(
    registrationForm({ referralCode: "mkt-sps-001" }),
  );
  if (!input.success) throw new Error(input.error);

  const result = await registerParticipant(repository, "zas-summit", input.data, {
    now: NOW,
    registrationNumber: () => "ZAS-2027-MKT0001",
  });

  assert.equal(result.success, true);
  const registration = [...repository.registrations.values()][0];
  assert.equal(registration?.sellerMemberId, marketingId);
  assert.equal(registration?.referralCodeSnapshot, "MKT-SPS-001");
});
