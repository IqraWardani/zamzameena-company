import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminSuccessPopup } from "@/components/admin/admin-success-popup";
import { MediaDashboardShell } from "@/components/admin/media/media-dashboard-shell";
import { MediaRowActions } from "@/components/admin/media/media-row-actions";
import { requireAdminPermission } from "@/lib/admin/authorization";
import { getAvailableAdminDashboardChoices } from "@/lib/admin/dashboard-choices";
import { DEFAULT_TIMEZONE } from "@/lib/shared/date-time";
import { getAdminMediaDashboardData } from "@/lib/media/queries";
import { MEDIA_PERMISSIONS } from "@/lib/media/validation";

type AdminMediaPageProps = {
  searchParams: Promise<{
    q?: string;
    categoryId?: string;
    status?: string;
    sort?: string;
    page?: string;
    notice?: string;
  }>;
};

function formatMediaDate(date: Date | null): string {
  if (!date) return "Belum dipublikasikan";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: DEFAULT_TIMEZONE,
  }).format(date);
}

function statusLabel(status: string): string {
  switch (status) {
    case "published":
      return "Published";
    case "archived":
      return "Archived";
    default:
      return "Draft";
  }
}

function buildPageHref(
  filters: { q: string; categoryId: string; status: string; sort: string },
  page: number,
): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.categoryId) params.set("categoryId", filters.categoryId);
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  if (filters.sort && filters.sort !== "newest") params.set("sort", filters.sort);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/admin/media?${query}` : "/admin/media";
}

export default async function AdminMediaPage({ searchParams }: AdminMediaPageProps) {
  const { session, decision } = await requireAdminPermission(
    MEDIA_PERMISSIONS.read,
    "/admin/media",
  );
  if (!session) redirect("/admin/login");
  if (!decision.allowed) redirect("/admin/access-denied");

  const query = await searchParams;
  const parsedPage = Number.parseInt(query.page ?? "1", 10);
  const data = await getAdminMediaDashboardData({
    q: query.q,
    categoryId: query.categoryId,
    status: query.status,
    sort: query.sort,
    page: Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
  });

  const canManage = session.permissions.includes(MEDIA_PERMISSIONS.manage);
  const switchDashboardHref = getAvailableAdminDashboardChoices(session.permissions)
    .find((choice) => choice.kind === "event")?.href;
  const hasActiveFilters = Boolean(
    data.filters.q ||
      data.filters.categoryId ||
      (data.filters.status && data.filters.status !== "all") ||
      (data.filters.sort && data.filters.sort !== "newest"),
  );

  return (
    <main className="zas-admin-page">
      <MediaDashboardShell
        canManage={canManage}
        summary={data.summary}
        switchDashboardHref={switchDashboardHref}
      />

      {query.notice === "created" && (
        <AdminSuccessPopup message="Media baru berhasil disimpan." />
      )}
      {query.notice === "published" && (
        <AdminSuccessPopup message="Artikel berhasil dipublikasikan." />
      )}

      <section aria-label="Filter media" className="zas-admin-card zas-admin-wide-card">
        <form action="/admin/media" className="zas-media-filter-form" method="get">
          <div className="zas-media-filter-field">
            <label htmlFor="media-filter-q">Cari Judul atau Slug</label>
            <input
              defaultValue={data.filters.q}
              id="media-filter-q"
              maxLength={120}
              name="q"
              placeholder="Cari artikel, berita, atau dokumentasi..."
              type="search"
            />
          </div>

          <div className="zas-media-filter-field">
            <label htmlFor="media-filter-category">Kategori</label>
            <select
              defaultValue={data.filters.categoryId}
              id="media-filter-category"
              name="categoryId"
            >
              <option value="">Semua Kategori</option>
              {data.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>

          <div className="zas-media-filter-field">
            <label htmlFor="media-filter-status">Status</label>
            <select
              defaultValue={data.filters.status}
              id="media-filter-status"
              name="status"
            >
              <option value="all">Semua Aktif</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          <div className="zas-media-filter-field">
            <label htmlFor="media-filter-sort">Urutkan</label>
            <select
              defaultValue={data.filters.sort}
              id="media-filter-sort"
              name="sort"
            >
              <option value="newest">Terbaru Dibuat</option>
              <option value="published_desc">Tanggal Publikasi</option>
              <option value="oldest">Terlama Dibuat</option>
              <option value="title_asc">Judul A–Z</option>
            </select>
          </div>

          <div className="zas-media-filter-actions">
            <button className="zas-admin-primary-button" type="submit">
              Terapkan
            </button>
            {hasActiveFilters && (
              <Link className="zas-admin-secondary-button" href="/admin/media">
                Reset
              </Link>
            )}
          </div>
        </form>
      </section>

      {data.items.length === 0 ? (
        <section className="zas-admin-card zas-admin-wide-card zas-media-empty-state">
          <h2>{hasActiveFilters ? "Media tidak ditemukan" : "Belum ada konten media"}</h2>
          <p>
            {hasActiveFilters
              ? "Tidak ada konten media yang cocok dengan kata kunci atau filter yang dipilih."
              : "Mulai publikasikan berita perusahaan, aktivitas bisnis, kemitraan, dan dokumentasi ZAMZAMEENA."}
          </p>
          <div className="zas-media-empty-actions">
            {hasActiveFilters ? (
              <Link className="zas-admin-secondary-button" href="/admin/media">
                Tampilkan Semua Media
              </Link>
            ) : (
              canManage && (
                <Link className="zas-admin-primary-link" href="/admin/media/new">
                  Buat Media Pertama
                </Link>
              )
            )}
          </div>
        </section>
      ) : (
        <section aria-label="Daftar media" className="zas-admin-card zas-admin-wide-card">
          <div className="zas-admin-table-wrap">
            <table className="zas-admin-table zas-media-table">
              <thead>
                <tr>
                  <th scope="col">Media</th>
                  <th scope="col">Kategori</th>
                  <th scope="col">Status</th>
                  <th scope="col">Tanggal Publikasi</th>
                  <th scope="col">Featured</th>
                  <th scope="col">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="zas-media-row-summary">
                        {item.hasCover ? (
                          <Image
                            alt={`Cover ${item.title}`}
                            className="zas-media-row-thumbnail"
                            height={54}
                            loading="lazy"
                            src={`/api/admin/media/image?postId=${encodeURIComponent(item.id)}`}
                            unoptimized
                            width={96}
                          />
                        ) : (
                          <span className="zas-media-row-thumbnail is-empty">
                            No Cover
                          </span>
                        )}
                        <div className="zas-media-row-title">
                          <strong>{item.title}</strong>
                          <span className="zas-admin-table-secondary">
                            /{item.slug}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>{item.category.name}</td>
                    <td>
                      <span className={`zas-admin-status is-${item.status}`}>
                        {statusLabel(item.status)}
                      </span>
                    </td>
                    <td>{formatMediaDate(item.publishedAt)}</td>
                    <td>
                      {item.isFeatured ? (
                        <span className="zas-media-featured-badge">Featured</span>
                      ) : (
                        <span className="zas-admin-table-secondary">Standard</span>
                      )}
                    </td>
                    <td>
                      <MediaRowActions
                        canManage={canManage}
                        isArchived={item.status === "archived"}
                        isDraft={item.status === "draft"}
                        mediaId={item.id}
                        title={item.title}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data.totalPages > 1 && (
            <nav aria-label="Paginasi media" className="zas-media-pagination">
              <span>
                Halaman {data.page} dari {data.totalPages} ({data.totalFiltered} item)
              </span>
              <div className="zas-media-pagination-links">
                {data.page > 1 && (
                  <Link
                    className="zas-admin-secondary-button"
                    href={buildPageHref(data.filters, data.page - 1)}
                  >
                    ← Sebelumnya
                  </Link>
                )}
                {data.page < data.totalPages && (
                  <Link
                    className="zas-admin-secondary-button"
                    href={buildPageHref(data.filters, data.page + 1)}
                  >
                    Berikutnya →
                  </Link>
                )}
              </div>
            </nav>
          )}
        </section>
      )}
    </main>
  );
}
