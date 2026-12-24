import { EVENT_PERMISSIONS } from "@/lib/admin/event-validation";
import type { AdminSession } from "@/lib/admin/authorization";

export type AdminNavigationItem = {
  permission: string;
  href: string;
  label: string;
};

export function getAdminDashboardBackLinkHref(
  pathname: string,
  cmsTestMode: boolean,
): string | null {
  if (
    pathname === "/admin" ||
    pathname === "/admin/login" ||
    pathname === "/admin/portal"
  ) {
    return null;
  }

  const isAdminManagementRoute =
    pathname === "/admin/users" || pathname.startsWith("/admin/users/");
  if (isAdminManagementRoute) return null;

  const isMediaRoute =
    pathname === "/admin/media" || pathname.startsWith("/admin/media/");
  if (cmsTestMode && isMediaRoute) {
    return pathname === "/admin/media" ? null : "/admin/media";
  }

  return "/admin";
}

export function getAdminNavigationItems(
  session: AdminSession,
  hasEventAssignments: boolean,
): AdminNavigationItem[] {
  const canManageKeyVisuals =
    session.permissions.includes(EVENT_PERMISSIONS.update) &&
    hasEventAssignments;

  return [
    { permission: EVENT_PERMISSIONS.read, href: "/admin/events", label: "Daftar Event" },
    { permission: "sales.read", href: "/admin/sales", label: "Manajemen Penjual" },
    { permission: EVENT_PERMISSIONS.reviewPayments, href: "/admin/payments", label: "Verifikasi Pembayaran" },
    { permission: EVENT_PERMISSIONS.collectInvitations, href: "/admin/invitations", label: "Pengambilan Undangan" },
    { permission: EVENT_PERMISSIONS.recordCheckIns, href: "/admin/check-in", label: "Check-in" },
    { permission: EVENT_PERMISSIONS.manageContacts, href: "/admin/contacts", label: "Kontak" },
    ...(canManageKeyVisuals
      ? [{
          permission: EVENT_PERMISSIONS.update,
          href: "/admin/key-visual",
          label: "Key Visual Management",
        }]
      : []),
  ].filter((item) => session.permissions.includes(item.permission));
}
