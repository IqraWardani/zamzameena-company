import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { getEventDatabaseUrl } from "@/lib/config/database";

const globalForEventPrisma = globalThis as typeof globalThis & {
  eventPrisma?: PrismaClient;
};

export function getEventPrisma(): PrismaClient {
  const existingClient = globalForEventPrisma.eventPrisma;
  if (existingClient) return existingClient;

  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString: getEventDatabaseUrl() }),
  });
  globalForEventPrisma.eventPrisma = client;
  return client;
}

export const eventPrisma = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = getEventPrisma();
    const value = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
