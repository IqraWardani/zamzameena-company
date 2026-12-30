import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminManagementHeader } from "@/components/admin/admin-management-header";
import {
  AdminCreateAdminDialog,
  AdminUserManagement,
  CreateAdminForm,
} from "@/components/admin/admin-user-management";
import { getAdminSession } from "@/lib/admin/authorization";
import {
  getAdminManagementPageData,
} from "@/lib/admin/admin-user-management";
import { isSuperAdminRole } from "@/lib/admin/role-catalog";

type AdminUsersPageProps = {
  searchParams: Promise<{
    q?: string;
    role?: string;
    status?: string;
  }>;
};

export default async function AdminUsersPage({
  searchParams,
}: AdminUsersPageProps) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!isSuperAdminRole(session.roleCodes)) redirect("/admin/access-denied");

  const filters = await searchParams;
  const { users, events } = await getAdminManagementPageData({
    query: filters.q,
    role: filters.role,
    status: filters.status,
  });
  const roleCodes = [...new Set(users.flatMap((user) => user.roleCodes))].sort();
  const activeCount = users.filter((user) => user.status === "active").length;
  const inactiveCount = users.filter((user) => user.status !== "active").length;

  return (
    <main className="zas-admin-page zas-admin-users-page">
      <AdminManagementHeader
        createAdminAction={
          <AdminCreateAdminDialog>
            <div className="zas-admin-user-create-card">
              <CreateAdminForm events={events} />
            </div>
          </AdminCreateAdminDialog>
        }
      />

      <section
        aria-label="Ringkasan administrator"
        className="zas-admin-users-counts"
      >
        <article className="zas-admin-summary-card is-events">
          <div className="zas-admin-summary-head"><p>Total administrator</p></div>
          <strong>{users.length}</strong>
          <span>Sesuai pencarian dan filter</span>
        </article>
        <article className="zas-admin-summary-card is-published">
          <div className="zas-admin-summary-head"><p>Active</p></div>
          <strong>{activeCount}</strong>
          <span>Akun yang dapat mengakses sistem</span>
        </article>
        <article className="zas-admin-summary-card is-draft">
          <div className="zas-admin-summary-head"><p>Inactive / Suspended</p></div>
          <strong>{inactiveCount}</strong>
          <span>Akun yang ditolak oleh session validation</span>
        </article>
      </section>

      <section aria-label="Cari administrator" className="zas-admin-card zas-admin-wide-card">
        <form action="/admin/users" className="zas-media-filter-form" method="get">
          <div className="zas-media-filter-field">
            <label htmlFor="admin-users-query">Cari nama atau email</label>
            <input
              defaultValue={filters.q}
              id="admin-users-query"
              maxLength={120}
              name="q"
              type="search"
            />
          </div>
          <div className="zas-media-filter-field">
            <label htmlFor="admin-users-role">Role</label>
            <select defaultValue={filters.role ?? ""} id="admin-users-role" name="role">
              <option value="">Semua role</option>
              {roleCodes.map((roleCode) => (
                <option key={roleCode} value={roleCode}>{roleCode}</option>
              ))}
            </select>
          </div>
          <div className="zas-media-filter-field">
            <label htmlFor="admin-users-status">Status</label>
            <select defaultValue={filters.status ?? ""} id="admin-users-status" name="status">
              <option value="">Semua status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
          <div className="zas-media-filter-actions">
            <button className="zas-admin-primary-button" type="submit">Terapkan</button>
            <Link className="zas-admin-secondary-button" href="/admin/users">Reset</Link>
          </div>
        </form>
      </section>

      <AdminUserManagement
        actorAdminUserId={session.id}
        events={events}
        users={users}
      />
    </main>
  );
}
