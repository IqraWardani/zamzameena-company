import { notFound, redirect } from "next/navigation";
import { AdminManagementHeader } from "@/components/admin/admin-management-header";
import { getAdminSession } from "@/lib/admin/authorization";
import {
  getAdminUserAuditHistory,
  getAdminUserProfile,
} from "@/lib/admin/admin-user-management";
import { isSuperAdminRole } from "@/lib/admin/role-catalog";

type AdminUserActivityPageProps = {
  params: Promise<{ adminUserId: string }>;
};

function roleLabel(roleCode: string): string {
  switch (roleCode) {
    case "super_admin":
      return "Super Admin";
    case "cms_editor":
      return "CMS Editor";
    case "event_admin":
      return "Event Admin";
    default:
      return `${roleCode} (legacy)`;
  }
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Makassar",
  }).format(new Date(value));
}

export default async function AdminUserActivityPage({
  params,
}: AdminUserActivityPageProps) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!isSuperAdminRole(session.roleCodes)) redirect("/admin/access-denied");

  const { adminUserId } = await params;
  const [user, auditHistory] = await Promise.all([
    getAdminUserProfile(adminUserId),
    getAdminUserAuditHistory(adminUserId),
  ]);
  if (!user) notFound();

  return (
    <main className="zas-admin-page zas-admin-users-page">
      <AdminManagementHeader />

      <section className="zas-admin-card zas-admin-wide-card">
        <div className="zas-admin-section-heading">
          <div>
            <p className="zas-admin-eyebrow">PROFIL ADMINISTRATOR</p>
            <h2>{user.fullName}</h2>
          </div>
          <span className={`zas-admin-status is-${user.status}`}>{user.status}</span>
        </div>
        <dl className="zas-admin-user-profile">
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          <div><dt>Role</dt><dd>{user.roleCodes.map(roleLabel).join(", ") || "Belum ditetapkan"}</dd></div>
          <div><dt>Dibuat</dt><dd>{formatDate(user.createdAt)}</dd></div>
          <div><dt>Terakhir login</dt><dd>{user.lastLoginAt ? formatDate(user.lastLoginAt) : "Belum pernah login"}</dd></div>
        </dl>
      </section>

      <section className="zas-admin-card zas-admin-wide-card">
        <div className="zas-admin-section-heading">
          <div>
            <p className="zas-admin-eyebrow">AUDIT LOG CMS</p>
            <h2>Aktivitas terkait akun</h2>
          </div>
        </div>
        {auditHistory.length === 0 ? (
          <p>Belum ada aktivitas yang tercatat untuk akun ini.</p>
        ) : (
          <div className="zas-admin-table-wrap">
            <table className="zas-admin-table">
              <thead>
                <tr>
                  <th scope="col">Waktu</th>
                  <th scope="col">Aktivitas</th>
                  <th scope="col">Jenis entitas</th>
                  <th scope="col">Pelaku</th>
                </tr>
              </thead>
              <tbody>
                {auditHistory.map((entry) => (
                  <tr key={entry.id}>
                    <td>{formatDate(entry.createdAt)}</td>
                    <td>{entry.action}</td>
                    <td>{entry.entityType}</td>
                    <td>{entry.actorName ?? "System / bootstrap"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
