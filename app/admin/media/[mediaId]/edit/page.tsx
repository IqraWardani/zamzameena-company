import { notFound, redirect } from "next/navigation";
import { AdminSuccessPopup } from "@/components/admin/admin-success-popup";
import { updateMediaPost } from "@/app/admin/media/actions";
import { MediaDashboardShell } from "@/components/admin/media/media-dashboard-shell";
import { MediaPostForm } from "@/components/admin/media/media-post-form";
import styles from "@/components/admin/media/media-post-form.module.css";
import { requireAdminPermission } from "@/lib/admin/authorization";
import {
  getAdminMediaPostForEdit,
  listActiveMediaCategories,
} from "@/lib/media/queries";
import {
  formatMediaPublishDateTimeInput,
  MEDIA_PERMISSIONS,
} from "@/lib/media/validation";

type EditMediaPageProps = {
  params: Promise<{ mediaId: string }>;
  searchParams: Promise<{ notice?: string }>;
};

export default async function EditAdminMediaPage({
  params,
  searchParams,
}: EditMediaPageProps) {
  const { mediaId } = await params;
  const { session, decision } = await requireAdminPermission(
    MEDIA_PERMISSIONS.manage,
    `/admin/media/${mediaId}/edit`,
  );
  if (!session) redirect("/admin/login");
  if (!decision.allowed) redirect("/admin/access-denied");

  const [post, categories, query] = await Promise.all([
    getAdminMediaPostForEdit(mediaId),
    listActiveMediaCategories(),
    searchParams,
  ]);
  if (!post) notFound();

  return (
    <main className="zas-admin-page">
      <MediaDashboardShell
        backHref="/admin/media"
        backLabel="← Kembali ke Media Management"
        canManage={true}
        description={`Perbarui konten, cover image, galeri, atau status publikasi untuk "${post.title}".`}
        showSummary={false}
        title="Edit Media"
      />

      {query.notice === "published" ? (
        <AdminSuccessPopup message="Artikel berhasil dipublikasikan." />
      ) : query.notice === "updated" ? (
        <AdminSuccessPopup message="Perubahan media berhasil disimpan." />
      ) : null}

      <section className={`zas-admin-card zas-admin-wide-card ${styles.mediaCard}`}>
        <MediaPostForm
          action={updateMediaPost.bind(null, post.id)}
          categories={categories}
          initialPublishDateInput={formatMediaPublishDateTimeInput(post.publishedAt)}
          initialValues={post}
          mode="edit"
        />
      </section>
    </main>
  );
}
