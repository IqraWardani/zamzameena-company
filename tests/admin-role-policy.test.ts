import assert from "node:assert/strict";
import test from "node:test";
import {
  getEffectiveAdminPermissions,
  isSuperAdminRole,
} from "../lib/admin/role-catalog";
import {
  canSubmitAdminAccessRevocation,
  getAdminAccessRevocationBlockReason,
  getAdminEditStatusBlockReason,
} from "../lib/admin/admin-access-revocation-policy";
import { getAdminRoleLabels } from "../lib/admin/admin-role-labels";
import { getAdminEventAssignmentFilter } from "../lib/admin/event-scope";

test("Super Admin receives all catalog and assigned permissions", () => {
  const permissions = getEffectiveAdminPermissions([
    { code: "super_admin", permissions: ["legacy.permission"] },
  ]);

  assert.ok(permissions.includes("legacy.permission"));
  assert.ok(permissions.includes("media.manage"));
  assert.ok(permissions.includes("events.read"));
  assert.ok(permissions.includes("admin.users.manage"));
});

test("managed roles do not inherit legacy permissions", () => {
  assert.deepEqual(
    getEffectiveAdminPermissions([
      { code: "event_admin", permissions: ["events.read"] },
      { code: "marketing_director", permissions: ["sales.read"] },
    ]),
    ["events.read"],
  );
});

test("CMS Editor permissions remain limited to CMS even with a legacy event role", () => {
  assert.deepEqual(
    getEffectiveAdminPermissions([
      { code: "cms_editor", permissions: ["media.read", "media.manage"] },
      { code: "admin_operator", permissions: ["events.read", "sales.read"] },
    ]),
    ["media.read", "media.manage"],
  );
});

test("conflicting managed roles fail closed", () => {
  assert.deepEqual(
    getEffectiveAdminPermissions([
      { code: "cms_editor", permissions: ["media.read"] },
      { code: "event_admin", permissions: ["events.read"] },
    ]),
    [],
  );
});

test("Admin Management simplifies the legacy operator and Super Admin labels", () => {
  assert.deepEqual(
    getAdminRoleLabels(["admin_operator", "super_admin"]),
    ["admin operator"],
  );
  assert.deepEqual(
    getAdminRoleLabels(["cms_editor", "custom_legacy"]),
    ["CMS Editor", "custom_legacy (legacy)"],
  );
});

test("access revocation blocks self, Super Admin, and the last Super Admin", () => {
  assert.equal(
    getAdminAccessRevocationBlockReason({
      actorAdminUserId: "admin-1",
      targetAdminUserId: "admin-1",
      targetRoleCodes: ["event_admin"],
      activeSuperAdminCount: 2,
    }),
    "self",
  );
  assert.equal(
    getAdminAccessRevocationBlockReason({
      actorAdminUserId: "admin-1",
      targetAdminUserId: "admin-2",
      targetRoleCodes: ["super_admin"],
      activeSuperAdminCount: 2,
    }),
    "super_admin",
  );
  assert.equal(
    getAdminAccessRevocationBlockReason({
      actorAdminUserId: "admin-1",
      targetAdminUserId: "admin-2",
      targetRoleCodes: ["super_admin"],
      activeSuperAdminCount: 1,
    }),
    "last_super_admin",
  );
  assert.equal(
    getAdminAccessRevocationBlockReason({
      actorAdminUserId: "admin-1",
      targetAdminUserId: "admin-2",
      targetRoleCodes: ["event_admin"],
      activeSuperAdminCount: 1,
    }),
    null,
  );
});

test("administrator edit cannot deactivate an active account", () => {
  for (const requestedStatus of ["inactive", "suspended"]) {
    assert.equal(
      getAdminEditStatusBlockReason({
        actorAdminUserId: "admin-1",
        targetAdminUserId: "admin-2",
        targetRoleCodes: ["event_admin"],
        currentStatus: "active",
        requestedStatus,
        activeSuperAdminCount: 1,
      }),
      "requires_revocation_flow",
    );
  }
});

test("administrator edit applies the revocation protections to deactivation", () => {
  const baseInput = {
    currentStatus: "active",
    requestedStatus: "suspended",
    activeSuperAdminCount: 2,
  };

  assert.equal(
    getAdminEditStatusBlockReason({
      ...baseInput,
      actorAdminUserId: "admin-1",
      targetAdminUserId: "admin-1",
      targetRoleCodes: ["event_admin"],
    }),
    "self",
  );
  assert.equal(
    getAdminEditStatusBlockReason({
      ...baseInput,
      actorAdminUserId: "admin-1",
      targetAdminUserId: "admin-2",
      targetRoleCodes: ["super_admin"],
    }),
    "super_admin",
  );
  assert.equal(
    getAdminEditStatusBlockReason({
      ...baseInput,
      actorAdminUserId: "admin-1",
      targetAdminUserId: "admin-2",
      targetRoleCodes: ["super_admin"],
      activeSuperAdminCount: 1,
    }),
    "last_super_admin",
  );
});

test("administrator edit allows unchanged status", () => {
  assert.equal(
    getAdminEditStatusBlockReason({
      actorAdminUserId: "admin-1",
      targetAdminUserId: "admin-2",
      targetRoleCodes: ["event_admin"],
      currentStatus: "active",
      requestedStatus: "active",
      activeSuperAdminCount: 1,
    }),
    null,
  );
});

test("access revocation requires confirmation and blocks duplicate submissions", () => {
  assert.equal(
    canSubmitAdminAccessRevocation({
      confirmed: false,
      pending: false,
      complete: false,
    }),
    false,
  );
  assert.equal(
    canSubmitAdminAccessRevocation({
      confirmed: true,
      pending: false,
      complete: false,
    }),
    true,
  );
  assert.equal(
    canSubmitAdminAccessRevocation({
      confirmed: true,
      pending: true,
      complete: false,
    }),
    false,
  );
  assert.equal(
    canSubmitAdminAccessRevocation({
      confirmed: true,
      pending: false,
      complete: true,
    }),
    false,
  );
});

test("Super Admin event queries do not require an assignment", () => {
  assert.deepEqual(
    getAdminEventAssignmentFilter({
      id: "super-admin-id",
      roleCodes: ["super_admin"],
    }),
    {},
  );
  assert.deepEqual(
    getAdminEventAssignmentFilter({
      id: "event-admin-id",
      roleCodes: ["event_admin"],
    }),
    { eventAssignments: { some: { adminUserId: "event-admin-id" } } },
  );
  assert.equal(isSuperAdminRole(["super_admin"]), true);
});
