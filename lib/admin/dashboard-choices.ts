import { MEDIA_PERMISSIONS } from "@/lib/media/validation";
import { isSuperAdminRole } from "@/lib/admin/role-catalog";

export const EVENT_DASHBOARD_PERMISSION = "admin.dashboard.view" as const;

export type AdminDashboardChoice = {
  href: string;
  label: string;
  kind: "event" | "cms" | "admin";
  title: string;
  description: string;
  permission: string;
};

const DASHBOARD_CHOICES: readonly AdminDashboardChoice[] = [
  {
    href: "/admin",
    label: "MASUK HALAMAN EVENT",
    kind: "event",
    title: "Event Dashboard",
    description: "Kelola event, peserta, tiket, dan operasional acara.",
    permission: EVENT_DASHBOARD_PERMISSION,
  },
  {
    href: "/admin/media",
    label: "MASUK HALAMAN CMS",
    kind: "cms",
    title: "CMS Berita & Aktivitas",
    description: "Kelola berita, aktivitas, galeri, dan publikasi website.",
    permission: MEDIA_PERMISSIONS.read,
  },
  {
    href: "/admin/users",
    label: "MASUK HALAMAN ADMIN MANAGEMENT",
    kind: "admin",
    title: "Admin Management",
    description: "Kelola akun administrator, hak akses, dan pengaturan pengguna.",
    permission: "admin.users.manage",
  },
];

export function getAvailableAdminDashboardChoices(
  permissions: readonly string[],
  roleCodes: readonly string[] = [],
): AdminDashboardChoice[] {
  if (isSuperAdminRole(roleCodes)) {
    return [...DASHBOARD_CHOICES];
  }
  return DASHBOARD_CHOICES.filter((choice) =>
    choice.kind !== "admin" && permissions.includes(choice.permission),
  );
}
