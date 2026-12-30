import assert from "node:assert/strict";
import test from "node:test";
import {
  isAdminAccountStatus,
  validateAdminUserInput,
} from "../lib/admin/admin-user-validation";

test("normalizes and validates a CMS Editor invitation", () => {
  assert.deepEqual(
    validateAdminUserInput({
      fullName: "  Iqra Wardani  ",
      email: " Iqra@example.invalid ",
      roleCode: "cms_editor",
      status: "active",
      eventIds: [],
    }),
    {
      fullName: "Iqra Wardani",
      email: "iqra@example.invalid",
      roleCode: "cms_editor",
      status: "active",
      eventIds: [],
    },
  );
});

test("rejects event assignments for CMS Editors and malformed Event Admin input", () => {
  assert.throws(
    () =>
      validateAdminUserInput({
        fullName: "Editor",
        email: "editor@example.invalid",
        roleCode: "cms_editor",
        status: "active",
        eventIds: ["30a5d672-0148-42eb-baaa-20d700ce75f1"],
      }),
    /hanya tersedia untuk Event Admin/,
  );
  assert.throws(
    () =>
      validateAdminUserInput({
        fullName: "Event Admin",
        email: "event@example.invalid",
        roleCode: "event_admin",
        status: "active",
        eventIds: ["not-a-uuid"],
      }),
    /valid/,
  );
});

test("validates only supported administrator statuses", () => {
  assert.equal(isAdminAccountStatus("active"), true);
  assert.equal(isAdminAccountStatus("inactive"), true);
  assert.equal(isAdminAccountStatus("suspended"), true);
  assert.equal(isAdminAccountStatus("deleted"), false);
});
