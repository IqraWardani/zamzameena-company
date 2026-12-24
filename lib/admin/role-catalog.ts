import { EVENT_PERMISSIONS } from "@/lib/admin/event-validation";
import { MEDIA_PERMISSIONS } from "@/lib/media/validation";

export const SUPER_ADMIN_ROLE = "super_admin";
export const CMS_EDITOR_ROLE = "cms_editor";
export const EVENT_ADMIN_ROLE = "event_admin";

export const MANAGED_ADMIN_ROLE_CODES = [
  SUPER_ADMIN_ROLE,
  CMS_EDITOR_ROLE,
  EVENT_ADMIN_ROLE,
] as const;

export type ManagedAdminRoleCode =
  (typeof MANAGED_ADMIN_ROLE_CODES)[number];

export type AssignableAdminRoleCode =
  | typeof CMS_EDITOR_ROLE
  | typeof EVENT_ADMIN_ROLE;

const eventAdminPermissions = [
  "admin.dashboard.view",
  ...Object.values(EVENT_PERMISSIONS).filter(
    (permission) => permission !== EVENT_PERMISSIONS.create,
  ),
  "sales.read",
  "sales.manage",
] as const;

export const ADMIN_PERMISSION_CATALOG = [
  ...new Set([
    ...eventAdminPermissions,
    EVENT_PERMISSIONS.create,
    MEDIA_PERMISSIONS.read,
    MEDIA_PERMISSIONS.manage,
    "admin.roles.manage",
    "admin.users.manage",
    "admin.audit.read",
  ]),
];

export const ASSIGNABLE_ADMIN_ROLES = {
  [CMS_EDITOR_ROLE]: {
    name: "CMS Editor",
    description: "Mengelola konten CMS tanpa akses ke dashboard Event.",
    permissions: [MEDIA_PERMISSIONS.read, MEDIA_PERMISSIONS.manage],
  },
  [EVENT_ADMIN_ROLE]: {
    name: "Event Admin",
    description: "Mengelola operasional Event sesuai penugasan.",
    permissions: eventAdminPermissions,
  },
} as const satisfies Record<
  AssignableAdminRoleCode,
  { name: string; description: string; permissions: readonly string[] }
>;

export function isSuperAdminRole(
  roleCodes: readonly string[] | undefined,
): boolean {
  return roleCodes?.includes(SUPER_ADMIN_ROLE) ?? false;
}

export function isManagedAdminRole(
  roleCode: string,
): roleCode is ManagedAdminRoleCode {
  return MANAGED_ADMIN_ROLE_CODES.some((code) => code === roleCode);
}

export function getEffectiveAdminPermissions(
  assignments: readonly {
    code: string;
    permissions: readonly string[];
  }[],
): string[] {
  const roleCodes = assignments.map(({ code }) => code);
  const managedRoles = roleCodes.filter(
    (code) => code === CMS_EDITOR_ROLE || code === EVENT_ADMIN_ROLE,
  );
  const permissions = new Set<string>();

  if (isSuperAdminRole(roleCodes)) {
    for (const assignment of assignments) {
      for (const permission of assignment.permissions) {
        permissions.add(permission);
      }
    }
    for (const permission of ADMIN_PERMISSION_CATALOG) {
      permissions.add(permission);
    }
    return [...permissions];
  }

  if (managedRoles.length > 1) return [];

  const relevantAssignments = managedRoles.length > 0
    ? assignments.filter(({ code }) =>
        code === CMS_EDITOR_ROLE || code === EVENT_ADMIN_ROLE,
      )
    : assignments;
  for (const assignment of relevantAssignments) {
    for (const permission of assignment.permissions) {
      permissions.add(permission);
    }
  }
  return [...permissions];
}
