import type { Prisma } from "@prisma/client";

export function getActiveSalesActivityWhere(
  eventId: string,
): Prisma.RegistrationWhereInput {
  return {
    eventId,
    status: { not: "cancelled" },
    invoices: { none: { status: "void" } },
  };
}

export function isActiveSalesTransaction(
  registrationStatus: string,
  invoiceStatus: string | null,
): boolean {
  return registrationStatus !== "cancelled" && invoiceStatus !== "void";
}
