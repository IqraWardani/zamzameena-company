import "server-only";

import { cookies } from "next/headers";
import { cmsPrisma } from "@/lib/db/cms";
import { getEventPrisma } from "@/lib/db/event";
import { authorizeAdmin, type AdminPrincipal, type AuthorizationDecision } from "@/lib/admin/access-policy";
import { logAdminAudit } from "@/lib/admin/audit";
import { adminSessionCookie, readAdminSessionToken } from "@/lib/admin/session";
import { getAdminSessionRevocationRevision } from "@/lib/admin/session-revocation";
import { isAdminSessionRevisionCurrent } from "@/lib/admin/session-revocation-policy";
import {
  getEffectiveAdminPermissions,
  isSuperAdminRole,
} from "@/lib/admin/role-catalog";

export type AdminSession = Omit<
  AdminPrincipal,
  "eventIds" | "permissions" | "roleCodes"
> & {
  email: string;
  fullName: string;
  permissions: string[];
  roleCodes: string[];
};

function isNextSignal(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("digest" in error)) return false;
  const digest = (error as { digest?: unknown }).digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_") || digest === "DYNAMIC_SERVER_USAGE")
  );
}

export async function getAdminSession(): Promise<AdminSession | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(adminSessionCookie.name)?.value;
    if (!token) return null;

    const claims = await readAdminSessionToken(token);
    if (!claims) return null;

    const adminUser = await cmsPrisma.adminUser.findUnique({
      where: { id: claims.adminUserId },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        userRoles: {
          select: {
            role: {
              select: {
                code: true,
                permissions: {
                  select: {
                    permission: { select: { code: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!adminUser || adminUser.status !== "active") return null;

    const currentSessionRevision =
      await getAdminSessionRevocationRevision(adminUser.id);
    if (
      !isAdminSessionRevisionCurrent(
        claims.sessionRevision,
        currentSessionRevision,
      )
    ) {
      return null;
    }

    const roleCodes = adminUser.userRoles.map(
      (assignment) => assignment.role.code,
    );
    const permissions = getEffectiveAdminPermissions(
      adminUser.userRoles.map((assignment) => ({
        code: assignment.role.code,
        permissions: assignment.role.permissions.map(
          ({ permission }) => permission.code,
        ),
      })),
    );

    return {
      id: adminUser.id,
      email: adminUser.email,
      fullName: adminUser.fullName,
      permissions,
      roleCodes,
    };
  } catch (error) {
    if (isNextSignal(error)) throw error;
    console.error("Failed to retrieve admin session.");
    return null;
  }
}

export async function getAdminEventIds(adminUserId: string): Promise<string[]> {
  const adminUser = await cmsPrisma.adminUser.findFirst({
    where: { id: adminUserId, status: "active" },
    select: { userRoles: { select: { role: { select: { code: true } } } } },
  });
  if (!adminUser) return [];

  if (adminUser.userRoles.some(
    ({ role }) => role.code === "super_admin",
  )) {
    const eventPrisma = getEventPrisma();
    const events = await eventPrisma.event.findMany({
      select: { id: true },
      orderBy: [{ startsAt: "asc" }, { name: "asc" }],
    });
    return events.map(({ id }) => id);
  }

  const eventPrisma = getEventPrisma();
  const assignments = await eventPrisma.eventStaffAssignment.findMany({
    where: { adminUserId },
    select: { eventId: true },
    orderBy: { assignedAt: "asc" },
  });
  return assignments.map(({ eventId }) => eventId);
}

export async function isAdminAuthorizedForEvent(
  adminUserId: string,
  permissionCode: string,
  eventId: string,
  excludeRoleCode?: string,
): Promise<boolean> {
  const authorization = await getCurrentAdminAuthorization(
    adminUserId,
    permissionCode,
    excludeRoleCode,
  );
  if (!authorization.allowed) return false;
  if (authorization.isSuperAdmin) return true;

  const eventPrisma = getEventPrisma();
  const assignment = await eventPrisma.eventStaffAssignment.findUnique({
    where: { eventId_adminUserId: { eventId, adminUserId } },
    select: { eventId: true },
  });
  return Boolean(assignment);
}

async function getCurrentAdminAuthorization(
  adminUserId: string,
  permissionCode: string,
  excludeRoleCode?: string,
): Promise<{ allowed: boolean; isSuperAdmin: boolean }> {
  const adminUser = await cmsPrisma.adminUser.findFirst({
    where: {
      id: adminUserId,
      status: "active",
      ...(excludeRoleCode
        ? {
            NOT: {
              userRoles: { some: { role: { code: excludeRoleCode } } },
            },
          }
        : {}),
    },
    select: {
      userRoles: {
        select: {
          role: {
            select: {
              code: true,
              permissions: {
                select: { permission: { select: { code: true } } },
              },
            },
          },
        },
      },
    },
  });
  if (!adminUser) return { allowed: false, isSuperAdmin: false };

  const roleAssignments = adminUser.userRoles.map(({ role }) => ({
    code: role.code,
    permissions: role.permissions.map(({ permission }) => permission.code),
  }));
  const roleCodes = roleAssignments.map(({ code }) => code);
  if (isSuperAdminRole(roleCodes)) {
    return { allowed: true, isSuperAdmin: true };
  }

  return {
    allowed: getEffectiveAdminPermissions(roleAssignments).includes(
      permissionCode,
    ),
    isSuperAdmin: false,
  };
}

export async function isAdminCurrentlyAuthorized(
  adminUserId: string,
  permissionCode: string,
  excludeRoleCode?: string,
): Promise<boolean> {
  const authorization = await getCurrentAdminAuthorization(
    adminUserId,
    permissionCode,
    excludeRoleCode,
  );
  return authorization.allowed;
}

export async function requireAdminPermission(
  permissionCode: string,
  routeLabel: string,
  eventId?: string,
): Promise<{ session: AdminSession | null; decision: AuthorizationDecision }> {
  const session = await getAdminSession();
  let decision = authorizeAdmin(session, permissionCode);
  if (
    decision.allowed &&
    eventId &&
    session &&
    !isSuperAdminRole(session.roleCodes)
  ) {
    const eventPrisma = getEventPrisma();
    const assignment = await eventPrisma.eventStaffAssignment.findUnique({
      where: {
        eventId_adminUserId: { eventId, adminUserId: session.id },
      },
      select: { eventId: true },
    });
    if (!assignment) {
      decision = { allowed: false, reason: "event_scope_denied" };
    }
  }

  if (session && !decision.allowed) {
    await logAdminAudit({
      action: "access_denied",
      entityType: "admin_route",
      actorAdminUserId: session.id,
      eventId,
      metadata: {
        route: routeLabel,
        permission: permissionCode,
        reason: decision.reason,
      },
    });
  }

  return { session, decision };
}
