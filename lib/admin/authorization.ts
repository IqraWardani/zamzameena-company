import "server-only";

import { cookies } from "next/headers";
import { cmsPrisma } from "@/lib/db/cms";
import { eventPrisma } from "@/lib/db/event";
import { authorizeAdmin, type AdminPrincipal, type AuthorizationDecision } from "@/lib/admin/access-policy";
import { logAdminAudit } from "@/lib/admin/audit";
import { adminSessionCookie, readAdminSessionToken } from "@/lib/admin/session";

export type AdminSession = Omit<AdminPrincipal, "eventIds"> & {
  email: string;
  fullName: string;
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

    const permissions = new Set<string>();
    const roleCodes = new Set<string>();
    for (const assignment of adminUser.userRoles) {
      roleCodes.add(assignment.role.code);
      for (const rolePermission of assignment.role.permissions) {
        permissions.add(rolePermission.permission.code);
      }
    }

    return {
      id: adminUser.id,
      email: adminUser.email,
      fullName: adminUser.fullName,
      permissions: [...permissions],
      roleCodes: [...roleCodes],
    };
  } catch (error) {
    if (isNextSignal(error)) throw error;
    console.error("Failed to retrieve admin session.");
    return null;
  }
}

export async function getAdminEventIds(adminUserId: string): Promise<string[]> {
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
  if (
    !await isAdminCurrentlyAuthorized(
      adminUserId,
      permissionCode,
      excludeRoleCode,
    )
  ) {
    return false;
  }

  const assignment = await eventPrisma.eventStaffAssignment.findUnique({
    where: { eventId_adminUserId: { eventId, adminUserId } },
    select: { eventId: true },
  });
  return Boolean(assignment);
}

export async function isAdminCurrentlyAuthorized(
  adminUserId: string,
  permissionCode: string,
  excludeRoleCode?: string,
): Promise<boolean> {
  const adminUser = await cmsPrisma.adminUser.findFirst({
    where: {
      id: adminUserId,
      status: "active",
      userRoles: {
        some: {
          role: {
            permissions: {
              some: { permission: { code: permissionCode } },
            },
          },
        },
      },
      ...(excludeRoleCode
        ? {
            NOT: {
              userRoles: { some: { role: { code: excludeRoleCode } } },
            },
          }
        : {}),
    },
    select: { id: true },
  });
  return Boolean(adminUser);
}

export async function requireAdminPermission(
  permissionCode: string,
  routeLabel: string,
  eventId?: string,
): Promise<{ session: AdminSession | null; decision: AuthorizationDecision }> {
  const session = await getAdminSession();
  let decision = authorizeAdmin(session, permissionCode);
  if (decision.allowed && eventId && session) {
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
