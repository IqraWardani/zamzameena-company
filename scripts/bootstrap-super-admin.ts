import { createClient } from "@supabase/supabase-js";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../generated/cms";
import { ensureRoleWithPermissions } from "../lib/admin/role-provisioning";
import { SUPER_ADMIN_ROLE } from "../lib/admin/role-catalog";
import { assertCmsTestEnvironment } from "../lib/config/cms-test-environment";
import { getCmsDatabaseUrl } from "../lib/config/database";

function prompt(label: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdin.setRawMode) {
    throw new Error("Super Admin bootstrap requires an interactive terminal.");
  }

  process.stdout.write(label);
  process.stdin.setEncoding("utf8");
  process.stdin.setRawMode(true);
  process.stdin.resume();

  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error?: Error) => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === "\u0003") {
          finish(new Error("Super Admin bootstrap cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
          process.stdout.write("\b \b");
          continue;
        }
        value += character;
        process.stdout.write(character);
      }
    };

    process.stdin.on("data", onData);
  });
}

async function bootstrapSuperAdmin(): Promise<void> {
  if (process.env.CMS_TEST_MODE !== "1") {
    throw new Error("Super Admin bootstrap is available only in CMS-test mode.");
  }
  assertCmsTestEnvironment(process.env);

  const email = (await prompt("Existing administrator email: "))
    .trim()
    .toLowerCase();
  const authUserId = (await prompt("Verified local Supabase Auth user UUID: "))
    .trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    throw new Error("Enter a valid email address (maximum 320 characters).");
  }
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(authUserId)
  ) {
    throw new Error("Enter the verified UUID of the existing local Auth user.");
  }
  if (
    (await prompt("Type PROMOTE EXISTING ADMIN to confirm: ")) !==
    "PROMOTE EXISTING ADMIN"
  ) {
    throw new Error("Super Admin bootstrap was not confirmed.");
  }

  const supabaseUrl = process.env.CMS_SUPABASE_URL;
  const secretKey = process.env.CMS_SUPABASE_SECRET_KEY;
  if (!supabaseUrl || !secretKey) {
    throw new Error("Local CMS-test Supabase Auth is not configured.");
  }
  const supabase = createClient(supabaseUrl, secretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
  const authIdentity = await supabase.auth.admin.getUserById(authUserId);
  if (
    authIdentity.error ||
    authIdentity.data.user?.email?.trim().toLowerCase() !== email
  ) {
    throw new Error("The Auth UUID and email do not identify the same local account.");
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: getCmsDatabaseUrl() }),
  });
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const target = await transaction.adminUser.findUnique({
        where: { email },
        select: {
          id: true,
          authUserId: true,
          status: true,
          userRoles: { select: { role: { select: { code: true } } } },
        },
      });
      if (!target || target.userRoles.length === 0) {
        throw new Error("The selected identity is not an existing administrator.");
      }
      if (target.status !== "active") {
        throw new Error("Only an active existing administrator can be promoted.");
      }
      if (target.authUserId && target.authUserId !== authUserId) {
        throw new Error("The existing admin row is linked to a different Auth identity.");
      }

      const linkedIdentity = await transaction.adminUser.findUnique({
        where: { authUserId },
        select: { id: true },
      });
      if (linkedIdentity && linkedIdentity.id !== target.id) {
        throw new Error("The Auth identity is linked to another administrator.");
      }

      const previousRoles = target.userRoles.map(({ role }) => role.code);
      const superAdminRole = await ensureRoleWithPermissions(
        transaction,
        SUPER_ADMIN_ROLE,
      );
      await transaction.adminUser.update({
        where: { id: target.id },
        data: { authUserId },
      });
      await transaction.adminUserRole.upsert({
        where: {
          adminUserId_roleId: {
            adminUserId: target.id,
            roleId: superAdminRole.id,
          },
        },
        create: {
          adminUserId: target.id,
          roleId: superAdminRole.id,
        },
        update: {},
      });

      const legacyOperatorRole = await transaction.role.findUnique({
        where: { code: "admin_operator" },
        select: { id: true },
      });
      if (legacyOperatorRole) {
        await transaction.adminUserRole.deleteMany({
          where: {
            adminUserId: target.id,
            roleId: legacyOperatorRole.id,
          },
        });
      }

      await transaction.auditLog.create({
        data: {
          action: "admin_user_promoted_to_super_admin",
          entityType: "admin_user",
          entityId: target.id,
          metadata: {
            provisioningMethod: "explicit_cms_test_bootstrap",
            previousRoles,
          },
        },
      });
      return { alreadySuperAdmin: previousRoles.includes(SUPER_ADMIN_ROLE) };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15_000,
      timeout: 30_000,
    });

    console.log(
      result.alreadySuperAdmin
        ? "The verified account already has Super Admin access."
        : "The verified existing account was promoted to Super Admin.",
    );
  } finally {
    await prisma.$disconnect();
  }
}

bootstrapSuperAdmin().catch((error: unknown) => {
  const message = error instanceof Error
    ? error.message
    : "Super Admin bootstrap failed.";
  console.error(
    `Super Admin bootstrap failed: ${message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]")}`,
  );
  process.exitCode = 1;
});
