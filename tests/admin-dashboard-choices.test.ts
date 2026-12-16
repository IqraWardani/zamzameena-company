import assert from "node:assert/strict";
import test from "node:test";
import { getAvailableAdminDashboardChoices } from "../lib/admin/dashboard-choices";

test("offers both dashboards only to permissions that allow them", () => {
  const choices = getAvailableAdminDashboardChoices([
    "admin.dashboard.view",
    "media.read",
  ]);

  assert.deepEqual(
    choices.map(({ href, label }) => ({ href, label })),
    [
      { href: "/admin", label: "MASUK HALAMAN EVENT" },
      { href: "/admin/media", label: "MASUK HALAMAN CMS" },
    ],
  );
});

test("does not offer CMS to an account without media.read", () => {
  const choices = getAvailableAdminDashboardChoices(["admin.dashboard.view"]);

  assert.deepEqual(choices.map(({ href }) => href), ["/admin"]);
});

test("offers CMS without Event when only media.read is granted", () => {
  const choices = getAvailableAdminDashboardChoices(["media.read"]);

  assert.deepEqual(choices.map(({ href }) => href), ["/admin/media"]);
});
