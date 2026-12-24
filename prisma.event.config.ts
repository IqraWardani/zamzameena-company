import { config as loadDotenv } from "dotenv";
import { defineConfig, env } from "prisma/config";
import {
  assertCmsTestPrismaCommandAllowed,
} from "./lib/config/cms-test-environment";
import {
  assertDatabaseEnvironment,
  getEventDatabaseUrl,
} from "./lib/config/database";

if (process.env.CMS_TEST_MODE !== undefined) {
  assertCmsTestPrismaCommandAllowed("event", process.argv.slice(2));
  getEventDatabaseUrl();
} else {
  loadDotenv({ path: ".env.local" });
  assertDatabaseEnvironment(process.env);
}

export default defineConfig({
  schema: "prisma/event/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: env("EVENT_DATABASE_URL"),
  },
});
