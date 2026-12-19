import assert from "node:assert/strict";
import test from "node:test";
import {
  assertDatabaseEnvironment,
  assertDistinctDatabaseServerIdentities,
  assertDistinctDatabaseTargets,
} from "../lib/config/database";

test("requires both database URLs before either domain client is initialized", () => {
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
      "postgresql://local:local@127.0.0.1:24101/cms_test",
      "postgresql://local:local@127.0.0.1:24102/event_test",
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
