export function getAdminRoleLabel(roleCode: string): string {
  switch (roleCode) {
    case "super_admin":
      return "Super Admin";
    case "cms_editor":
      return "CMS Editor";
    case "event_admin":
      return "Event Admin";
    default:
      return `${roleCode} (legacy)`;
  }
}

export function getAdminRoleLabels(roleCodes: readonly string[]): string[] {
  if (
    roleCodes.includes("admin_operator") &&
    roleCodes.includes("super_admin")
  ) {
    return ["admin operator"];
  }

  return roleCodes.map(getAdminRoleLabel);
}
