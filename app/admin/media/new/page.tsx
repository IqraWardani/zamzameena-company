import { redirect } from "next/navigation";
import { createMediaPost } from "@/app/admin/media/actions";
import { MediaDashboardShell } from "@/components/admin/media/media-dashboard-shell";
import { MediaPostForm } from "@/components/admin/media/media-post-form";
import styles from "@/components/admin/media/media-post-form.module.css";
import { requireAdminPermission } from "@/lib/admin/authorization";
import { listActiveMediaCategories } from "@/lib/media/queries";
import { MEDIA_PERMISSIONS } from "@/lib/media/validation";

export default async function NewAdminMediaPage() {
  const { session, decision } = await requireAdminPermission(
    MEDIA_PERMISSIONS.manage,
    "/admin/media/new",
  );
  if (!session) redirect("/admin/login");
  if (!decision.allowed) redirect("/admin/access-denied");

  const categories = await listActiveMediaCategories();

  return (
    <main className="zas-admin-page">
      <MediaDashboardShell
        backHref="/admin/media"
        backLabel="← Kembali ke Media Management"
        canManage={true}
        description="Buat berita, aktivitas perusahaan, partnership, atau dokumentasi publikasi baru."
        showSummary={false}
        title="Buat Media Baru"
      />

      <section className={`zas-admin-card zas-admin-wide-card ${styles.mediaCard}`}>
        <MediaPostForm
          action={createMediaPost}
          categories={categories}
          mode="create"
        />
      </section>
    </main>
  );
}
