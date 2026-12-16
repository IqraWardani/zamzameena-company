import {
  DEFAULT_TIMEZONE,
  dateTimeInputValues,
  localDateTimeToIso,
  slugify,
} from "@/lib/shared/date-time";
import {
  MAX_KEY_VISUAL_BYTES,
  validateKeyVisual,
  type KeyVisualContentType,
} from "@/lib/key-visual/validation";
import {
  getMediaDocumentImageIds,
  mediaDocumentHasContent,
  normalizeSubmittedMediaContent,
  type MediaContentDocument,
} from "@/lib/media/rich-content";

export const MEDIA_PERMISSIONS = {
  read: "media.read",
  manage: "media.manage",
} as const;

export const MEDIA_STATUSES = ["draft", "published", "archived"] as const;
export type MediaStatusValue = (typeof MEDIA_STATUSES)[number];

export const MEDIA_FORM_STATUSES = ["draft", "published"] as const;
export type MediaFormStatusValue = (typeof MEDIA_FORM_STATUSES)[number];

export const MEDIA_SORT_OPTIONS = [
  "newest",
  "oldest",
  "published_desc",
  "title_asc",
] as const;
export type MediaSortOption = (typeof MEDIA_SORT_OPTIONS)[number];

export const MEDIA_PAGE_SIZE = 12;
export const MAX_MEDIA_GALLERY_FILES = 10;
export const MAX_MEDIA_IMAGE_BYTES = MAX_KEY_VISUAL_BYTES;
export const MAX_MEDIA_UPLOAD_BYTES = MAX_MEDIA_IMAGE_BYTES;

export const MEDIA_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const MEDIA_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ValidatedMediaPostData = {
  title: string;
  slug: string;
  categoryId: string;
  excerpt: string | null;
  content: string;
  status: MediaFormStatusValue;
  isFeatured: boolean;
  publishedAt: Date | null;
};

export type MediaFormValidationResult =
  | { success: true; data: ValidatedMediaPostData }
  | { success: false; error: string; fieldErrors: Record<string, string> };

export type ValidatedMediaImage = {
  bytes: Uint8Array;
  contentType: KeyVisualContentType;
  originalFilename: string;
};

export function validateMediaUploadSize(
  coverFile: ValidatedMediaImage | null,
  galleryFiles: readonly ValidatedMediaImage[],
): string | null {
  const totalBytes =
    (coverFile?.bytes.byteLength ?? 0) +
    galleryFiles.reduce((total, file) => total + file.bytes.byteLength, 0);

  return totalBytes > MAX_MEDIA_UPLOAD_BYTES
    ? "Ukuran total Cover Image dan seluruh gambar galeri maksimal 8 MB."
    : null;
}

export function slugifyMediaTitle(title: string): string {
  return slugify(title);
}

export function isMediaUuid(value: string): boolean {
  return MEDIA_UUID_PATTERN.test(value);
}

export function validateSubmittedGalleryImageIds(
  entries: readonly FormDataEntryValue[],
  expectedCount: number,
  existingIds: readonly string[] = [],
): { ids: string[] } | { error: string } {
  if (entries.length !== expectedCount) {
    return { error: "Daftar file galeri tidak sesuai dengan file yang dikirim." };
  }
  const ids = entries.filter(
    (entry): entry is string => typeof entry === "string" && isMediaUuid(entry),
  );
  if (ids.length !== entries.length || new Set(ids).size !== ids.length) {
    return { error: "ID gambar galeri tidak valid." };
  }
  const existing = new Set(existingIds);
  if (ids.some((id) => existing.has(id))) {
    return { error: "ID gambar galeri baru bertabrakan dengan gambar yang sudah ada." };
  }
  return { ids };
}

export function mediaContentReferencesAllowed(
  document: MediaContentDocument,
  allowedGalleryIds: ReadonlySet<string>,
): boolean {
  return getMediaDocumentImageIds(document).every((id) => allowedGalleryIds.has(id));
}

export function isMediaStatusFilter(
  value?: string,
): value is "draft" | "published" | "archived" {
  return value === "draft" || value === "published" || value === "archived";
}

export function normalizeMediaSort(value?: string): MediaSortOption {
  if (
    value === "newest" ||
    value === "oldest" ||
    value === "published_desc" ||
    value === "title_asc"
  ) {
    return value;
  }
  return "newest";
}

export function formatMediaPublishDateTimeInput(
  value: Date | string | null | undefined,
): string {
  const parts = dateTimeInputValues(value, DEFAULT_TIMEZONE);
  return parts.date && parts.time ? `${parts.date}T${parts.time}` : "";
}

