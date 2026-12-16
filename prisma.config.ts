import { config as loadDotenv } from "dotenv";
import { defineConfig, env } from "prisma/config";
import { assertCmsTestEnvironment } from "./lib/config/cms-test-environment";

if (process.env.CMS_TEST_MODE !== undefined) {
  assertCmsTestEnvironment(process.env);
} else {
  loadDotenv({ path: ".env.local" });
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
