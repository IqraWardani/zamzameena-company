import "server-only";

import { Prisma } from "@/generated/cms";
import { cmsPrisma } from "@/lib/db/cms";
import { eventPrisma } from "@/lib/db/event";
import {
  isAdminAccountStatus,
  isValidAdminUserId,
  validateAdminUserInput,
} from "@/lib/admin/admin-user-validation";
import {
  getAdminAccessRevocationBlockReason,
  getAdminEditStatusBlockReason,
} from "@/lib/admin/admin-access-revocation-policy";
import {
  ADMIN_PRESENCE_ONLINE_WINDOW_MS,
  getAdminPresenceState,
} from "@/lib/admin/presence-policy";
import {
  CMS_EDITOR_ROLE,
  EVENT_ADMIN_ROLE,
  isManagedAdminRole,
  isSuperAdminRole,
  SUPER_ADMIN_ROLE,
  type AssignableAdminRoleCode,
} from "@/lib/admin/role-catalog";
import { ensureRoleWithPermissions } from "@/lib/admin/role-provisioning";
import { getAdminSession, type AdminSession } from "@/lib/admin/authorization";
import { getAdminRecoveryRedirectUrl } from "@/lib/admin/recovery-redirect";
import { createSupabaseAdminClient } from "@/lib/supabase/admin-client";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class AdminManagementError extends Error {}

export type AdminUserFilters = {
  query?: string;
  role?: string;
  status?: string;
};

export type AdminUserListItem = {
  id: string;
  email: string;
  fullName: string;
  status: string;
  createdAt: string;
  lastLoginAt: string | null;
  presence: {
    isOnline: boolean;
    lastActiveAt: string | null;
  };
  roleCodes: string[];
  eventAssignments: Array<{ id: string; name: string }>;
};

export type AdminEventOption = {
  id: string;
  name: string;
  status: string;
};

export type AdminAuditItem = {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
  actorName: string | null;
};

export type AdminUserProfile = {
  id: string;
  email: string;
  fullName: string;
  status: string;
  createdAt: string;
  lastLoginAt: string | null;
  roleCodes: string[];
};

function isSuperAdminActor(actor: AdminSession | null): actor is AdminSession {
  return Boolean(actor && isSuperAdminRole(actor.roleCodes));
}

async function requireSuperAdminActor(
  actor: AdminSession | null,
): Promise<AdminSession> {
  if (!isSuperAdminActor(actor)) {
    throw new AdminManagementError(
      "Akses ditolak. Hanya Super Admin yang dapat mengelola administrator.",
    );
  }
  return actor;
}

async function actorIsStillSuperAdmin(
  transaction: Prisma.TransactionClient,
  actorAdminUserId: string,
): Promise<boolean> {
  const actor = await transaction.adminUser.findFirst({
    where: {
      id: actorAdminUserId,
      status: "active",
      userRoles: { some: { role: { code: SUPER_ADMIN_ROLE } } },
    },
    select: { id: true },
  });
  return Boolean(actor);
}

async function recordAdminAudit(
  transaction: Prisma.TransactionClient,
  input: {
    actorAdminUserId: string;
    action: string;
    entityId?: string;
    metadata?: Prisma.InputJsonObject;
  },
): Promise<void> {
  await transaction.auditLog.create({
    data: {
      actorAdminUserId: input.actorAdminUserId,
      action: input.action,
      entityType: "admin_user",
      entityId: input.entityId,
      metadata: input.metadata ?? {},
    },
  });
}

async function validateEventIds(eventIds: readonly string[]): Promise<void> {
  if (eventIds.length === 0) return;
  const events = await eventPrisma.event.findMany({
    where: { id: { in: [...eventIds] } },
    select: { id: true },
  });
  if (events.length !== eventIds.length) {
    throw new AdminManagementError(
      "Satu atau lebih Event yang dipilih tidak tersedia.",
    );
  }
}

async function readEventAssignments(adminUserId: string): Promise<string[]> {
  const assignments = await eventPrisma.eventStaffAssignment.findMany({
    where: { adminUserId },
    select: { eventId: true },
    orderBy: [{ assignedAt: "asc" }, { eventId: "asc" }],
  });
  return assignments.map(({ eventId }) => eventId);
}