function parsePublishDateInput(raw: string): Date | null | "invalid" {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T00:00`
    : trimmed;

  const iso = localDateTimeToIso(normalized, DEFAULT_TIMEZONE);
  if (!iso) return "invalid";

  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date : "invalid";
}

function readStringField(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function validateMediaPostFormData(
  formData: FormData,
  now = new Date(),
): MediaFormValidationResult {
  const fieldErrors: Record<string, string> = {};

  const title = readStringField(formData, "title");
  if (title.length < 3 || title.length > 200) {
    fieldErrors.title = "Judul media harus diisi antara 3 hingga 200 karakter.";
  }

  const rawSlug = readStringField(formData, "slug").toLowerCase();
  const slug = rawSlug || slugifyMediaTitle(title);
  if (!slug || slug.length > 180 || !MEDIA_SLUG_PATTERN.test(slug)) {
    fieldErrors.slug =
      "Slug harus terdiri dari huruf kecil, angka, dan tanda hubung (maksimal 180 karakter).";
  }

  const categoryId = readStringField(formData, "categoryId");
  if (!categoryId || !isMediaUuid(categoryId)) {
    fieldErrors.categoryId = "Pilih kategori media yang valid.";
  }

  const excerptRaw = readStringField(formData, "excerpt");
  if (excerptRaw.length > 600) {
    fieldErrors.excerpt = "Ringkasan (excerpt) maksimal 600 karakter.";
  }
  const excerpt = excerptRaw || null;

  const contentRaw = formData.get("content");
  const rawContent = typeof contentRaw === "string" ? contentRaw : "";
  const normalizedContent = normalizeSubmittedMediaContent(rawContent);
  const content = normalizedContent.success ? normalizedContent.content : "";
  if (!normalizedContent.success) {
    fieldErrors.content = normalizedContent.error;
  }

  const statusRaw = readStringField(formData, "status");
  if (statusRaw !== "draft" && statusRaw !== "published") {
    fieldErrors.status = "Status media harus Draft atau Published.";
  }
  const status: MediaFormStatusValue =
    statusRaw === "published" ? "published" : "draft";

  if (
    status === "published" &&
    normalizedContent.success &&
    !mediaDocumentHasContent(normalizedContent.document) &&
    !fieldErrors.content
  ) {
    fieldErrors.content = "Konten artikel wajib diisi sebelum dipublikasikan.";
  }

  const featuredRaw = readStringField(formData, "isFeatured").toLowerCase();
  const isFeatured = featuredRaw === "yes" || featuredRaw === "true";

  const publishedAtRaw = readStringField(formData, "publishedAt");
  const parsedPublishAt = parsePublishDateInput(publishedAtRaw);
  let publishedAt: Date | null = null;
  if (parsedPublishAt === "invalid") {
    fieldErrors.publishedAt = "Format tanggal publikasi tidak valid.";
  } else if (parsedPublishAt) {
    publishedAt = parsedPublishAt;
  } else if (status === "published") {
    publishedAt = now;
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      success: false,
      error: "Periksa kembali data form media yang belum sesuai.",
      fieldErrors,
    };
  }

  return {
    success: true,
    data: {
      title,
      slug,
      categoryId,
      excerpt,
      content,
      status,
      isFeatured,
      publishedAt,
    },
  };
}

export async function validateSingleMediaImageEntry(
  entry: FormDataEntryValue | null,
  label: string,
): Promise<{ file: ValidatedMediaImage | null } | { error: string }> {
  if (entry === null) return { file: null };
  if (!(entry instanceof File)) {
    return { error: `File ${label} tidak valid.` };
  }
  if (entry.size === 0) {
    if (!entry.name) return { file: null };
    return { error: `File ${label} tidak boleh kosong.` };
  }
  if (entry.size > MAX_MEDIA_IMAGE_BYTES) {
    return { error: `Ukuran ${label} maksimal 8 MB.` };
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await entry.arrayBuffer());
  } catch {
    return { error: `File ${label} tidak dapat dibaca.` };
  }

  const validation = validateKeyVisual(entry, bytes);
  if (!validation.success) {
    return { error: validation.error };
  }

  return {
    file: {
      bytes,
      contentType: validation.contentType,
      originalFilename: validation.originalFilename,
    },
  };
}

export async function validateGalleryImageEntries(
  entries: FormDataEntryValue[],
): Promise<{ files: ValidatedMediaImage[] } | { error: string }> {
  const nonEmptyEntries = entries.filter(
    (entry): entry is File =>
      entry instanceof File && (entry.size > 0 || entry.name.trim().length > 0),
  );

  if (entries.some((entry) => !(entry instanceof File))) {
    return { error: "Terdapat file galeri yang tidak valid." };
  }

  if (nonEmptyEntries.length > MAX_MEDIA_GALLERY_FILES) {
    return {
      error: `Maksimal ${MAX_MEDIA_GALLERY_FILES} gambar galeri dapat diunggah sekaligus.`,
    };
  }

  const validatedFiles: ValidatedMediaImage[] = [];
  for (const [index, file] of nonEmptyEntries.entries()) {
    const result = await validateSingleMediaImageEntry(
      file,
      `gambar galeri #${index + 1}`,
    );
    if ("error" in result) {
      return { error: result.error };
    }
    if (result.file) {
      validatedFiles.push(result.file);
    }
  }

  return { files: validatedFiles };
}

export function selectExistingGalleryImagesToRemove<T extends { id: string }>(
  existingImages: readonly T[],
  entries: readonly FormDataEntryValue[],
): T[] {
  const requestedIds = new Set(
    entries.filter(
      (entry): entry is string =>
        typeof entry === "string" && isMediaUuid(entry),
    ),
  );
  return existingImages.filter((image) => requestedIds.has(image.id));
}
