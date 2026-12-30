import { Prisma } from "@/generated/cms";
import {
  ADMIN_PERMISSION_CATALOG,
  ASSIGNABLE_ADMIN_ROLES,
  SUPER_ADMIN_ROLE,
  type AssignableAdminRoleCode,
} from "@/lib/admin/role-catalog";

export async function ensureRoleWithPermissions(
  transaction: Prisma.TransactionClient,
  roleCode: AssignableAdminRoleCode | typeof SUPER_ADMIN_ROLE,
) {
  const definition = roleCode === SUPER_ADMIN_ROLE
    ? {
        name: "Super Admin",
        description: "Akses penuh ke seluruh dashboard dan administrasi.",
        permissions: ADMIN_PERMISSION_CATALOG,
      }
    : ASSIGNABLE_ADMIN_ROLES[roleCode];

  const role = await transaction.role.upsert({
    where: { code: roleCode },
    create: {
      code: roleCode,
      name: definition.name,
      description: definition.description,
      isSystem: true,
    },
    update: {
      name: definition.name,
      description: definition.description,
      isSystem: true,
    },
  });
  const permissions = await Promise.all(
    definition.permissions.map((code) =>
      transaction.permission.upsert({
        where: { code },
        create: { code, name: code },
        update: {},
      }),
    ),
  );
  await transaction.rolePermission.createMany({
    data: permissions.map((permission) => ({
      roleId: role.id,
      permissionId: permission.id,
    })),
    skipDuplicates: true,
  });

  return role;
}
