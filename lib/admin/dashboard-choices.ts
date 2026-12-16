import { MEDIA_PERMISSIONS } from "@/lib/media/validation";

export const EVENT_DASHBOARD_PERMISSION = "admin.dashboard.view" as const;

export type AdminDashboardChoice = {
  href: string;
  label: string;
  kind: "event" | "cms";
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
];

export function getAvailableAdminDashboardChoices(
  permissions: readonly string[],
): AdminDashboardChoice[] {
  return DASHBOARD_CHOICES.filter((choice) =>
    permissions.includes(choice.permission),
  );
}
