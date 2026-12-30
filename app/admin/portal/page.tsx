import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { logout } from "@/app/admin/actions";
import { getAvailableAdminDashboardChoices } from "@/lib/admin/dashboard-choices";
import { getAdminSession } from "@/lib/admin/authorization";
import { isSuperAdminRole } from "@/lib/admin/role-catalog";

export const metadata: Metadata = {
  title: "Pilih Dashboard",
  robots: { index: false, follow: false },
};

export default async function AdminPortalPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  if (!isSuperAdminRole(session.roleCodes)) {
    if (session.roleCodes.includes("cms_editor")) redirect("/admin/media");
    if (session.roleCodes.includes("event_admin")) redirect("/admin");
  }

  const choices = getAvailableAdminDashboardChoices(
    session.permissions,
    session.roleCodes,
  );
  if (choices.length === 0) redirect("/admin/access-denied");

  return (
    <main className="zas-admin-page zas-admin-dashboard-portal">
      <section
        aria-labelledby="admin-dashboard-portal-title"
        className="zas-admin-card zas-admin-wide-card zas-admin-dashboard-portal-card"
      >
        <header className="zas-admin-header">
          <div>
            <p className="zas-admin-eyebrow">ZAMZAMEENA AINSA SYNERGY</p>
            <h1 id="admin-dashboard-portal-title">Pilih Dashboard</h1>
            <p>Pilih halaman administrasi yang ingin Anda buka.</p>
          </div>
          <form action={logout} data-admin-logout="">
            <button className="zas-admin-logout" type="submit">
              Keluar
            </button>
          </form>
        </header>

        <div className="zas-admin-dashboard-portal-grid">
          {choices.map((choice) => (
            <article
              className={`zas-admin-dashboard-choice zas-admin-dashboard-choice--${choice.kind}`}
              key={choice.href}
            >
              <div>
                <p className="zas-admin-eyebrow">
                  {choice.kind === "event"
                    ? "EVENT DASHBOARD"
                    : choice.kind === "cms"
                      ? "MEDIA CMS"
                      : "ADMINISTRATOR"}
                </p>
                <h2>{choice.title}</h2>
                <p>{choice.description}</p>
              </div>
              <Link className="zas-admin-primary-link" href={choice.href}>
                {choice.label}
              </Link>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
