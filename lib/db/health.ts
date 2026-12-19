import { Prisma as CmsPrisma } from "@/generated/cms";
import { assertDistinctDatabaseServerIdentities } from "@/lib/config/database";

type DatabaseServerIdentity = {
  database: string;
  address: string | null;
  port: number;
};

type DatabaseProbe =
  | { healthy: true; identity: DatabaseServerIdentity }
  | { healthy: false };

async function probeCmsDatabase(): Promise<DatabaseProbe> {
  try {
    const { cmsPrisma } = await import("@/lib/db/cms");
    const [identity] = await cmsPrisma.$queryRaw<DatabaseServerIdentity[]>(
      CmsPrisma.sql`
        SELECT
          current_database() AS database,
          inet_server_addr()::text AS address,
          inet_server_port() AS port
      `,
    );
    return identity ? { healthy: true, identity } : { healthy: false };
  } catch {
    return { healthy: false };
  }
}

async function probeEventDatabase(): Promise<DatabaseProbe> {
  try {
    const { eventPrisma } = await import("@/lib/db/event");
    const [identity] = await eventPrisma.$queryRaw<DatabaseServerIdentity[]>(
      CmsPrisma.sql`
        SELECT
          current_database() AS database,
          inet_server_addr()::text AS address,
          inet_server_port() AS port
      `,
    );
    return identity ? { healthy: true, identity } : { healthy: false };
  } catch {
    return { healthy: false };
  }
}

export async function checkCmsDatabase(): Promise<boolean> {
  return (await probeCmsDatabase()).healthy;
}

export async function checkEventDatabase(): Promise<boolean> {
  return (await probeEventDatabase()).healthy;
}

export async function checkDatabaseReadiness(): Promise<{
  cms: "ready" | "unavailable" | "same_target";
  event: "ready" | "unavailable" | "same_target";
}> {
  const [cms, event] = await Promise.all([
    probeCmsDatabase(),
    probeEventDatabase(),
  ]);
  if (!cms.healthy || !event.healthy) {
    return {
      cms: cms.healthy ? "ready" : "unavailable",
      event: event.healthy ? "ready" : "unavailable",
    };
  }

  try {
    assertDistinctDatabaseServerIdentities(cms.identity, event.identity);
    return { cms: "ready", event: "ready" };
  } catch {
    return { cms: "same_target", event: "same_target" };
  }
}
