import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient as EventPrismaClient } from "@prisma/client";
import { PrismaClient as CmsPrismaClient } from "../generated/cms";
import {
  getCmsDatabaseUrl,
  getEventDatabaseUrl,
} from "../lib/config/database";

function prompt(label: string, hidden = false): Promise<string> {
  if (!process.stdin.isTTY || !process.stdin.setRawMode) {
    throw new Error("Director provisioning requires an interactive terminal.");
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
          finish(new Error("Director provisioning cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
          if (!hidden) process.stdout.write("\b \b");
          continue;
        }
        value += character;
        if (!hidden) process.stdout.write(character);
      }
    };
    process.stdin.on("data", onData);
  });
}

async function provisionMarketingDirector() {
  const sessionSecret = process.env.ADMIN_SESSION_SECRET;
  if (!sessionSecret || Buffer.byteLength(sessionSecret, "utf8") < 32) {
    throw new Error("Set ADMIN_SESSION_SECRET to a private value of at least 32 bytes first.");
  }

  const email = (await prompt("Director email: ")).trim().toLowerCase();
  const fullName = (await prompt("Director full name: ")).trim();
  const eventSlug = (await prompt("Assigned event slug: ")).trim();
  const authUserId = (await prompt("Verified Supabase Auth user ID: ")).trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    throw new Error("Enter a valid email address (maximum 320 characters).");
  }
  if (!fullName || fullName.length > 160) {
    throw new Error("Enter a name between 1 and 160 characters.");
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(eventSlug) || eventSlug.length > 160) {
    throw new Error("Enter a valid event slug.");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(authUserId)) {
    throw new Error("Enter the verified UUID of the existing Supabase Auth user.");
  }

  const cms = new CmsPrismaClient({
    adapter: new PrismaPg({ connectionString: getCmsDatabaseUrl() }),
  });
  const eventDb = new EventPrismaClient({
    adapter: new PrismaPg({ connectionString: getEventDatabaseUrl() }),
  });
  try {
    const event = await eventDb.event.findUnique({
      where: { slug: eventSlug },
      select: { id: true },
    });
    if (!event) throw new Error("The requested event does not exist.");

    const user = await cms.$transaction(async (transaction) => {
      const byAuthId = await transaction.adminUser.findUnique({
        where: { authUserId },
        select: { id: true, email: true },
      });
      if (byAuthId && byAuthId.email !== email) {
        throw new Error("The Auth identity is already linked to a different admin email.");
      }
      const byEmail = await transaction.adminUser.findUnique({
        where: { email },
        select: { id: true, authUserId: true },
      });
      if (byEmail && byEmail.authUserId !== authUserId) {
        throw new Error("This email is already linked to a different or unmapped admin identity.");
      }
      const role = await transaction.role.upsert({
        where: { code: "marketing_director" },
        create: {
          code: "marketing_director",
          name: "Marketing Director",
          description: "Read-only access to assigned-event sales management.",
          isSystem: true,
        },
        update: { isSystem: true },
      });
      const permission = await transaction.permission.upsert({
        where: { code: "sales.read" },
        create: { code: "sales.read", name: "View sales management" },
        update: {},
      });

      const adminUser = byAuthId
        ? await transaction.adminUser.update({
            where: { id: byAuthId.id },
            data: { fullName, status: "active" },
            select: { id: true },
          })
        : await transaction.adminUser.create({
            data: { authUserId, email, fullName, status: "active" },
            select: { id: true },
          });
      await transaction.rolePermission.createMany({
        data: [{ roleId: role.id, permissionId: permission.id }],
        skipDuplicates: true,
      });
      await transaction.adminUserRole.upsert({
        where: {
          adminUserId_roleId: {
            adminUserId: adminUser.id,
            roleId: role.id,
          },
        },
        create: { adminUserId: adminUser.id, roleId: role.id },
        update: {},
      });
      await transaction.auditLog.create({
        data: {
          actorAdminUserId: adminUser.id,
          entityId: adminUser.id,
          entityType: "admin_user",
          action: "marketing_director_provisioned",
          metadata: {
            initialRole: role.id,
            permissions: ["sales.read"],
            provisioningMethod: "interactive_cli",
          },
        },
      });
      return adminUser;
    });

    try {
      await eventDb.$transaction(async (transaction) => {
        const assignment = await transaction.eventStaffAssignment.upsert({
          where: {
            eventId_adminUserId: { eventId: event.id, adminUserId: user.id },
          },
          create: {
            eventId: event.id,
            adminUserId: user.id,
            assignedByAdminUserId: user.id,
          },
          update: { assignedByAdminUserId: user.id },
        });
        await transaction.auditLog.create({
          data: {
            actorAdminUserId: user.id,
            eventId: event.id,
            entityId: user.id,
            entityType: "event_staff_assignment",
            action: "marketing_director_assigned",
            metadata: {
              assignedAt: assignment.assignedAt.toISOString(),
              provisioningMethod: "interactive_cli",
            },
          },
        });
      });
    } catch (error) {
      console.error(
        "CMS identity is provisioned, but the Event assignment failed. Rerun this script after resolving the Event database issue.",
      );
      throw error;
    }

    console.log(`Marketing Director provisioned successfully (id: ${user.id}).`);
  } finally {
    await Promise.all([cms.$disconnect(), eventDb.$disconnect()]);
  }
}

provisionMarketingDirector().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unexpected provisioning failure.";
  console.error(`Marketing Director provisioning failed: ${message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]")}`);
  process.exitCode = 1;
});
