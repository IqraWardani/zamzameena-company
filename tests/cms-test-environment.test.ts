import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  assertCmsTestStackStatusIdentity,
  assertCmsTestEventEnvironment,
  assertCmsTestEnvironment,
  assertCmsTestPrismaCommandAllowed,
  CMS_TEST_API_ENDPOINT,
  CMS_TEST_DATABASE_ENDPOINT,
  CMS_TEST_STACK_ID,
  CMS_TEST_STACK_NAME,
  CMS_TEST_STACK_VERIFIED_ENV,
  selectCmsTestStackId,
} from "../lib/config/cms-test-environment";

function validCmsTestEnvironment(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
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
    ...overrides,
  };
}

test("accepts explicit Company test credentials on local stack ports", () => {
  assert.doesNotThrow(() =>
    assertCmsTestEnvironment(validCmsTestEnvironment()),
  );
});

test("CMS-Test Event URL must target the dedicated event_test database", () => {
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          EVENT_DATABASE_URL:
            "postgresql://local:local@127.0.0.1:22001/other_test",
        }),
      ),
    /must target event_test/,
  );
});

test("CMS-Test CMS URL must keep the existing postgres database", () => {
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          CMS_DATABASE_URL:
            "postgresql://local:local@127.0.0.1:22001/other_cms_test",
        }),
      ),
    /must target the existing postgres database/,
  );
});

test("CMS test environment requires a local Event database URL", () => {
  const envWithBlankEventUrl = validCmsTestEnvironment({
    EVENT_DATABASE_URL: "",
  });
  assert.throws(
    () => assertCmsTestEnvironment(envWithBlankEventUrl),
    /EVENT_DATABASE_URL/,
  );

  const envWithoutEventUrl = validCmsTestEnvironment();
  delete envWithoutEventUrl.EVENT_DATABASE_URL;

  assert.throws(
    () => assertCmsTestEnvironment(envWithoutEventUrl),
    /EVENT_DATABASE_URL/,
  );
});

test("requires a sufficiently long local admin session secret", () => {
  assert.throws(
    () => assertCmsTestEnvironment(validCmsTestEnvironment({ ADMIN_SESSION_SECRET: "short" })),
    /ADMIN_SESSION_SECRET must be at least 32 bytes/,
  );
});

test("requires a distinct rate-limit HMAC secret with at least 32 bytes", () => {
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({ RATE_LIMIT_HMAC_SECRET: "too-short" }),
      ),
    /RATE_LIMIT_HMAC_SECRET must be at least 32 bytes/,
  );
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          RATE_LIMIT_HMAC_SECRET: "local-cms-test-session-secret-32-bytes",
        }),
      ),
    /RATE_LIMIT_HMAC_SECRET must be unique to CMS-Test/,
  );
  assert.doesNotThrow(() =>
    assertCmsTestEnvironment(validCmsTestEnvironment()),
  );
});

test("requires CMS_DATABASE_URL instead of accepting a fallback database URL", () => {
  const env = validCmsTestEnvironment({
    CMS_DATABASE_URL: undefined,
    POSTGRES_URL: "postgresql://fallback",
  });

  assert.throws(
    () => assertCmsTestEnvironment(env),
    /CMS_DATABASE_URL/,
  );
});

test("rejects production database hosts and default Attendance ports", () => {
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          CMS_DATABASE_URL: "postgresql://local:local@db.example.com:22001/cms_test",
        }),
      ),
    /loopback host/,
  );

  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          CMS_DATABASE_URL: "postgresql://local:local@127.0.0.1:54322/cms_test",
        }),
      ),
    /auto-allocated local stack port/,
  );

  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          EVENT_DATABASE_URL:
            "postgresql://local:local@db.production.example.com:22001/event_test",
        }),
      ),
    /EVENT_DATABASE_URL must target a loopback host/,
  );
});

test("rejects remote or mismatched Supabase Auth and CMS Storage targets", () => {
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          CMS_SUPABASE_URL: "https://project.supabase.co",
          NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
        }),
      ),
    /loopback host/,
  );

  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:22002",
        }),
      ),
    /same local stack/,
  );
});

test("rejects inherited database fallbacks without exposing their values", () => {
  const env = validCmsTestEnvironment({
    PRODUCTION_DATABASE_URL: "do-not-print-this-value",
  });

  assert.throws(
    () => assertCmsTestEnvironment(env),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /PRODUCTION_DATABASE_URL/);
      assert.equal(error.message.includes("do-not-print-this-value"), false);
      return true;
    },
  );
});

