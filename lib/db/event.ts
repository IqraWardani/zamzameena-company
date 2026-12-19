import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { getEventDatabaseUrl } from "@/lib/config/database";

const globalForEventPrisma = globalThis as typeof globalThis & {
  eventPrisma?: PrismaClient;
};

export const eventPrisma =
  globalForEventPrisma.eventPrisma ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: getEventDatabaseUrl() }),
  });

globalForEventPrisma.eventPrisma = eventPrisma;
