import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/cms";
import { getCmsDatabaseUrl } from "@/lib/config/database";

const globalForCmsPrisma = globalThis as typeof globalThis & {
  cmsPrisma?: PrismaClient;
};

export const cmsPrisma =
  globalForCmsPrisma.cmsPrisma ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: getCmsDatabaseUrl() }),
  });

globalForCmsPrisma.cmsPrisma = cmsPrisma;
