import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL(
    "../prisma/migrations/20270116_0015_event_database_split/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

test("Event split migration checks its required runtime tables and remaining admin foreign keys", () => {
  for (const table of [
    "events",
    "event_staff_assignments",
    "event_key_visuals",
    "payments",
    "sales_commissions",
    "private_documents",
    "invitation_collections",
    "check_ins",
  ]) {
    assert.ok(migration.includes(`'${table}'`), `Missing table precondition: ${table}`);
  }

  assert.match(migration, /confrelid = to_regclass\('public\.admin_users'\)/);
  assert.match(migration, /RAISE EXCEPTION 'Event runtime tables still have foreign keys/);
});

test("Event split migration preserves business rows and creates a separate audit table", () => {
  assert.match(migration, /^BEGIN;/);
  assert.match(migration, /CREATE TABLE event_audit_logs/);
  assert.match(migration, /COMMIT;[\s\S]*$/);
  assert.doesNotMatch(migration, /\b(DELETE FROM|TRUNCATE|DROP TABLE)\b/i);
  assert.doesNotMatch(migration, /\bUPDATE\s+(events|registrations|invoices|payments)\b/i);
});
