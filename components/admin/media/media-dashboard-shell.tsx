import Link from "next/link";
import { logout } from "@/app/admin/actions";
import type { MediaSummaryMetrics } from "@/lib/media/queries";

export function MediaDashboardShell({
  summary,
  canManage,
  showSummary = true,
  backHref,
  backLabel,
  switchDashboardHref,
  title = "Media Management",
  description = "Kelola berita, aktivitas, dokumentasi, dan publikasi ZAMZAMEENA.",
}: {
  summary?: MediaSummaryMetrics;
  canManage: boolean;
  showSummary?: boolean;
  backHref?: string;
  backLabel?: string;
  switchDashboardHref?: string;
  title?: string;
  description?: string;
}) {
  return (
    <>
      <header className="zas-admin-header">
        <div>
          <p className="zas-admin-eyebrow">ZAS MEDIA MANAGEMENT</p>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <div className="zas-admin-header-actions">
          {backHref && backLabel && (
            <Link className="zas-admin-text-link" href={backHref}>
              {backLabel}
            </Link>
          )}
          {!backHref && canManage && (
            <Link className="zas-admin-primary-link" href="/admin/media/new">
              + Buat Media
            </Link>
          )}
          <div className="zas-admin-dashboard-action-group">
            {switchDashboardHref && (
              <Link
                className="zas-admin-dashboard-switch"
                href={switchDashboardHref}
              >
                Pindah Dashboard
              </Link>
            )}
            <form action={logout}>
              <button className="zas-admin-logout" type="submit">
                Keluar
              </button>
            </form>
          </div>
        </div>
      </header>

      {showSummary && summary && (
        <section
          aria-label="Ringkasan Media"
          className="zas-admin-summary-grid zas-media-summary-grid"
        >
          <article className="zas-admin-summary-card is-events">
            <div className="zas-admin-summary-head">
              <p>Total Media</p>
            </div>
            <strong>{summary.total}</strong>
            <span>Konten media aktif (non-arsip)</span>
          </article>
          <article className="zas-admin-summary-card is-published">
            <div className="zas-admin-summary-head">
              <p>Published</p>
            </div>
            <strong>{summary.published}</strong>
            <span>Tayang di halaman media publik</span>
          </article>
          <article className="zas-admin-summary-card is-draft">
            <div className="zas-admin-summary-head">
              <p>Draft</p>
            </div>
            <strong>{summary.draft}</strong>
            <span>Masih dalam penyusunan internal</span>
          </article>
          <article className="zas-admin-summary-card is-registrations">
            <div className="zas-admin-summary-head">
              <p>Featured</p>
            </div>
            <strong>{summary.featured}</strong>
            <span>Ditandai tampil unggulan di beranda</span>
          </article>
        </section>
      )}
    </>
  );
}