test("rejects a test environment marked for a different stack or bucket", () => {
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          CMS_TEST_STACK_NAME: "zamzameena-attendance",
        }),
      ),
    /CMS_TEST_STACK_NAME/,
  );

  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          CMS_SUPABASE_STORAGE_BUCKET: "production-media",
        }),
      ),
    /CMS_SUPABASE_STORAGE_BUCKET/,
  );
});

test("rejects CMS and Event URLs that identify the same local database", () => {
  assert.throws(
    () =>
      assertCmsTestEventEnvironment(
        validCmsTestEnvironment({
          EVENT_DATABASE_URL: "postgresql://other:other@127.0.0.1:22001/postgres",
        }),
      ),
    /separate local databases/,
  );
});

test("CMS-Test requires the Event database on the same PostgreSQL instance", () => {
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          EVENT_DATABASE_URL:
            "postgresql://local:local@127.0.0.1:22002/event_test",
        }),
      ),
    /same local PostgreSQL instance/,
  );
  assert.throws(
    () =>
      assertCmsTestEventEnvironment(
        validCmsTestEnvironment({
          EVENT_DATABASE_URL: "not-a-postgresql-url",
        }),
      ),
    /EVENT_DATABASE_URL must be a valid local URL/,
  );
});

test("CMS-test launcher rejects an inherited HMAC secret without printing its value", () => {
  const inheritedSecret = "must-not-appear-in-launcher-output";
  const result = spawnSync(
    process.execPath,
    ["--import=tsx", "scripts/cms-test-env.ts", "dev"],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        NODE_ENV: "test",
        RATE_LIMIT_HMAC_SECRET: inheritedSecret,
      },
    },
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, /RATE_LIMIT_HMAC_SECRET/);
  assert.doesNotMatch(result.stderr, new RegExp(inheritedSecret));
  assert.doesNotMatch(result.stdout, new RegExp(inheritedSecret));
});

test("CMS-test launcher selects the verified stack ID when same-name stacks are duplicated", () => {
  const root = "/repo";
  const selected = selectCmsTestStackId(
    [
      {
        id: "another-stack",
        name: CMS_TEST_STACK_NAME,
        project_root: root,
        runtime: "docker",
      },
      {
        id: CMS_TEST_STACK_ID,
        name: CMS_TEST_STACK_NAME,
        project_root: root,
        runtime: "docker",
      },
    ],
    root,
  );
  assert.equal(selected, CMS_TEST_STACK_ID);

  assert.throws(
    () =>
      selectCmsTestStackId(
        [
          {
            id: CMS_TEST_STACK_ID,
            name: CMS_TEST_STACK_NAME,
            project_root: "/other",
            runtime: "docker",
          },
        ],
        root,
      ),
    /identity does not match/,
  );
});

test("CMS-test stack status must match the verified identity and endpoints", () => {
  const status = {
    identity: {
      name: CMS_TEST_STACK_NAME,
      projectRoot: "/repo",
    },
    runtime: "docker",
    endpoints: {
      "database.sql": CMS_TEST_DATABASE_ENDPOINT,
      "auth.http": CMS_TEST_API_ENDPOINT,
      "rest.http": CMS_TEST_API_ENDPOINT,
    },
  };
  assert.doesNotThrow(() =>
    assertCmsTestStackStatusIdentity(status, "/repo"),
  );
  assert.throws(
    () =>
      assertCmsTestStackStatusIdentity(
        {
          ...status,
          endpoints: {
            ...status.endpoints,
            "auth.http": { address: "127.0.0.1", port: 29398 },
          },
        },
        "/repo",
      ),
    /endpoints do not match/,
  );
});

test("Event migrate deploy requires the verified CMS-Test stack", () => {
  assert.throws(
    () =>
      assertCmsTestPrismaCommandAllowed("event", [
        "migrate",
        "deploy",
        "--config=prisma.event.config.ts",
      ]),
    /requires the verified CMS-test stack/,
  );
  assert.doesNotThrow(() =>
    assertCmsTestPrismaCommandAllowed(
      "event",
      ["migrate", "deploy", "--config=prisma.event.config.ts"],
      { [CMS_TEST_STACK_VERIFIED_ENV]: CMS_TEST_STACK_ID },
    ),
  );
  assert.doesNotThrow(() =>
    assertCmsTestPrismaCommandAllowed("event", ["migrate", "status"]),
  );
  assert.doesNotThrow(() =>
    assertCmsTestPrismaCommandAllowed("cms", ["migrate", "deploy"]),
  );
});
