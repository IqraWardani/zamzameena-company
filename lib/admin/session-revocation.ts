import "server-only";

import { cmsPrisma } from "@/lib/db/cms";

export const ADMIN_SESSION_REVOCATION_ACTION =
  "admin_sessions_revoked_for_password_reset";

export async function getAdminSessionRevocationRevision(
  adminUserId: string,
): Promise<string | null> {
  const latestRevocation = await cmsPrisma.auditLog.findFirst({
    where: {
      action: ADMIN_SESSION_REVOCATION_ACTION,
      entityType: "admin_user",
      entityId: adminUserId,
    },
    orderBy: { id: "desc" },
    select: { id: true },
  });

  return latestRevocation ? latestRevocation.id.toString() : null;
}
