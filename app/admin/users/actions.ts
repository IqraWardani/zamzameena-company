"use server";

import { revalidatePath } from "next/cache";
import {
  AdminManagementError,
  createAdminAccount,
  revokeAdminAccountAccess,
  restoreAdminAccountAccess,
  requestAdminPasswordReset,
  updateAdminAccount,
} from "@/lib/admin/admin-user-management";

type AdminActionState = {
  message?: string;
  error?: string;
};

async function runAdminAction(
  action: () => Promise<string>,
): Promise<AdminActionState> {
  try {
    const message = await action();
    revalidatePath("/admin/users");
    revalidatePath("/admin/portal");
    return { message };
  } catch (error) {
    if (error instanceof AdminManagementError) {
      return { error: error.message };
    }
    console.error("Admin management action failed.");
    return { error: "Permintaan gagal diproses. Silakan coba kembali." };
  }
}

function readString(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  return typeof value === "string" ? value : null;
}

function readEventIds(formData: FormData): unknown[] {
  return formData.getAll("eventIds");
}

export async function createAdminUser(
  _previousState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  return runAdminAction(async () => {
    await createAdminAccount({
      fullName: readString(formData, "fullName"),
      email: readString(formData, "email"),
      roleCode: readString(formData, "roleCode"),
      status: readString(formData, "status"),
      eventIds: readEventIds(formData),
    });
    return "Undangan administrator berhasil dikirim.";
  });
}

export async function updateAdminUser(
  adminUserId: string,
  _previousState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  return runAdminAction(async () => {
    await updateAdminAccount(adminUserId, {
      fullName: readString(formData, "fullName"),
      email: readString(formData, "email"),
      roleCode: readString(formData, "roleCode"),
      status: readString(formData, "status"),
      eventIds: readEventIds(formData),
      eventAssignmentsProvided:
        formData.get("eventAssignmentsProvided") === "1",
    });
    revalidatePath(`/admin/users/${adminUserId}`);
    return "Informasi administrator berhasil diperbarui.";
  });
}

export async function resetAdminPassword(
  adminUserId: string,
  _previousState: AdminActionState,
  _formData: FormData,
): Promise<AdminActionState> {
  void _previousState;
  void _formData;
  return runAdminAction(async () => {
    await requestAdminPasswordReset(adminUserId);
    revalidatePath(`/admin/users/${adminUserId}`);
    return "Permintaan reset password dikirim melalui Supabase Auth.";
  });
}

export async function revokeAdminUserAccess(
  adminUserId: string,
  _previousState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  return runAdminAction(async () => {
    await revokeAdminAccountAccess(
      adminUserId,
      formData.get("confirmation") === "confirmed",
    );
    revalidatePath(`/admin/users/${adminUserId}`);
    return "Akses administrator dicabut. Akun dan data tetap tersimpan.";
  });
}

export async function restoreAdminUserAccess(
  adminUserId: string,
  _previousState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  return runAdminAction(async () => {
    await restoreAdminAccountAccess(
      adminUserId,
      formData.get("confirmation") === "confirmed",
    );
    revalidatePath(`/admin/users/${adminUserId}`);
    return "Akses administrator berhasil dipulihkan.";
  });
}
