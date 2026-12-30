import Link from "next/link";

export function AdminDashboardSwitch() {
  return (
    <Link className="zas-admin-dashboard-switch" href="/admin/portal">
      Pindah Dashboard
    </Link>
  );
}
