import {
  CMS_EDITOR_ROLE,
  EVENT_ADMIN_ROLE,
  type AssignableAdminRoleCode,
} from "@/lib/admin/role-catalog";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type AdminAccountStatus = "active" | "inactive" | "suspended";

export type AdminUserInput = {
  email: string;
  fullName: string;
  roleCode: AssignableAdminRoleCode;
  status: "active" | "inactive";
  eventIds: string[];
};

export function validateAdminUserInput(input: {
  email: unknown;
  fullName: unknown;
  roleCode: unknown;
  status: unknown;
  eventIds: readonly unknown[];
}): AdminUserInput {
  if (typeof input.fullName !== "string") {
    throw new Error("Masukkan nama lengkap administrator.");
  }
  const fullName = input.fullName.trim();
  if (!fullName || fullName.length > 160) {
    throw new Error("Nama administrator harus berisi 1–160 karakter.");
  }

  if (typeof input.email !== "string") {
    throw new Error("Masukkan alamat email administrator.");
  }
  const email = input.email.trim().toLowerCase();
  if (
    email.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new Error("Masukkan alamat email yang valid.");
  }

  if (
    input.roleCode !== CMS_EDITOR_ROLE &&
    input.roleCode !== EVENT_ADMIN_ROLE
  ) {
    throw new Error("Pilih role CMS Editor atau Event Admin.");
  }

  if (input.status !== "active" && input.status !== "inactive") {
    throw new Error("Pilih status akun yang valid.");
  }

  const eventIds = [...new Set(input.eventIds)];
  if (
    eventIds.some(
      (eventId) =>
        typeof eventId !== "string" || !UUID_PATTERN.test(eventId),
    )
  ) {
    throw new Error("Pilih penugasan Event yang valid.");
  }
  if (input.roleCode !== EVENT_ADMIN_ROLE && eventIds.length > 0) {
    throw new Error("Penugasan Event hanya tersedia untuk Event Admin.");
  }

  return {
    email,
    fullName,
    roleCode: input.roleCode,
    status: input.status,
    eventIds: eventIds as string[],
  };
}

export function isAdminAccountStatus(
  status: unknown,
): status is AdminAccountStatus {
  return status === "active" || status === "inactive" || status === "suspended";
}

export function isValidAdminUserId(value: string): boolean {
  return UUID_PATTERN.test(value);
}