async function replaceEventAssignments(
  adminUserId: string,
  assignedByAdminUserId: string,
  eventIds: readonly string[],
): Promise<void> {
  await eventPrisma.$transaction(async (transaction) => {
    await transaction.eventStaffAssignment.deleteMany({
      where: { adminUserId },
    });
    if (eventIds.length > 0) {
      await transaction.eventStaffAssignment.createMany({
        data: eventIds.map((eventId) => ({
          eventId,
          adminUserId,
          assignedByAdminUserId,
        })),
        skipDuplicates: true,
      });
    }
  });
}

async function removeCreatedAdminAccount(
  adminUserId: string,
  actorAdminUserId: string,
): Promise<void> {
  await cmsPrisma.$transaction(async (transaction) => {
    await transaction.adminUserRole.deleteMany({ where: { adminUserId } });
    await transaction.adminUser.delete({ where: { id: adminUserId } });
    await recordAdminAudit(transaction, {
      actorAdminUserId,
      action: "admin_invitation_compensated",
      entityId: adminUserId,
      metadata: { reason: "event_assignment_failed" },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function getAdminManagementPageData(
  filters: AdminUserFilters,
): Promise<{ users: AdminUserListItem[]; events: AdminEventOption[] }> {
  await requireSuperAdminActor(await getAdminSession());

  const query = filters.query?.trim().slice(0, 120) ?? "";
  const role = filters.role?.trim() ?? "";
  const status = filters.status?.trim() ?? "";
  const now = new Date();
  const users = await cmsPrisma.adminUser.findMany({
    where: {
      ...(query
        ? {
            OR: [
              { fullName: { contains: query, mode: "insensitive" } },
              { email: { contains: query, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(role ? { userRoles: { some: { role: { code: role } } } } : {}),
      ...(isAdminAccountStatus(status) ? { status } : {}),
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      status: true,
      createdAt: true,
      lastLoginAt: true,
      lastActiveAt: true,
      presenceSessions: {
        where: {
          expiresAt: { gt: now },
          lastHeartbeatAt: {
            gte: new Date(now.getTime() - ADMIN_PRESENCE_ONLINE_WINDOW_MS),
            lte: now,
          },
        },
        select: { sessionHash: true },
        take: 1,
      },
      userRoles: { select: { role: { select: { code: true } } } },
    },
    orderBy: [{ createdAt: "desc" }, { email: "asc" }],
  });

  const eventAdminIds = users
    .filter((user) =>
      user.userRoles.some(({ role: assignedRole }) =>
        assignedRole.code === EVENT_ADMIN_ROLE,
      ),
    )
    .map(({ id }) => id);
  const assignments = eventAdminIds.length > 0
    ? await eventPrisma.eventStaffAssignment.findMany({
        where: { adminUserId: { in: eventAdminIds } },
        select: { adminUserId: true, eventId: true },
        orderBy: [{ assignedAt: "asc" }, { eventId: "asc" }],
      })
    : [];
  const eventIds = [...new Set(assignments.map(({ eventId }) => eventId))];
  const events = eventIds.length > 0
    ? await eventPrisma.event.findMany({
        where: { id: { in: eventIds } },
        select: { id: true, name: true, status: true },
      })
    : [];
  const eventById = new Map(events.map((event) => [event.id, event]));
  const eventIdsByAdminId = new Map<string, string[]>();
  for (const assignment of assignments) {
    const assigned = eventIdsByAdminId.get(assignment.adminUserId) ?? [];
    assigned.push(assignment.eventId);
    eventIdsByAdminId.set(assignment.adminUserId, assigned);
  }
  const eventOptions = await eventPrisma.event.findMany({
    select: { id: true, name: true, status: true },
    orderBy: [{ startsAt: "desc" }, { name: "asc" }],
  });

  return {
    users: users.map((user) => ({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      status: user.status,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      presence: getAdminPresenceState(
        user.status,
        user.presenceSessions.length,
        user.lastActiveAt,
        now,
      ),
      roleCodes: user.userRoles.map(({ role: assignedRole }) => assignedRole.code),
      eventAssignments: (eventIdsByAdminId.get(user.id) ?? []).flatMap(
        (eventId) => {
          const event = eventById.get(eventId);
          return event ? [{ id: event.id, name: event.name }] : [];
        },
      ),
    })),
    events: eventOptions,
  };
}

export async function getAdminUserProfile(
  adminUserId: string,
): Promise<AdminUserProfile | null> {
  await requireSuperAdminActor(await getAdminSession());
  if (!isValidAdminUserId(adminUserId)) return null;

  const user = await cmsPrisma.adminUser.findUnique({
    where: { id: adminUserId },
    select: {
      id: true,
      email: true,
      fullName: true,
      status: true,
      createdAt: true,
      lastLoginAt: true,
      userRoles: { select: { role: { select: { code: true } } } },
    },
  });
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    roleCodes: user.userRoles.map(({ role }) => role.code),
  };
}

export async function getAdminUserAuditHistory(
  adminUserId: string,
): Promise<AdminAuditItem[]> {
  await requireSuperAdminActor(await getAdminSession());
  if (!isValidAdminUserId(adminUserId)) {
    throw new AdminManagementError("Administrator tidak ditemukan.");
  }

  const adminUser = await cmsPrisma.adminUser.findUnique({
    where: { id: adminUserId },
    select: { id: true },
  });
  if (!adminUser) throw new AdminManagementError("Administrator tidak ditemukan.");

  const logs = await cmsPrisma.auditLog.findMany({
    where: {
      OR: [
        { actorAdminUserId: adminUserId },
        { entityId: adminUserId },
      ],
    },
    select: {
      id: true,
      action: true,
      entityType: true,
      createdAt: true,
      actor: { select: { fullName: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
  });

  return logs.map((log) => ({
    id: log.id.toString(),
    action: log.action,
    entityType: log.entityType,
    createdAt: log.createdAt.toISOString(),
    actorName: log.actor?.fullName ?? null,
  }));
}

export async function createAdminAccount(
  input: {
    email: unknown;
    fullName: unknown;
    roleCode: unknown;
    status: unknown;
    eventIds: readonly unknown[];
  },
): Promise<void> {
  const actor = await requireSuperAdminActor(await getAdminSession());
  const account = validateAdminUserInput(input);
  const duplicate = await cmsPrisma.adminUser.findUnique({
    where: { email: account.email },
    select: { id: true },
  });
  if (duplicate) {
    throw new AdminManagementError("Email tersebut sudah terdaftar sebagai administrator.");
  }
  await validateEventIds(account.eventIds);

  const supabase = createSupabaseAdminClient();
  const redirectTo = await getAdminRecoveryRedirectUrl();
  const invitation = await supabase.auth.admin.inviteUserByEmail(
    account.email,
    {
      data: { full_name: account.fullName },
      redirectTo,
    },
  );
  if (invitation.error || !invitation.data.user?.id) {
    await cmsPrisma.auditLog.create({
      data: {
        actorAdminUserId: actor.id,
        action: "admin_user_invitation_failed",
        entityType: "admin_user",
        metadata: { provider: "supabase_auth" },
      },
    });
    throw new AdminManagementError(
      "Undangan tidak dapat dibuat. Periksa email atau status Supabase Auth.",
    );
  }

  const authUserId = invitation.data.user.id;
  let adminUserId: string | null = null;
  try {
    const created = await cmsPrisma.$transaction(async (transaction) => {
      if (!await actorIsStillSuperAdmin(transaction, actor.id)) {
        throw new AdminManagementError(
          "Akses Super Admin berubah. Silakan masuk kembali.",
        );
      }
      const role = await ensureRoleWithPermissions(
        transaction,
        account.roleCode,
      );
      const adminUser = await transaction.adminUser.create({
        data: {
          authUserId,
          email: account.email,
          fullName: account.fullName,
          status: "inactive",
          userRoles: {
            create: {
              roleId: role.id,
              assignedByAdminUserId: actor.id,
            },
          },
        },
        select: { id: true },
      });
      await recordAdminAudit(transaction, {
        actorAdminUserId: actor.id,
        action: "admin_user_invited",
        entityId: adminUser.id,
        metadata: {
          roleCode: account.roleCode,
          requestedStatus: account.status,
        },
      });
      return adminUser;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    adminUserId = created.id;

    if (account.roleCode === EVENT_ADMIN_ROLE) {
      await replaceEventAssignments(
        created.id,
        actor.id,
        account.eventIds,
      );
    }

    await cmsPrisma.$transaction(async (transaction) => {
      if (!await actorIsStillSuperAdmin(transaction, actor.id)) {
        throw new AdminManagementError(
          "Akses Super Admin berubah. Akun undangan tetap nonaktif.",
        );
      }
      const updated = await transaction.adminUser.updateMany({
        where: { id: created.id, status: "inactive" },
        data: { status: account.status },
      });
      if (updated.count !== 1) {
        throw new AdminManagementError(
          "Status akun berubah saat proses undangan. Akun tetap nonaktif.",
        );
      }
      if (account.status === "active") {
        await recordAdminAudit(transaction, {
          actorAdminUserId: actor.id,
          action: "admin_user_activated",
          entityId: created.id,
          metadata: { reason: "invitation_created" },
        });
      }
      if (account.eventIds.length > 0) {
        await recordAdminAudit(transaction, {
          actorAdminUserId: actor.id,
          action: "admin_user_event_assignments_updated",
          entityId: created.id,
          metadata: { eventIds: account.eventIds },
        });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    let compensationFailed = false;
    if (adminUserId) {
      try {
        await removeCreatedAdminAccount(adminUserId, actor.id);
      } catch {
        compensationFailed = true;
      }
      try {
        await eventPrisma.eventStaffAssignment.deleteMany({
          where: { adminUserId },
        });
      } catch {
        compensationFailed = true;
      }
    }
    const deletion = await supabase.auth.admin.deleteUser(authUserId);
    if (deletion.error) compensationFailed = true;
    if (compensationFailed) {
      console.error("Admin invitation compensation did not fully complete.");
      throw new AdminManagementError(
        "Undangan gagal diselesaikan dan kompensasi tidak tuntas. Akun tetap dibatasi; periksa status akun dan assignment sebelum mencoba lagi.",
      );
    }
    if (error instanceof AdminManagementError) throw error;
    throw new AdminManagementError(
      "Undangan gagal diselesaikan. Tidak ada password atau token yang disimpan.",
    );
  }
}

export async function updateAdminAccount(
  adminUserId: string,
  input: {
    email: unknown;
    fullName: unknown;
    roleCode: unknown;
    status: unknown;
    eventIds: readonly unknown[];
    eventAssignmentsProvided: boolean;
  },
): Promise<void> {
  const actor = await requireSuperAdminActor(await getAdminSession());
  if (!isValidAdminUserId(adminUserId)) {
    throw new AdminManagementError("Administrator tidak ditemukan.");
  }
  if (typeof input.fullName !== "string") {
    throw new AdminManagementError("Masukkan nama lengkap administrator.");
  }
  const fullName = input.fullName.trim();
  if (!fullName || fullName.length > 160) {
    throw new AdminManagementError("Nama administrator harus berisi 1–160 karakter.");
  }
  if (typeof input.email !== "string") {
    throw new AdminManagementError("Masukkan alamat email administrator.");
  }
  const email = input.email.trim().toLowerCase();
  if (email.length > 320 || !EMAIL_PATTERN.test(email)) {
    throw new AdminManagementError("Masukkan alamat email yang valid.");
  }
  if (!isAdminAccountStatus(input.status)) {
    throw new AdminManagementError("Pilih status akun yang valid.");
  }
  const status = input.status;

  const target = await cmsPrisma.adminUser.findUnique({
    where: { id: adminUserId },
    select: {
      id: true,
      email: true,
      fullName: true,
      authUserId: true,
      status: true,
      userRoles: { select: { role: { select: { id: true, code: true } } } },
    },
  });
  if (!target) throw new AdminManagementError("Administrator tidak ditemukan.");

  const roleCodes = target.userRoles.map(({ role }) => role.code);
  const isTargetSuperAdmin = isSuperAdminRole(roleCodes);
  if (target.status === "active" && status !== "active") {
    const activeSuperAdminCount = isTargetSuperAdmin
      ? await cmsPrisma.adminUser.count({
          where: {
            status: "active",
            userRoles: { some: { role: { code: SUPER_ADMIN_ROLE } } },
          },
        })
      : 0;
    const blockReason = getAdminEditStatusBlockReason({
      actorAdminUserId: actor.id,
      targetAdminUserId: target.id,
      targetRoleCodes: roleCodes,
      currentStatus: target.status,
      requestedStatus: status,
      activeSuperAdminCount,
    });

    if (blockReason === "self") {
      throw new AdminManagementError(
        "Super Admin tidak dapat menonaktifkan dirinya sendiri.",
      );
    }
    if (blockReason === "last_super_admin") {
      throw new AdminManagementError(
        "Super Admin aktif terakhir tidak dapat dinonaktifkan.",
      );
    }
    if (blockReason === "super_admin") {
      throw new AdminManagementError(
        "Akses Super Admin tidak dapat dicabut melalui halaman ini.",
      );
    }
    throw new AdminManagementError(
      "Perubahan status menjadi nonaktif harus melalui alur Cabut Akses dengan konfirmasi.",
    );
  }

  const currentManagedRoles = roleCodes.filter(
    (code) => code === CMS_EDITOR_ROLE || code === EVENT_ADMIN_ROLE,
  );
  if (currentManagedRoles.length > 1) {
    throw new AdminManagementError(
      "Akun memiliki beberapa role utama; perbaiki pemetaan role sebelum mengubahnya.",
    );
  }
  if (isTargetSuperAdmin && input.roleCode) {
    throw new AdminManagementError(
      "Role Super Admin hanya dapat diubah melalui prosedur keamanan khusus.",
    );
  }

  const legacyRoles = roleCodes.filter((code) => !isManagedAdminRole(code));
  const currentManagedRole =
    currentManagedRoles[0] as AssignableAdminRoleCode | undefined;
  let requestedRole = currentManagedRole;
  if (input.roleCode !== undefined && input.roleCode !== null && input.roleCode !== "") {
    if (
      input.roleCode !== CMS_EDITOR_ROLE &&
      input.roleCode !== EVENT_ADMIN_ROLE
    ) {
      throw new AdminManagementError("Pilih role CMS Editor atau Event Admin.");
    }
    requestedRole = input.roleCode;
  }
  if (legacyRoles.length > 0 && requestedRole !== currentManagedRole) {
    throw new AdminManagementError(
      "Role legacy akun ini dipertahankan. Pemetaan role harus disetujui sebelum diganti.",
    );
  }

  const duplicate = email === target.email
    ? null
    : await cmsPrisma.adminUser.findUnique({
        where: { email },
        select: { id: true },
      });
  if (duplicate) {
    throw new AdminManagementError("Email tersebut sudah digunakan administrator lain.");
  }

  const changesEventAssignments =
    !isTargetSuperAdmin &&
    (currentManagedRole === EVENT_ADMIN_ROLE ||
      requestedRole === EVENT_ADMIN_ROLE);
  const rawEventIds = input.eventIds;
  if (
    rawEventIds.some(
      (eventId) =>
        typeof eventId !== "string" || !UUID_PATTERN.test(eventId),
    )
  ) {
    throw new AdminManagementError("Pilih penugasan Event yang valid.");
  }
  const requestedEventIds = [...new Set(rawEventIds)] as string[];
  const shouldSyncEventAssignments = changesEventAssignments &&
    (input.eventAssignmentsProvided || requestedRole !== currentManagedRole);
  const previousEventIds = changesEventAssignments
    ? await readEventAssignments(adminUserId)
    : [];
  const nextEventIds = shouldSyncEventAssignments
    ? requestedRole === EVENT_ADMIN_ROLE
      ? requestedEventIds
      : []
    : previousEventIds;
  await validateEventIds(nextEventIds);

  let eventAssignmentsChanged = false;
  let authEmailChanged = false;
  const supabase = createSupabaseAdminClient();

  try {
    if (
      shouldSyncEventAssignments &&
      (previousEventIds.length !== nextEventIds.length ||
        previousEventIds.some((id, index) => id !== nextEventIds[index]))
    ) {
      await replaceEventAssignments(adminUserId, actor.id, nextEventIds);
      eventAssignmentsChanged = true;
    }

    if (email !== target.email) {
      if (!target.authUserId) {
        throw new AdminManagementError(
          "Email tidak dapat diubah sebelum identitas Supabase Auth diverifikasi.",
        );
      }
      const currentAuth = await supabase.auth.admin.getUserById(
        target.authUserId,
      );
      if (
        currentAuth.error ||
        currentAuth.data.user?.email?.trim().toLowerCase() !== target.email
      ) {
        throw new AdminManagementError(
          "Email CMS dan identitas Supabase Auth tidak cocok.",
        );
      }
      const authUpdate = await supabase.auth.admin.updateUserById(
        target.authUserId,
        { email },
      );
      if (authUpdate.error) {
        throw new AdminManagementError(
          "Email Supabase Auth tidak dapat diperbarui.",
        );
      }
      authEmailChanged = true;
    }

    await cmsPrisma.$transaction(async (transaction) => {
      if (!await actorIsStillSuperAdmin(transaction, actor.id)) {
        throw new AdminManagementError(
          "Akses Super Admin berubah. Silakan masuk kembali.",
        );
      }

      const current = await transaction.adminUser.findUnique({
        where: { id: adminUserId },
        select: {
          email: true,
          fullName: true,
          status: true,
          authUserId: true,
          userRoles: { select: { role: { select: { id: true, code: true } } } },
        },
      });
      if (!current) throw new AdminManagementError("Administrator tidak ditemukan.");

      const currentRoleCodes = current.userRoles.map(({ role }) => role.code);
      const sortedCurrentRoleCodes = [...currentRoleCodes].sort();
      const sortedPreviousRoleCodes = [...roleCodes].sort();
      if (
        current.email !== target.email ||
        current.fullName !== target.fullName ||
        current.status !== target.status ||
        current.authUserId !== target.authUserId ||
        sortedCurrentRoleCodes.join("\0") !== sortedPreviousRoleCodes.join("\0")
      ) {
        throw new AdminManagementError(
          "Akun berubah selama proses. Muat ulang halaman sebelum menyimpan.",
        );
      }
      const currentlySuper = isSuperAdminRole(currentRoleCodes);
      if (
        currentlySuper &&
        current.status === "active" &&
        status !== "active"
      ) {
        const activeSuperAdmins = await transaction.adminUser.count({
          where: {
            status: "active",
            userRoles: { some: { role: { code: SUPER_ADMIN_ROLE } } },
          },
        });
        if (activeSuperAdmins <= 1) {
          throw new AdminManagementError(
            "Super Admin aktif terakhir tidak dapat dinonaktifkan.",
          );
        }
      }

      const updated = await transaction.adminUser.update({
        where: { id: adminUserId },
        data: { email, fullName, status },
      });

      if (!currentlySuper && requestedRole && requestedRole !== currentManagedRole) {
        const previousRoleIds = current.userRoles
          .filter(({ role }) =>
            role.code === CMS_EDITOR_ROLE || role.code === EVENT_ADMIN_ROLE,
          )
          .map(({ role }) => role.id);
        if (previousRoleIds.length > 0) {
          await transaction.adminUserRole.deleteMany({
            where: {
              adminUserId,
              roleId: { in: previousRoleIds },
            },
          });
        }
        const role = await ensureRoleWithPermissions(transaction, requestedRole);
        await transaction.adminUserRole.create({
          data: {
            adminUserId,
            roleId: role.id,
            assignedByAdminUserId: actor.id,
          },
        });
      }

      const changedFields = [
        ...(target.email !== email ? ["email"] : []),
        ...(target.fullName !== fullName ? ["full_name"] : []),
        ...(target.status !== status ? ["status"] : []),
      ];
      if (changedFields.length > 0) {
        await recordAdminAudit(transaction, {
          actorAdminUserId: actor.id,
          action: "admin_user_updated",
          entityId: updated.id,
          metadata: { changedFields },
        });
      }
      if (!currentlySuper && requestedRole !== currentManagedRole) {
        await recordAdminAudit(transaction, {
          actorAdminUserId: actor.id,
          action: "admin_user_role_changed",
          entityId: updated.id,
          metadata: {
            previousRole: currentManagedRole ?? null,
            roleCode: requestedRole ?? null,
          },
        });
      }
      if (target.status !== status) {
        await recordAdminAudit(transaction, {
          actorAdminUserId: actor.id,
          action: status === "active"
            ? "admin_user_activated"
            : "admin_user_deactivated",
          entityId: updated.id,
          metadata: {},
        });
      }
      if (eventAssignmentsChanged) {
        await recordAdminAudit(transaction, {
          actorAdminUserId: actor.id,
          action: "admin_user_event_assignments_updated",
          entityId: updated.id,
          metadata: { eventIds: nextEventIds },
        });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    let compensationFailed = false;
    if (eventAssignmentsChanged) {
      try {
        await replaceEventAssignments(
          adminUserId,
          actor.id,
          previousEventIds,
        );
      } catch {
        compensationFailed = true;
      }
    }
    if (authEmailChanged && target.authUserId) {
      const rollback = await supabase.auth.admin.updateUserById(
        target.authUserId,
        { email: target.email },
      );
      if (rollback.error) compensationFailed = true;
    }
    if (compensationFailed) {
      console.error("Admin account update compensation did not fully complete.");
      throw new AdminManagementError(
        "Perubahan akun gagal dan kompensasi tidak tuntas. Verifikasi identitas, email, dan penugasan sebelum mencoba kembali.",
      );
    }
    if (error instanceof AdminManagementError) throw error;
    throw new AdminManagementError(
      "Perubahan administrator gagal. Tidak ada perubahan konten atau data publikasi.",
    );
  }
}

export async function requestAdminPasswordReset(
  adminUserId: string,
): Promise<void> {
  const actor = await requireSuperAdminActor(await getAdminSession());
  if (!isValidAdminUserId(adminUserId)) {
    throw new AdminManagementError("Administrator tidak ditemukan.");
  }

  const target = await cmsPrisma.adminUser.findUnique({
    where: { id: adminUserId },
    select: { id: true, email: true, authUserId: true },
  });
  if (!target || !target.authUserId) {
    throw new AdminManagementError(
      "Identitas Supabase Auth administrator belum terverifikasi.",
    );
  }
  const redirectTo = await getAdminRecoveryRedirectUrl();

  const audit = await cmsPrisma.$transaction(async (transaction) => {
    if (!await actorIsStillSuperAdmin(transaction, actor.id)) {
      throw new AdminManagementError(
        "Akses Super Admin berubah. Silakan masuk kembali.",
      );
    }
    return transaction.auditLog.create({
      data: {
        actorAdminUserId: actor.id,
        action: "admin_password_reset_requested",
        entityType: "admin_user",
        entityId: target.id,
        metadata: { deliveryStatus: "pending" },
      },
      select: { id: true },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  const result = await createSupabaseAdminClient().auth.resetPasswordForEmail(
    target.email,
    { redirectTo },
  );
  const deliveryStatus = result.error ? "failed" : "sent";
  await cmsPrisma.auditLog.update({
    where: { id: audit.id },
    data: { metadata: { deliveryStatus } },
  });
  if (result.error) {
    throw new AdminManagementError(
      "Permintaan reset password tidak dapat dikirim. Silakan coba kembali.",
    );
  }
}

export async function revokeAdminAccountAccess(
  adminUserId: string,
  confirmed: boolean,
): Promise<void> {
  const actor = await requireSuperAdminActor(await getAdminSession());
  if (!confirmed) {
    throw new AdminManagementError(
      "Konfirmasi pencabutan akses harus dicentang.",
    );
  }
  if (!isValidAdminUserId(adminUserId)) {
    throw new AdminManagementError("Administrator tidak ditemukan.");
  }

  await cmsPrisma.$transaction(async (transaction) => {
    if (!await actorIsStillSuperAdmin(transaction, actor.id)) {
      throw new AdminManagementError(
        "Akses Super Admin berubah. Silakan masuk kembali.",
      );
    }

    const target = await transaction.adminUser.findUnique({
      where: { id: adminUserId },
      select: {
        id: true,
        status: true,
        userRoles: { select: { role: { select: { code: true } } } },
      },
    });
    if (!target) {
      throw new AdminManagementError("Administrator tidak ditemukan.");
    }
    if (target.status !== "active") {
      throw new AdminManagementError(
        "Akun administrator ini tidak sedang aktif.",
      );
    }

    const roleCodes = target.userRoles.map(({ role }) => role.code);
    const activeSuperAdminCount = isSuperAdminRole(roleCodes)
      ? await transaction.adminUser.count({
          where: {
            status: "active",
            userRoles: { some: { role: { code: SUPER_ADMIN_ROLE } } },
          },
        })
      : 0;
    const blockReason = getAdminAccessRevocationBlockReason({
      actorAdminUserId: actor.id,
      targetAdminUserId: target.id,
      targetRoleCodes: roleCodes,
      activeSuperAdminCount,
    });
    if (blockReason === "self") {
      throw new AdminManagementError(
        "Anda tidak dapat mencabut akses akun sendiri.",
      );
    }
    if (blockReason === "last_super_admin") {
      throw new AdminManagementError(
        "Super Admin aktif terakhir tidak dapat dicabut aksesnya.",
      );
    }
    if (blockReason === "super_admin") {
      throw new AdminManagementError(
        "Akses Super Admin tidak dapat dicabut melalui halaman ini.",
      );
    }

    const updated = await transaction.adminUser.updateMany({
      where: { id: target.id, status: "active" },
      data: { status: "suspended" },
    });
    if (updated.count !== 1) {
      throw new AdminManagementError(
        "Status administrator berubah. Muat ulang halaman sebelum mencoba kembali.",
      );
    }

    await recordAdminAudit(transaction, {
      actorAdminUserId: actor.id,
      action: "admin_user_access_revoked",
      entityId: target.id,
      metadata: {
        previousStatus: target.status,
        status: "suspended",
        authIdentityPreserved: true,
      },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function restoreAdminAccountAccess(
  adminUserId: string,
  confirmed: boolean,
): Promise<void> {
  const actor = await requireSuperAdminActor(await getAdminSession());
  if (!confirmed) {
    throw new AdminManagementError(
      "Konfirmasi pemulihan akses harus dicentang.",
    );
  }
  if (!isValidAdminUserId(adminUserId)) {
    throw new AdminManagementError("Administrator tidak ditemukan.");
  }

  await cmsPrisma.$transaction(async (transaction) => {
    if (!await actorIsStillSuperAdmin(transaction, actor.id)) {
      throw new AdminManagementError(
        "Akses Super Admin berubah. Silakan masuk kembali.",
      );
    }

    const target = await transaction.adminUser.findUnique({
      where: { id: adminUserId },
      select: { id: true, status: true },
    });
    if (!target) {
      throw new AdminManagementError("Administrator tidak ditemukan.");
    }
    if (target.status !== "suspended") {
      throw new AdminManagementError(
        "Hanya akun yang aksesnya dicabut yang dapat dipulihkan.",
      );
    }

    const updated = await transaction.adminUser.updateMany({
      where: { id: target.id, status: "suspended" },
      data: { status: "active" },
    });
    if (updated.count !== 1) {
      throw new AdminManagementError(
        "Status administrator berubah. Muat ulang halaman sebelum mencoba kembali.",
      );
    }

    await recordAdminAudit(transaction, {
      actorAdminUserId: actor.id,
      action: "admin_user_access_restored",
      entityId: target.id,
      metadata: {
        previousStatus: "suspended",
        status: "active",
        authIdentityPreserved: true,
      },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
