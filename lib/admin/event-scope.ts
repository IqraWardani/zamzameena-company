import { isSuperAdminRole } from "@/lib/admin/role-catalog";

type AdminEventScope = {
  id: string;
  roleCodes?: readonly string[];
};

export function getAdminEventAssignmentFilter(
  admin: AdminEventScope,
): { eventAssignments?: { some: { adminUserId: string } } } {
  return isSuperAdminRole(admin.roleCodes)
    ? {}
    : { eventAssignments: { some: { adminUserId: admin.id } } };
}
