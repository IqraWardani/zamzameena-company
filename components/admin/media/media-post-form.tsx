"use client";

import Image from "next/image";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { MediaFormActionState } from "@/app/admin/media/actions";
import { MediaBlockEditor } from "@/components/admin/media/media-block-editor";
import styles from "@/components/admin/media/media-post-form.module.css";
import { slugify } from "@/lib/shared/date-time";
import {
  isSupportedKeyVisualMetadata,
  MAX_KEY_VISUAL_BYTES,
} from "@/lib/key-visual/validation";
import {
  getEffectiveMediaCoverBytes,
  MAX_MEDIA_GALLERY_FILES,
  MAX_MEDIA_UPLOAD_BYTES,
  omitUnselectedEditCover,
} from "@/lib/media/validation";
import {
  replaceGalleryFormDataFiles,
  revokeAllGalleryPreviewUrls,
  revokeRemovedGalleryPreviewUrls,
  validateGalleryFileSelection,
  validateGalleryFormSubmission,
} from "@/lib/media/gallery-selection";
import type {
  AdminMediaEditPost,
  MediaCategoryItem,
} from "@/lib/media/queries";

const initialState: MediaFormActionState = {};

function replaceGalleryInputFiles(
  input: HTMLInputElement,
  files: readonly File[],
) {
  const transfer = new DataTransfer();
  files.forEach((file) => transfer.items.add(file));
  input.files = transfer.files;
  return Array.from(input.files ?? []);
}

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
    { id: string; name: string; url: string; file: File }[]
  >([]);
  const [gallerySelectionBytes, setGallerySelectionBytes] = useState(0);
  const [galleryError, setGalleryError] = useState("");
  const [removedGalleryIds, setRemovedGalleryIds] = useState<string[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const galleryPreviewUrlsRef = useRef(new Set<string>());

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;

    const handleFormData = (event: FormDataEvent) => {
      replaceGalleryFormDataFiles(
        event.formData,
        Array.from(galleryInputRef.current?.files ?? []),
      );
      if (mode !== "edit") return;
      const coverInput = form.querySelector<HTMLInputElement>("#media-cover");
      omitUnselectedEditCover(
        event.formData,
        mode,
        (coverInput?.files?.length ?? 0) > 0,
      );
    };

    form.addEventListener("formdata", handleFormData);
    return () => {
      form.removeEventListener("formdata", handleFormData);
    };
  }, [mode]);

  useEffect(() => {
    if (!coverPreviewUrl) return;
    return () => URL.revokeObjectURL(coverPreviewUrl);
  }, [coverPreviewUrl]);

  useEffect(() => {
    const retainedUrls = new Set(galleryPreviews.map((preview) => preview.url));
    revokeRemovedGalleryPreviewUrls(
      galleryPreviewUrlsRef.current,
      retainedUrls,
      URL.revokeObjectURL,
    );
  }, [galleryPreviews]);

  useEffect(() => {
    const activeUrls = galleryPreviewUrlsRef.current;
    return () => {
      revokeAllGalleryPreviewUrls(activeUrls, URL.revokeObjectURL);
    };
  }, []);

  function handleTitleChange(nextTitle: string) {
    setTitle(nextTitle);
    if (!slugTouched) {
      setSlug(slugify(nextTitle));
    }
  }

  function getRetainedGalleryBytes() {
    if (mode !== "edit" || !initialValues) return BigInt(0);
    return initialValues.galleryImages
      .filter((image) => !removedGalleryIds.includes(image.id))
      .reduce((total, image) => total + image.byteSize, BigInt(0));
  }

  function getCoverBytesInUse(): bigint | null {
    if (mode !== "edit") return BigInt(coverSelectionBytes);
    return getEffectiveMediaCoverBytes(
      {
        objectKey: initialValues?.coverObjectKey ?? null,
        byteSize: initialValues?.coverByteSize ?? null,
      },
      coverPreviewUrl ? coverSelectionBytes : null,
      removeCover,
    );
  }

  function getOtherMediaBytesInUse(): bigint | null {
    const coverBytes = getCoverBytesInUse();
    return coverBytes === null
      ? null
      : coverBytes + getRetainedGalleryBytes();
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

    if (
      BigInt(file.size) +
        BigInt(gallerySelectionBytes) +
        getRetainedGalleryBytes() >
      BigInt(MAX_MEDIA_UPLOAD_BYTES)
    ) {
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
    if (!fileList || fileList.length === 0) return;

    const previousFiles = galleryPreviews.map((preview) => preview.file);
    const incomingFiles = Array.from(fileList);
    const restorePreviousSelection = () => {
      return replaceGalleryInputFiles(input, previousFiles);
    };
    const otherMediaBytes = getOtherMediaBytesInUse();
    if (otherMediaBytes === null) {
      restorePreviousSelection();
      setGalleryError(
        "Ukuran Cover Image tersimpan tidak tersedia. Ganti atau hapus cover untuk melanjutkan.",
      );
      return;
    }
    const selection = validateGalleryFileSelection(
      previousFiles,
      incomingFiles,
      otherMediaBytes,
    );
    if (!selection.ok) {
      const restoredFiles = restorePreviousSelection();
      setGalleryError(
        restoredFiles.length === previousFiles.length
          ? selection.error
          : "Pilihan file galeri sebelumnya tidak dapat dipulihkan. Pilih ulang gambar.",
      );
      return;
    }

    const selectedFiles = replaceGalleryInputFiles(input, selection.files);
    if (selectedFiles.length !== selection.files.length) {
      restorePreviousSelection();
      setGalleryError("File galeri tidak dapat disiapkan. Pilih ulang gambar.");
      return;
    }

    const nextPreviews = selectedFiles.map((file, index) => {
      const existingPreview = galleryPreviews[index];
      if (existingPreview) return { ...existingPreview, file };

      const url = URL.createObjectURL(file);
      galleryPreviewUrlsRef.current.add(url);
      return {
        id: crypto.randomUUID(),
        name: file.name,
        url,
        file,
      };
    });
    setGalleryPreviews(nextPreviews);
    setGallerySelectionBytes(
      selectedFiles.reduce((total, file) => total + file.size, 0),
    );
  }

  function removeGalleryPreview(id: string) {
    const nextPreviews = galleryPreviews.filter((preview) => preview.id !== id);
    const input = galleryInputRef.current;
    if (!input) return;

    const selectedFiles = replaceGalleryInputFiles(
      input,
      nextPreviews.map((preview) => preview.file),
    );
    if (selectedFiles.length !== nextPreviews.length) {
      replaceGalleryInputFiles(
        input,
        galleryPreviews.map((preview) => preview.file),
      );
      setGalleryError("File galeri tidak dapat diperbarui. Coba lagi.");
      return;
    }

    setGalleryError("");
    setGalleryPreviews(
      nextPreviews.map((preview, index) => ({
        ...preview,
        file: selectedFiles[index],
      })),
    );
    setGallerySelectionBytes(
      selectedFiles.reduce((total, file) => total + file.size, 0),
    );
  }

  function handleSubmitCapture(event: FormEvent<HTMLFormElement>) {
    if (coverError) {
      event.preventDefault();
      return;
    }

    const input = galleryInputRef.current;
    if (!input) return;

    const selectedFiles = Array.from(input.files ?? []);
    const coverFile = event.currentTarget.querySelector<HTMLInputElement>(
      'input[name="coverImage"]',
    )?.files?.[0];
    const otherMediaBytes = getOtherMediaBytesInUse();
    if (otherMediaBytes === null) {
      event.preventDefault();
      setCoverError(
        "Ukuran Cover Image tersimpan tidak tersedia. Ganti atau hapus cover untuk melanjutkan.",
      );
      return;
    }
    if (mode === "create" && !coverFile) {
      event.preventDefault();
      setCoverError("Cover Image wajib diunggah.");
      return;
    }
    if (coverFile && !coverFile.size) {
      event.preventDefault();
      setCoverError("File Cover Image tidak boleh kosong.");
      return;
    }
    const error = validateGalleryFormSubmission(
      selectedFiles,
      galleryPreviews,
      otherMediaBytes,
      galleryError,
    );
    if (error) {
      event.preventDefault();
      setGalleryError(error);
    }
  }

  const existingCoverUrl =
    mode === "edit" && initialValues?.coverObjectKey && !removeCover
      ? `/api/admin/media/image?postId=${encodeURIComponent(initialValues.id)}`
      : null;

  return (
    <form
      action={formAction}
      className={`zas-admin-data-form zas-media-form ${styles.form}`}
      onSubmitCapture={handleSubmitCapture}
      ref={formRef}
    >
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

      <section aria-labelledby="media-info-heading" className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 id="media-info-heading">Informasi Artikel</h2>
          <p>Lengkapi judul, alamat, dan kategori artikel.</p>
        </div>
        <div className={styles.articleFields}>
          <div className={`zas-media-form-field ${styles.fieldFull}`}>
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
        </div>
      </section>

      <section aria-labelledby="media-cover-heading" className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 id="media-cover-heading">Cover Image</h2>
          <p>Unggah gambar utama yang mewakili artikel.</p>
        </div>
        <div className="zas-media-form-field">
          <label htmlFor="media-cover">
            Pilih gambar sampul{mode === "create" ? " *" : ""}
          </label>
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
                    onClick={() => {
                      setRemoveCover(true);
                      setCoverError("");
                    }}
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
            required={mode === "create"}
            type="file"
          />
          <input name="removeCover" type="hidden" value={removeCover ? "1" : "0"} />
          <small className="zas-media-field-help">
            {mode === "edit" && initialValues?.coverObjectKey
              ? "Biarkan kosong untuk mempertahankan cover saat ini. "
              : ""}
            Format PNG, JPEG, atau WebP (maksimal 8 MB).
          </small>
          {(coverError || state.fieldErrors?.coverImage) && (
            <p className="zas-admin-field-error" role="alert">
              {coverError || state.fieldErrors?.coverImage}
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="media-content-heading" className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 id="media-content-heading">Konten Artikel</h2>
          <p>Susun ringkasan, isi artikel, dan gambar pendukung.</p>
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
            Block Editor {status === "published" ? "*" : ""}
          </label>
          <MediaBlockEditor
            fieldError={state.fieldErrors?.content}
            galleryImages={[
              ...(initialValues?.galleryImages ?? [])
                .filter((image) => !removedGalleryIds.includes(image.id))
                .map((image) => ({
                  id: image.id,
                  name: image.originalFilename,
                  src: `/api/admin/media/image?galleryId=${encodeURIComponent(image.id)}`,
                  caption: image.caption,
                })),
              ...galleryPreviews.map((image) => ({
                id: image.id,
                name: image.name,
                src: image.url,
                caption: null,
              })),
            ]}
            initialContent={initialValues?.content ?? ""}
            onRequestGalleryUpload={() => galleryInputRef.current?.click()}
          />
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
                  <input
                    key={preview.id}
                    name="galleryImageIds"
                    type="hidden"
                    value={preview.id}
                  />
                ))}
                {galleryPreviews.map((preview) => (
                  <div className="zas-media-gallery-item" key={preview.id}>
                    <Image
                      alt={`Preview ${preview.name}`}
                      height={112}
                      loading="lazy"
                      src={preview.url}
                      unoptimized
                      width={168}
                    />
                    <span className="zas-media-gallery-filename">{preview.name}</span>
                    <span className="zas-media-gallery-filename">Available to insert inline</span>
                    <label className="zas-media-gallery-public">
                      <input
                        name="publicGalleryImageIds"
                        type="checkbox"
                        value={preview.id}
                      />
                      Tampilkan di Galeri Publik
                    </label>
                    <button
                      className="zas-admin-small-button"
                      onClick={() => removeGalleryPreview(preview.id)}
                      type="button"
                    >
                      Remove photo
                    </button>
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
                    <div className="zas-media-gallery-item" key={image.id}>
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
                      <label className="zas-media-gallery-remove">
                        <input
                          checked={removedGalleryIds.includes(image.id)}
                          name="removeGalleryIds"
                          onChange={(event) => {
                            setRemovedGalleryIds((current) =>
                              event.currentTarget.checked
                                ? [...current, image.id]
                                : current.filter((id) => id !== image.id),
                            );
                          }}
                          type="checkbox"
                          value={image.id}
                        />
                        Hapus saat disimpan
                      </label>
                      <label className="zas-media-gallery-public">
                        <input
                          defaultChecked={image.showInPublicGallery}
                          name="publicGalleryImageIds"
                          type="checkbox"
                          value={image.id}
                        />
                        Tampilkan di Galeri Publik
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>
      </section>

      <section aria-labelledby="media-publication-heading" className={styles.section}>
        <div className={styles.sectionHeader}>
          <h2 id="media-publication-heading">Pengaturan Publikasi</h2>
          <p>Atur jadwal, status, dan penempatan artikel.</p>
        </div>
        <div className={styles.publicationGrid}>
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
        </div>
      </section>

      <div className={`zas-media-form-actions ${styles.actions}`}>
        <Link className="zas-admin-danger-button" href="/admin/media">
          Batal
        </Link>
        <button
          className={`zas-admin-primary-button zas-media-publish-button${status === "published" ? ` ${styles.publishNow}` : ""}`}
          disabled={pending}
          name={mode === "edit" ? "submitIntent" : undefined}
          type="submit"
          value={mode === "edit" ? "save" : undefined}
        >
          {pending
            ? "Memproses..."
            : status === "published"
              ? "Publish Now"
              : mode === "create"
                ? "Simpan Media"
                : "Simpan Draft"}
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
