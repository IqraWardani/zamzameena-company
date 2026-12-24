import assert from "node:assert/strict";
import test from "node:test";
import {
  assertDatabaseEnvironment,
  assertDistinctDatabaseServerIdentities,
  assertDistinctDatabaseTargets,
  getCmsDatabaseUrl,
  getEventDatabaseUrl,
} from "../lib/config/database";

function withDatabaseEnvironment<T>(
  cmsDatabaseUrl: string,
  eventDatabaseUrl: string,
  callback: () => T,
): T {
  const previousCmsDatabaseUrl = process.env.CMS_DATABASE_URL;
  const previousEventDatabaseUrl = process.env.EVENT_DATABASE_URL;
  const previousCmsTestMode = process.env.CMS_TEST_MODE;
  const previousPublicCmsTestMode = process.env.NEXT_PUBLIC_CMS_TEST_MODE;
  process.env.CMS_DATABASE_URL = cmsDatabaseUrl;
  process.env.EVENT_DATABASE_URL = eventDatabaseUrl;
  delete process.env.CMS_TEST_MODE;
  delete process.env.NEXT_PUBLIC_CMS_TEST_MODE;

  try {
    return callback();
  } finally {
    if (previousCmsDatabaseUrl === undefined) {
      delete process.env.CMS_DATABASE_URL;
    } else {
      process.env.CMS_DATABASE_URL = previousCmsDatabaseUrl;
    }
    if (previousEventDatabaseUrl === undefined) {
      delete process.env.EVENT_DATABASE_URL;
    } else {
      process.env.EVENT_DATABASE_URL = previousEventDatabaseUrl;
    }
    if (previousCmsTestMode !== undefined) {
      process.env.CMS_TEST_MODE = previousCmsTestMode;
    }
    if (previousPublicCmsTestMode !== undefined) {
      process.env.NEXT_PUBLIC_CMS_TEST_MODE = previousPublicCmsTestMode;
    }
  }
}

test("full database environment validation requires both database URLs", () => {
  assert.throws(
    () =>
      assertDatabaseEnvironment({
        CMS_DATABASE_URL: "postgresql://local:local@127.0.0.1:24101/cms_test",
      }),
    /EVENT_DATABASE_URL/,
  );
  assert.throws(
    () =>
      assertDatabaseEnvironment({
        EVENT_DATABASE_URL: "postgresql://local:local@127.0.0.1:24102/event_test",
      }),
    /CMS_DATABASE_URL/,
  );
});

test("preserves the CMS Session Pooler port and connection mode", () => {
  const cmsUrl =
    "postgresql://postgres.cmsref:fixture@aws-0-region.pooler.supabase.com:5432/postgres?sslmode=require";
  const eventUrl =
    "postgresql://event:fixture@db.eventref.supabase.co:5432/postgres";

  const result = withDatabaseEnvironment(cmsUrl, eventUrl, getCmsDatabaseUrl);

  assert.equal(result, cmsUrl);
});

test("preserves the CMS direct connection URL", () => {
  const cmsUrl =
    "postgresql://cms:fixture@db.cmsref.supabase.co:5432/postgres?sslmode=require";
  const eventUrl =
    "postgresql://event:fixture@db.eventref.supabase.co:5432/postgres";

  const result = withDatabaseEnvironment(cmsUrl, eventUrl, getCmsDatabaseUrl);

  assert.equal(result, cmsUrl);
});

test("CMS database access does not require an Event database URL", () => {
  const cmsUrl =
    "postgresql://cms:fixture@db.cmsref.supabase.co:5432/postgres";
  const result = withDatabaseEnvironment(cmsUrl, "", getCmsDatabaseUrl);
  assert.equal(result, cmsUrl);
});

test("Event database access still requires a distinct Event database URL", () => {
  const cmsUrl =
    "postgresql://cms:fixture@db.cmsref.supabase.co:5432/postgres";
  withDatabaseEnvironment(cmsUrl, "", () => {
    assert.throws(getEventDatabaseUrl, /EVENT_DATABASE_URL/);
    process.env.EVENT_DATABASE_URL = cmsUrl;
    assert.throws(getEventDatabaseUrl, /separate database targets/);
  });
});

