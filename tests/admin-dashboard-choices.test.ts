import assert from "node:assert/strict";
import test from "node:test";
import { getAvailableAdminDashboardChoices } from "../lib/admin/dashboard-choices";
import { getAdminDashboardBackLinkHref } from "../lib/admin/navigation-items";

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

test("offers all three dashboards to a Super Admin", () => {
  const choices = getAvailableAdminDashboardChoices([], ["super_admin"]);

  assert.deepEqual(
    choices.map(({ href, label, title, description }) => ({
      href,
      label,
      title,
      description,
    })),
    [
      {
        href: "/admin",
        label: "MASUK HALAMAN EVENT",
        title: "Event Dashboard",
        description: "Kelola event, peserta, tiket, dan operasional acara.",
      },
      {
        href: "/admin/media",
        label: "MASUK HALAMAN CMS",
        title: "CMS Berita & Aktivitas",
        description: "Kelola berita, aktivitas, galeri, dan publikasi website.",
      },
      {
        href: "/admin/users",
        label: "MASUK HALAMAN ADMIN MANAGEMENT",
        title: "Admin Management",
        description:
          "Kelola akun administrator, hak akses, dan pengaturan pengguna.",
      },
    ],
  );
});

test("offers only CMS to a CMS Editor", () => {
  const choices = getAvailableAdminDashboardChoices(
    ["media.read", "admin.users.manage"],
    ["cms_editor"],
  );

  assert.deepEqual(choices.map(({ href }) => href), ["/admin/media"]);
});

test("offers only Event to an Event Admin", () => {
  const choices = getAvailableAdminDashboardChoices(
    ["admin.dashboard.view", "admin.users.manage"],
    ["event_admin"],
  );

  assert.deepEqual(choices.map(({ href }) => href), ["/admin"]);
});

test("does not offer Admin Management to non-super administrators", () => {
  const choices = getAvailableAdminDashboardChoices(
    ["admin.dashboard.view", "media.read", "admin.users.manage"],
    ["event_admin", "admin_operator"],
  );

  assert.deepEqual(
    choices.map(({ href }) => href),
    ["/admin", "/admin/media"],
  );
});

test("keeps CMS-Test media back navigation out of the Event dashboard", () => {
  assert.equal(getAdminDashboardBackLinkHref("/admin/media", true), null);
  assert.equal(getAdminDashboardBackLinkHref("/admin/media/new", true), "/admin/media");
  assert.equal(
    getAdminDashboardBackLinkHref("/admin/media/post-id/edit", true),
    "/admin/media",
  );
  assert.equal(getAdminDashboardBackLinkHref("/admin/media", false), "/admin");
});

test("keeps Admin Management routes separate from Event dashboard navigation", () => {
  assert.equal(getAdminDashboardBackLinkHref("/admin/users", true), null);
  assert.equal(
    getAdminDashboardBackLinkHref("/admin/users/admin-id", true),
    null,
  );
  assert.equal(getAdminDashboardBackLinkHref("/admin/events", true), "/admin");
});
