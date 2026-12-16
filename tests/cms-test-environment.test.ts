import assert from "node:assert/strict";
import test from "node:test";
import { assertCmsTestEnvironment } from "../lib/config/cms-test-environment";

function validCmsTestEnvironment(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    CMS_TEST_MODE: "1",
    CMS_TEST_STACK_NAME: "zamzameena-company-cms-test",
    NEXT_PUBLIC_CMS_TEST_MODE: "1",
    ADMIN_SESSION_SECRET: "local-cms-test-session-secret-32-bytes",
    DATABASE_URL: "postgresql://local:local@127.0.0.1:22001/postgres",
    SUPABASE_URL: "http://127.0.0.1:22000",
    SUPABASE_SECRET_KEY: "local-service-key-placeholder",
    SUPABASE_STORAGE_BUCKET: "zamzameena-company-media-test",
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

test("requires a sufficiently long local admin session secret", () => {
  assert.throws(
    () => assertCmsTestEnvironment(validCmsTestEnvironment({ ADMIN_SESSION_SECRET: "short" })),
    /ADMIN_SESSION_SECRET must be at least 32 bytes/,
  );
});

test("requires DATABASE_URL instead of accepting a fallback database URL", () => {
  const env = validCmsTestEnvironment({
    DATABASE_URL: undefined,
    POSTGRES_URL: "postgresql://fallback",
  });

  assert.throws(
    () => assertCmsTestEnvironment(env),
    /DATABASE_URL/,
  );
});

test("rejects production database hosts and default Attendance ports", () => {
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          DATABASE_URL: "postgresql://local:local@db.example.com:22001/postgres",
        }),
      ),
    /loopback host/,
  );

  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          DATABASE_URL: "postgresql://local:local@127.0.0.1:54322/postgres",
        }),
      ),
    /auto-allocated local stack port/,
  );
});

test("rejects remote or mismatched Supabase Auth and Storage targets", () => {
  assert.throws(
    () =>
      assertCmsTestEnvironment(
        validCmsTestEnvironment({
          SUPABASE_URL: "https://project.supabase.co",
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
          SUPABASE_STORAGE_BUCKET: "production-media",
        }),
      ),
    /SUPABASE_STORAGE_BUCKET/,
  );
});
