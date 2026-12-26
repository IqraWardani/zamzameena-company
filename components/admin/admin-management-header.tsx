import type { ReactNode } from "react";
import { logout } from "@/app/admin/actions";
import { AdminDashboardSwitch } from "@/components/admin/admin-dashboard-switch";

export function AdminManagementHeader({
  createAdminAction,
}: {
  createAdminAction?: ReactNode;
}) {
  return (
    <header className="zas-admin-header">
      <div>
        <p className="zas-admin-eyebrow">ZAS ADMINISTRATION</p>
        <h1>Admin Management</h1>
      </div>
      <div className="zas-admin-header-actions">
        {createAdminAction}
        <AdminDashboardSwitch />
        <form action={logout} data-admin-logout="">
          <button className="zas-admin-logout" type="submit">Keluar</button>
        </form>
      </div>
    </header>
  );
}
