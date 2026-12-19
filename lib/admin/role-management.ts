import "server-only";

import { Prisma } from "@/generated/cms";
import { cmsPrisma as prisma } from "@/lib/db/cms";
import { authorizeAdmin } from "@/lib/admin/access-policy";
import { logAdminAudit } from "@/lib/admin/audit";
import type { AdminSession } from "@/lib/admin/authorization";

async function assertCanManageRoles(actor: AdminSession) {
  const decision = authorizeAdmin(actor, "admin.roles.manage");
  if (!decision.allowed) {
    await logAdminAudit({
      action: "access_denied",
      entityType: "admin_user_role",
      actorAdminUserId: actor.id,
      metadata: { permission: "admin.roles.manage", reason: decision.reason },
    });
    throw new Error("The current administrator is not allowed to manage roles.");
  }
}

async function actorCanManageRoles(
  transaction: Prisma.TransactionClient,
  actorAdminUserId: string,
): Promise<boolean> {
  const actor = await transaction.adminUser.findFirst({
    where: {
      id: actorAdminUserId,
      status: "active",
      userRoles: {
        some: {
          role: {
            permissions: {
              some: {
                permission: { code: "admin.roles.manage" },
              },
            },
          },
        },
      },
    },
    select: { id: true },
  });
  return Boolean(actor);
}

async function recordRoleManagementDenial(actor: AdminSession): Promise<never> {
  await logAdminAudit({
    action: "access_denied",
    entityType: "admin_user_role",
    actorAdminUserId: actor.id,
    metadata: {
      permission: "admin.roles.manage",
      reason: "permission_revoked_during_request",
    },
  });
  throw new Error("The current administrator is not allowed to manage roles.");
}

export async function assignRoleToAdmin(
  actor: AdminSession,
  adminUserId: string,
  roleId: string,
): Promise<void> {
  await assertCanManageRoles(actor);

  const authorized = await prisma.$transaction(async (transaction) => {
    if (!await actorCanManageRoles(transaction, actor.id)) return false;

    const existing = await transaction.adminUserRole.findUnique({
      where: { adminUserId_roleId: { adminUserId, roleId } },
    });
    if (existing) return true;

    await transaction.adminUserRole.create({
      data: {
        adminUserId,
        roleId,
        assignedByAdminUserId: actor.id,
      },
    });
    await transaction.auditLog.create({
      data: {
        actorAdminUserId: actor.id,
        action: "role_assigned",
        entityType: "admin_user_role",
        entityId: adminUserId,
        metadata: { roleId },
      },
    });
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!authorized) await recordRoleManagementDenial(actor);
}

export async function removeRoleFromAdmin(
  actor: AdminSession,
  adminUserId: string,
  roleId: string,
): Promise<void> {
  await assertCanManageRoles(actor);

  const authorized = await prisma.$transaction(async (transaction) => {
    if (!await actorCanManageRoles(transaction, actor.id)) return false;

    const removed = await transaction.adminUserRole.deleteMany({
      where: { adminUserId, roleId },
    });
    if (removed.count === 0) return true;

    await transaction.auditLog.create({
      data: {
        actorAdminUserId: actor.id,
        action: "role_removed",
        entityType: "admin_user_role",
        entityId: adminUserId,
        metadata: { roleId },
      },
    });
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!authorized) await recordRoleManagementDenial(actor);
}