test("keeps the existing Event pooler URL normalization", () => {
  const cmsUrl =
    "postgresql://cms:fixture@db.cmsref.supabase.co:5432/postgres";
  const eventUrl =
    "postgresql://postgres.eventref:fixture@aws-0-region.pooler.supabase.com:5432/postgres";

  const result = withDatabaseEnvironment(cmsUrl, eventUrl, getEventDatabaseUrl);

  assert.equal(
    result,
    "postgresql://postgres.eventref:fixture@aws-0-region.pooler.supabase.com:6543/postgres?uselibpqcompat=true",
  );
});

test("rejects CMS direct and pooler URLs for the same Supabase project", () => {
  assert.throws(
    () =>
      assertDistinctDatabaseTargets(
        "postgresql://postgres:local@db.projectref.supabase.co:5432/postgres",
        "postgresql://postgres.projectref:local@aws-0-region.pooler.supabase.com:6543/postgres",
      ),
    /separate database targets/,
  );
});

test("rejects different credentials or pooler ports for the same Supabase project", () => {
  assert.throws(
    () =>
      assertDistinctDatabaseTargets(
        "postgresql://postgres.projectref:local@aws-0-region.pooler.supabase.com:5432/postgres?sslmode=require",
        "postgresql://postgres.projectref:local@aws-0-region.pooler.supabase.com:6543/postgres?sslmode=require",
      ),
    /separate database targets/,
  );
});

test("rejects invalid CMS and Event database URLs", () => {
  assert.throws(
    () =>
      assertDistinctDatabaseTargets(
        "not-a-postgresql-url",
        "postgresql://event:fixture@db.eventref.supabase.co:5432/postgres",
      ),
    /CMS_DATABASE_URL must be a valid PostgreSQL connection URL/,
  );
  assert.throws(
    () =>
      assertDistinctDatabaseTargets(
        "postgresql://cms:fixture@db.cmsref.supabase.co:5432/postgres",
        "not-a-postgresql-url",
      ),
    /EVENT_DATABASE_URL must be a valid PostgreSQL connection URL/,
  );
});

test("accepts different Supabase projects behind the same pooler hostname", () => {
  assert.doesNotThrow(() =>
    assertDistinctDatabaseTargets(
      "postgresql://postgres.cmsref:local@aws-0-region.pooler.supabase.com:6543/postgres",
      "postgresql://postgres.eventref:local@aws-0-region.pooler.supabase.com:6543/postgres",
    ),
  );
});

test("accepts different databases on one local PostgreSQL server", () => {
  assert.doesNotThrow(() =>
    assertDistinctDatabaseTargets(
      "postgresql://local:local@127.0.0.1:24101/postgres",
      "postgresql://local:local@127.0.0.1:24101/event_test",
    ),
  );
});

test("validates both explicit domain database URLs without exposing their values", () => {
  assert.doesNotThrow(() =>
    assertDatabaseEnvironment({
      CMS_DATABASE_URL: "postgresql://local:local@127.0.0.1:24101/cms_test",
      EVENT_DATABASE_URL: "postgresql://local:local@127.0.0.1:24102/event_test",
    }),
  );

  assert.throws(
    () =>
      assertDatabaseEnvironment({
        CMS_DATABASE_URL: "postgresql://private:secret@127.0.0.1:24101/cms_test",
        EVENT_DATABASE_URL: "postgresql://private:secret@127.0.0.1:24101/cms_test",
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /separate database targets/);
      assert.equal(error.message.includes("private"), false);
      assert.equal(error.message.includes("secret"), false);
      return true;
    },
  );
});

test("rejects URLs whose database probes resolve to the same server target", () => {
  assert.throws(
    () =>
      assertDistinctDatabaseServerIdentities(
        { database: "postgres", address: "127.0.0.1", port: 5432 },
        { database: "postgres", address: "127.0.0.1", port: 5432 },
      ),
    /same target/,
  );
});

test("accepts database probes from distinct server targets", () => {
  assert.doesNotThrow(() =>
    assertDistinctDatabaseServerIdentities(
      { database: "postgres", address: "127.0.0.1", port: 5432 },
      { database: "postgres", address: "127.0.0.2", port: 5432 },
    ),
  );
});
