import { config as loadDotenv } from "dotenv";
import { defineConfig, env } from "prisma/config";
import { assertCmsTestEnvironment } from "./lib/config/cms-test-environment";
import { assertDatabaseEnvironment } from "./lib/config/database";

if (process.env.CMS_TEST_MODE !== undefined) {
  assertCmsTestEnvironment(process.env);
} else {
  loadDotenv({ path: ".env.local" });
  assertDatabaseEnvironment(process.env);
}

export default defineConfig({
  schema: "prisma/cms/schema.prisma",
  migrations: {
    path: "prisma/cms/migrations",
  },
  datasource: {
    url: env("CMS_DATABASE_URL"),
  },
});
