"use client";

import Image from "next/image";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import type { MediaFormActionState } from "@/app/admin/media/actions";
import { slugify } from "@/lib/shared/date-time";
import {
  isSupportedKeyVisualMetadata,
  MAX_KEY_VISUAL_BYTES,
} from "@/lib/key-visual/validation";
import {
  MAX_MEDIA_GALLERY_FILES,
  MAX_MEDIA_UPLOAD_BYTES,
} from "@/lib/media/validation";
import type {
  AdminMediaEditPost,
  MediaCategoryItem,
} from "@/lib/media/queries";

const initialState: MediaFormActionState = {};

export function MediaPostForm({
  mode,
  categories,
  action,
  initialValues,
  initialPublishDateInput = "",
}: {
  mode: "create" | "edit";
  categories: MediaCategoryItem[];
  action: (
    previousState: MediaFormActionState,
    formData: FormData,
  ) => Promise<MediaFormActionState>;
  initialValues?: AdminMediaEditPost;
  initialPublishDateInput?: string;
}) {
  const [state, formAction, pending] = useActionState(action, initialState);

  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [slug, setSlug] = useState(initialValues?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(mode === "edit");
  const [status, setStatus] = useState<"draft" | "published">(
    initialValues?.status === "published" ? "published" : "draft",
  );
  const [isFeatured, setIsFeatured] = useState<"yes" | "no">(
    initialValues?.isFeatured ? "yes" : "no",
  );
  const [removeCover, setRemoveCover] = useState(false);

  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [coverError, setCoverError] = useState("");
  const [coverSelectionBytes, setCoverSelectionBytes] = useState(0);
  const [galleryPreviews, setGalleryPreviews] = useState<
    { name: string; url: string }[]
  >([]);
  const [gallerySelectionBytes, setGallerySelectionBytes] = useState(0);
  const [galleryError, setGalleryError] = useState("");
  const galleryInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!coverPreviewUrl) return;
    return () => URL.revokeObjectURL(coverPreviewUrl);
  }, [coverPreviewUrl]);

  useEffect(() => {
    return () => {
      for (const preview of galleryPreviews) {
        URL.revokeObjectURL(preview.url);
      }
    };
  }, [galleryPreviews]);

  function handleTitleChange(nextTitle: string) {
    setTitle(nextTitle);
    if (!slugTouched) {
      setSlug(slugify(nextTitle));
    }
  }

  function handleCoverChange(input: HTMLInputElement) {
    const file = input.files?.[0];
    setCoverError("");
    if (coverPreviewUrl) {
      URL.revokeObjectURL(coverPreviewUrl);
      setCoverPreviewUrl(null);
    }
    if (!file) {
      setCoverSelectionBytes(0);
      return;
    }

    if (!isSupportedKeyVisualMetadata(file.name, file.type)) {
      input.value = "";
      setCoverSelectionBytes(0);
      setCoverError("Pilih file PNG, JPG, atau WEBP yang valid.");
      return;
    }

    if (!file.size || file.size > MAX_KEY_VISUAL_BYTES) {
      input.value = "";
      setCoverSelectionBytes(0);
      setCoverError("Ukuran Cover Image harus 1 byte hingga 8 MB.");
      return;
    }

    if (file.size + gallerySelectionBytes > MAX_MEDIA_UPLOAD_BYTES) {
      input.value = "";
      setCoverSelectionBytes(0);
      setCoverError("Ukuran total Cover Image dan seluruh gambar galeri maksimal 8 MB.");
      return;
    }

    setRemoveCover(false);
    setCoverSelectionBytes(file.size);
    setCoverPreviewUrl(URL.createObjectURL(file));
  }

  function handleGalleryChange(input: HTMLInputElement) {
    const fileList = input.files;
    setGalleryError("");
    if (!fileList || fileList.length === 0) {
      setGalleryPreviews([]);
      setGallerySelectionBytes(0);
      return;
    }

    const files = Array.from(fileList);
    if (files.length > MAX_MEDIA_GALLERY_FILES) {
      input.value = "";
      setGalleryError(`Maksimal ${MAX_MEDIA_GALLERY_FILES} file galeri dapat diunggah sekaligus.`);
      setGalleryPreviews([]);
      setGallerySelectionBytes(0);
      return;
    }

    for (const file of files) {
      if (!isSupportedKeyVisualMetadata(file.name, file.type)) {
        input.value = "";
        setGalleryError(`${file.name}: Pilih file PNG, JPG, atau WEBP yang valid.`);
        setGalleryPreviews([]);
        setGallerySelectionBytes(0);
        return;
      }
      if (!file.size || file.size > MAX_KEY_VISUAL_BYTES) {
        input.value = "";
        setGalleryError(`File "${file.name}" harus berukuran 1 byte hingga 8 MB.`);
        setGalleryPreviews([]);
        setGallerySelectionBytes(0);
        return;
      }
    }

    const totalGalleryBytes = files.reduce((total, file) => total + file.size, 0);
    if (coverSelectionBytes + totalGalleryBytes > MAX_MEDIA_UPLOAD_BYTES) {
      input.value = "";
      setGalleryError("Ukuran total Cover Image dan seluruh gambar galeri maksimal 8 MB.");
      setGalleryPreviews([]);
      setGallerySelectionBytes(0);
      return;
    }

    setGalleryPreviews(
      files.map((file) => ({ name: file.name, url: URL.createObjectURL(file) })),
    );
    setGallerySelectionBytes(totalGalleryBytes);
  }

  const existingCoverUrl =
    mode === "edit" && initialValues?.coverObjectKey && !removeCover
      ? `/api/admin/media/image?postId=${encodeURIComponent(initialValues.id)}`
      : null;

  return (
    <form action={formAction} className="zas-admin-data-form zas-media-form">
      {state.error && (
        <p className="zas-admin-login-error" role="alert">
          {state.error}
        </p>
      )}
      {state.message && (
        <p className="zas-media-feedback-success" role="status">
          {state.message}
        </p>
      )}

      <div className="zas-media-form-field">
        <label htmlFor="media-title">Judul *</label>
        <input
          aria-describedby={state.fieldErrors?.title ? "media-title-error" : undefined}
          aria-invalid={Boolean(state.fieldErrors?.title)}
          id="media-title"
          maxLength={200}
          name="title"
          onChange={(event) => handleTitleChange(event.currentTarget.value)}
          placeholder="Contoh: Zamzameena Perluas Kemitraan Bisnis Regional"
          required
          type="text"
          value={title}
        />
        {state.fieldErrors?.title && (
          <p className="zas-admin-field-error" id="media-title-error" role="alert">
            {state.fieldErrors.title}
          </p>
        )}
      </div>

      <div className="zas-media-form-field">
        <div className="zas-media-label-row">
          <label htmlFor="media-slug">Slug *</label>
          {slugTouched && (
            <button
              className="zas-media-inline-reset"
              onClick={() => {
                setSlugTouched(false);
                setSlug(slugify(title));
              }}
              type="button"
            >
              Sinkronkan dari judul
            </button>
          )}
        </div>
        <input
          aria-describedby={state.fieldErrors?.slug ? "media-slug-error" : "media-slug-help"}
          aria-invalid={Boolean(state.fieldErrors?.slug)}
          id="media-slug"
          maxLength={180}
          name="slug"
          onChange={(event) => {
            setSlugTouched(true);
            setSlug(event.currentTarget.value.toLowerCase());
          }}
          placeholder="zamzameena-perluas-kemitraan-bisnis-regional"
          required
          type="text"
          value={slug}
        />
        <small className="zas-media-field-help" id="media-slug-help">
          Otomatis dibuat dari judul dan tetap dapat disesuaikan secara manual (huruf kecil, angka, dan tanda hubung).
        </small>
        {state.fieldErrors?.slug && (
          <p className="zas-admin-field-error" id="media-slug-error" role="alert">
            {state.fieldErrors.slug}
          </p>
        )}
      </div>

      <div className="zas-media-form-field">
        <label htmlFor="media-category">Kategori *</label>
        <select
          aria-describedby={state.fieldErrors?.categoryId ? "media-category-error" : undefined}
          aria-invalid={Boolean(state.fieldErrors?.categoryId)}
          defaultValue={initialValues?.categoryId ?? categories[0]?.id ?? ""}
          id="media-category"
          name="categoryId"
          required
        >
          {categories.length === 0 ? (
            <option value="">Kategori belum tersedia</option>
          ) : (
            categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))
          )}
        </select>
        {state.fieldErrors?.categoryId && (
          <p className="zas-admin-field-error" id="media-category-error" role="alert">
            {state.fieldErrors.categoryId}
          </p>
        )}
      </div>

      <div className="zas-media-form-field">
        <label htmlFor="media-cover">Cover Image</label>
        {(coverPreviewUrl || existingCoverUrl) && (
          <div className="zas-media-cover-preview">
            <Image
              alt={title ? `Preview cover ${title}` : "Preview cover media"}
              height={180}
              loading="lazy"
              src={coverPreviewUrl ?? existingCoverUrl ?? ""}
              unoptimized
              width={320}
            />
            <div className="zas-media-cover-meta">
              <span>
                {coverPreviewUrl
                  ? "Cover baru siap diunggah"
                  : initialValues?.coverFilename ?? "Cover tersimpan"}
              </span>
              {mode === "edit" && initialValues?.coverObjectKey && !coverPreviewUrl && (
                <button
                  className="zas-admin-small-button"
                  onClick={() => setRemoveCover(true)}
                  type="button"
                >
                  Hapus Cover
                </button>
              )}
            </div>
          </div>
        )}
        <input
          accept="image/png,image/jpeg,image/webp"
          id="media-cover"
          name="coverImage"
          onChange={(event) => {
            handleCoverChange(event.currentTarget);
          }}
          type="file"
        />
        <input name="removeCover" type="hidden" value={removeCover ? "1" : "0"} />
        <small className="zas-media-field-help">
          Format PNG, JPEG, atau WebP (maksimal 8 MB).
        </small>
        {(coverError || state.fieldErrors?.coverImage) && (
          <p className="zas-admin-field-error" role="alert">
            {coverError || state.fieldErrors?.coverImage}
          </p>
        )}
      </div>

      <div className="zas-media-form-field">
        <label htmlFor="media-excerpt">Excerpt</label>
        <textarea
          aria-describedby={state.fieldErrors?.excerpt ? "media-excerpt-error" : undefined}
          defaultValue={initialValues?.excerpt ?? ""}
          id="media-excerpt"
          maxLength={600}
          name="excerpt"
          placeholder="Ringkasan singkat artikel untuk kartu publikasi (maksimal 600 karakter)."
          rows={3}
        />
        {state.fieldErrors?.excerpt && (
          <p className="zas-admin-field-error" id="media-excerpt-error" role="alert">
            {state.fieldErrors.excerpt}
          </p>
        )}
      </div>

      <div className="zas-media-form-field">
        <label htmlFor="media-content">
          Article Content {status === "published" ? "*" : ""}
        </label>
        <textarea
          aria-describedby={state.fieldErrors?.content ? "media-content-error" : undefined}
          aria-invalid={Boolean(state.fieldErrors?.content)}
          defaultValue={initialValues?.content ?? ""}
          id="media-content"
          name="content"
          placeholder="Tulis isi artikel atau dokumentasi kegiatan di sini."
          required={status === "published"}
          rows={10}
        />
        {state.fieldErrors?.content && (
          <p className="zas-admin-field-error" id="media-content-error" role="alert">
            {state.fieldErrors.content}
          </p>
        )}
      </div>

      <div className="zas-media-form-field">
        <label htmlFor="media-gallery">Gallery / Dokumentasi Tambahan</label>
        <input
          accept="image/png,image/jpeg,image/webp"
          className="zas-media-gallery-file-input"
          id="media-gallery"
          multiple
          name="galleryImages"
          onChange={(event) => {
            handleGalleryChange(event.currentTarget);
          }}
          ref={galleryInputRef}
          type="file"
        />
        <button
          className="zas-admin-secondary-button"
          onClick={() => galleryInputRef.current?.click()}
          type="button"
        >
          Tambah Foto
        </button>
        <small className="zas-media-field-help">
          Opsional. Pilih hingga {MAX_MEDIA_GALLERY_FILES} gambar (PNG/JPEG/WebP, maks 8 MB per gambar).
          Ukuran total unggahan termasuk Cover Image maksimal {MAX_MEDIA_UPLOAD_BYTES / (1024 * 1024)} MB.
        </small>
        {(galleryError || state.fieldErrors?.galleryImages) && (
          <p className="zas-admin-field-error" role="alert">
            {galleryError || state.fieldErrors?.galleryImages}
          </p>
        )}

        {galleryPreviews.length > 0 && (
          <div className="zas-media-gallery-existing">
            <p className="zas-media-field-help">
              Foto baru yang akan ditambahkan ({galleryPreviews.length}):
            </p>
            <div className="zas-media-gallery-grid">
              {galleryPreviews.map((preview) => (
                <div className="zas-media-gallery-item" key={preview.url}>
                  <Image
                    alt={`Preview ${preview.name}`}
                    height={112}
                    loading="lazy"
                    src={preview.url}
                    unoptimized
                    width={168}
                  />
                  <span className="zas-media-gallery-filename">{preview.name}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {mode === "edit" &&
          initialValues?.galleryImages &&
          initialValues.galleryImages.length > 0 && (
            <div className="zas-media-gallery-existing">
              <p className="zas-media-field-help">
                Dokumentasi terpasang ({initialValues.galleryImages.length}):
              </p>
              <div className="zas-media-gallery-grid">
                {initialValues.galleryImages.map((image) => (
                  <label className="zas-media-gallery-item" key={image.id}>
                    <Image
                      alt={image.originalFilename}
                      height={112}
                      loading="lazy"
                      src={`/api/admin/media/image?galleryId=${encodeURIComponent(image.id)}`}
                      unoptimized
                      width={168}
                    />
                    <span className="zas-media-gallery-filename">
                      {image.originalFilename}
                    </span>
                    <span className="zas-media-gallery-remove">
                      <input
                        name="removeGalleryIds"
                        type="checkbox"
                        value={image.id}
                      />
                      Hapus saat disimpan
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
      </div>

      <div className="zas-media-form-field">
        <label htmlFor="media-published-at">Publish Date (WITA)</label>
        <input
          aria-describedby={state.fieldErrors?.publishedAt ? "media-published-error" : "media-published-help"}
          defaultValue={initialPublishDateInput}
          id="media-published-at"
          name="publishedAt"
          type="datetime-local"
        />
        <small className="zas-media-field-help" id="media-published-help">
          Opsional. Jika status Published dipilih dan tanggal dikosongkan, sistem mengisi waktu publikasi saat disimpan.
        </small>
        {state.fieldErrors?.publishedAt && (
          <p className="zas-admin-field-error" id="media-published-error" role="alert">
            {state.fieldErrors.publishedAt}
          </p>
        )}
      </div>

      <div className="zas-media-form-field">
        <label htmlFor="media-status">Status *</label>
        <select
          id="media-status"
          name="status"
          onChange={(event) => {
            setStatus(event.currentTarget.value === "published" ? "published" : "draft");
          }}
          value={status}
        >
          <option value="draft">Draft</option>
          <option value="published">Published</option>
        </select>
        {state.fieldErrors?.status && (
          <p className="zas-admin-field-error" role="alert">
            {state.fieldErrors.status}
          </p>
        )}
      </div>

      <div className="zas-media-form-field">
        <label htmlFor="media-featured">Featured on Home</label>
        <select
          id="media-featured"
          name="isFeatured"
          onChange={(event) => {
            setIsFeatured(event.currentTarget.value === "yes" ? "yes" : "no");
          }}
          value={isFeatured}
        >
          <option value="no">No</option>
          <option value="yes">Yes</option>
        </select>
      </div>

      <div className="zas-media-form-actions">
        <Link className="zas-admin-secondary-button" href="/admin/media">
          Batal
        </Link>
        <button
          className="zas-admin-primary-button"
          disabled={pending}
          name={mode === "edit" ? "submitIntent" : undefined}
          type="submit"
          value={mode === "edit" ? "save" : undefined}
        >
          {pending
            ? "Memproses..."
            : mode === "create"
              ? "Simpan Media"
              : status === "draft"
                ? "Simpan Draft"
                : "Simpan Perubahan"}
        </button>
        {mode === "edit" && status === "draft" && (
          <button
            className="zas-admin-primary-button zas-media-publish-button"
            disabled={pending}
            name="submitIntent"
            type="submit"
            value="publish"
          >
            {pending ? "Memproses..." : "Publish"}
          </button>
        )}
      </div>
    </form>
  );
}
