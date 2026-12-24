import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

const cmsTestEnvironment: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  NODE_ENV: "test",
  CMS_TEST_MODE: "1",
  CMS_TEST_STACK_NAME: "zamzameena-company-cms-test",
  NEXT_PUBLIC_CMS_TEST_MODE: "1",
  ADMIN_SESSION_SECRET: "local-cms-test-session-secret-32-bytes",
  RATE_LIMIT_HMAC_SECRET: "independent-local-cms-test-rate-limit-secret",
  CMS_DATABASE_URL: "postgresql://local:local@127.0.0.1:22001/postgres",
  EVENT_DATABASE_URL: "postgresql://local:local@127.0.0.1:22001/event_test",
  CMS_SUPABASE_URL: "http://127.0.0.1:22000",
  CMS_SUPABASE_SECRET_KEY: "local-service-key-placeholder",
  CMS_SUPABASE_STORAGE_BUCKET: "zamzameena-company-media-test",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:22000",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-anon-key-placeholder",
  POSTGRES_URL: "",
  POSTGRES_PRISMA_URL: "",
  PRODUCTION_DATABASE_URL: "",
  NODE_PATH: resolve(projectRoot, "tests/fixtures"),
};

function runIsolatedNode(script: string, env: NodeJS.ProcessEnv): string {
  const result = spawnSync(
    process.execPath,
    ["--import=tsx", "--input-type=module", "-e", script],
    {
      cwd: projectRoot,
      env,
      encoding: "utf8",
    },
  );

  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

test("CMS login and all dashboard route modules import with separate database URLs", () => {
  const output = runIsolatedNode(
    `
      await Promise.all([
        import("./app/admin/layout.tsx"),
        import("./app/admin/login/page.tsx"),
        import("./app/admin/portal/page.tsx"),
        import("./app/admin/events/page.tsx"),
        import("./app/admin/media/page.tsx"),
        import("./app/admin/users/page.tsx"),
        import("./app/admin/actions.ts"),
        import("./lib/admin/authorization.ts"),
        import("./lib/admin/role-catalog.ts"),
      ]);
      const { getEventPrisma } = await import("./lib/db/event.ts");
      if (!getEventPrisma()) throw new Error("Event Prisma client was not created.");
      console.log("ADMIN_DASHBOARDS_LOADED_WITH_DISTINCT_EVENT_URL");
    `,
    cmsTestEnvironment,
  );

  assert.match(output, /ADMIN_DASHBOARDS_LOADED_WITH_DISTINCT_EVENT_URL/);
});

test("CMS-Test media navigation stays within the CMS dashboard", () => {
  const output = runIsolatedNode(
    `
      const { getAdminDashboardBackLinkHref } = await import("./lib/admin/navigation-items.ts");
      if (getAdminDashboardBackLinkHref("/admin/media", true) !== null) {
        throw new Error("CMS media landing page exposed a link to the Event dashboard.");
      }
      if (getAdminDashboardBackLinkHref("/admin/media/new", true) !== "/admin/media") {
        throw new Error("CMS media subpage did not return to the CMS dashboard.");
      }
      console.log("CMS_NAVIGATION_STAYS_WITHOUT_EVENT_URL");
    `,
    cmsTestEnvironment,
  );

  assert.match(output, /CMS_NAVIGATION_STAYS_WITHOUT_EVENT_URL/);
});

test("Event Prisma access fails clearly when EVENT_DATABASE_URL is missing", () => {
  const output = runIsolatedNode(
    `
      const { eventPrisma } = await import("./lib/db/event.ts");
      try {
        eventPrisma.event;
        throw new Error("Expected missing Event database configuration.");
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("EVENT_DATABASE_URL")) {
          throw error;
        }
      }
      console.log("EVENT_URL_REQUIRED");
    `,
    {
      ...cmsTestEnvironment,
      EVENT_DATABASE_URL: undefined,
    },
  );

  assert.match(output, /EVENT_URL_REQUIRED/);
});

test("Production Event Prisma uses the separate Event URL and caches its client", () => {
  const output = runIsolatedNode(
    `
      const { eventPrisma, getEventPrisma } = await import("./lib/db/event.ts");
      const first = getEventPrisma();
      const second = getEventPrisma();
      if (first !== second) throw new Error("Event Prisma client was not cached.");
      if (eventPrisma.event !== first.event) {
        throw new Error("Legacy Event Prisma access did not use the lazy client.");
      }
      console.log("PRODUCTION_EVENT_CLIENT_READY");
    `,
    {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      CMS_DATABASE_URL: "postgresql://cms:fixture@127.0.0.1:29991/cms",
      EVENT_DATABASE_URL: "postgresql://event:fixture@127.0.0.1:29992/event",
      NODE_PATH: resolve(projectRoot, "tests/fixtures"),
    },
  );

  assert.match(output, /PRODUCTION_EVENT_CLIENT_READY/);
});
