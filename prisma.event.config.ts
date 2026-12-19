import { config as loadDotenv } from "dotenv";
import { defineConfig, env } from "prisma/config";
import {
  assertCmsTestEnvironment,
  assertCmsTestPrismaCommandAllowed,
} from "./lib/config/cms-test-environment";
import { assertDatabaseEnvironment } from "./lib/config/database";

if (process.env.CMS_TEST_MODE !== undefined) {
  assertCmsTestPrismaCommandAllowed("event", process.argv.slice(2));
  assertCmsTestEnvironment(process.env);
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
