import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  assertDeploymentConfiguration,
  missingDeploymentVariables,
} from "../scripts/deployment-preflight.mjs";

function validDeploymentEnvironment(overrides = {}) {
  return {
    CMS_DATABASE_URL:
      "postgresql://cms-user:cms-pass@db.cmsproject.supabase.co:5432/postgres",
    EVENT_DATABASE_URL:
      "postgresql://postgres.eventproject:event-pass@aws-0-region.pooler.supabase.com:6543/postgres",
    NEXT_PUBLIC_SUPABASE_URL: "https://cmsproject.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-anon-fixture",
    DATABASE_URL:
      "postgresql://postgres.eventproject:old-pass@aws-0-region.pooler.supabase.com:5432/postgres",
    SUPABASE_URL: "https://legacy-storage.supabase.co",
    SUPABASE_SECRET_KEY: "legacy-storage-secret-fixture",
    SUPABASE_STORAGE_BUCKET: "legacy-media",
    ...overrides,
  };
}

test("deployment preflight requires domain databases, CMS Auth, and rollback compatibility config", () => {
  const missing = missingDeploymentVariables({
    CMS_DATABASE_URL: "cms-database-fixture",
  });
  assert.deepEqual(missing, [
    "EVENT_DATABASE_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "DATABASE_URL",
    "SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_STORAGE_BUCKET",
  ]);

  assert.throws(
    () =>
      assertDeploymentConfiguration({
        ...validDeploymentEnvironment(),
        EVENT_DATABASE_URL: undefined,
      }),
    (error) => {
      assert.match(error.message, /EVENT_DATABASE_URL/);
      assert.doesNotMatch(error.message, /event-pass|cms-pass/);
      return true;
    },
  );
});

test("deployment preflight accepts separate targets and legacy rollback URL for Event", () => {
  assert.doesNotThrow(() =>
    assertDeploymentConfiguration(validDeploymentEnvironment()),
  );
});

test("deployment preflight rejects a legacy rollback URL that does not target Event", () => {
  assert.throws(
    () =>
      assertDeploymentConfiguration(
        validDeploymentEnvironment({
          DATABASE_URL:
            "postgresql://old:secret@db.legacyproject.supabase.co:5432/postgres",
        }),
      ),
    (error) => {
      assert.equal(
        error.message,
        "DATABASE_URL must identify the Event database for previous-image rollback.",
      );
      assert.doesNotMatch(error.message, /secret|legacyproject/);
      return true;
    },
  );
});

test("deployment preflight rejects non-HTTPS CMS Auth and test-mode configuration", () => {
  assert.throws(
    () =>
      assertDeploymentConfiguration(
        validDeploymentEnvironment({
          NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:22000",
        }),
      ),
    /must be a valid HTTPS URL/,
  );

  assert.throws(
    () =>
      assertDeploymentConfiguration(
        validDeploymentEnvironment({ CMS_TEST_MODE: "" }),
      ),
    /CMS test mode/,
  );
});

test("deployment preflight rejects a CMS Auth URL mapped to the Event Supabase project", () => {
  assert.throws(
    () =>
      assertDeploymentConfiguration(
        validDeploymentEnvironment({
          NEXT_PUBLIC_SUPABASE_URL: "https://eventproject.supabase.co",
        }),
      ),
    /CMS Auth URL and CMS_DATABASE_URL must identify the CMS project/,
  );
});

test("deployment preflight requires complete domain Storage settings when cutover is selected", () => {
  assert.throws(
    () =>
      assertDeploymentConfiguration(
        validDeploymentEnvironment({
          CMS_STORAGE_CUTOVER_APPROVED: "true",
          CMS_SUPABASE_URL: "https://cmsproject.supabase.co",
        }),
      ),
    /CMS_SUPABASE_SECRET_KEY, CMS_SUPABASE_STORAGE_BUCKET/,
  );

  assert.throws(
    () =>
      assertDeploymentConfiguration(
        validDeploymentEnvironment({
          EVENT_SUPABASE_URL: "https://eventproject.supabase.co",
        }),
      ),
    /EVENT_SUPABASE_SECRET_KEY, EVENT_SUPABASE_STORAGE_BUCKET/,
  );
});

test("deployment preflight executable fails closed without exposing configured values", () => {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../scripts/deployment-preflight.mjs", import.meta.url))],
    {
      encoding: "utf8",
      env: {
        CMS_DATABASE_URL: "fixture-private-value",
        NODE_ENV: "production",
      },
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /EVENT_DATABASE_URL/);
  assert.doesNotMatch(`${result.stdout}${result.stderr}`, /fixture-private-value/);
});
