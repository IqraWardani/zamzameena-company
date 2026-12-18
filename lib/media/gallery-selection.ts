import {
  isSupportedKeyVisualMetadata,
  MAX_KEY_VISUAL_BYTES,
} from "@/lib/key-visual/validation";
import {
  MAX_MEDIA_GALLERY_FILES,
  MAX_MEDIA_UPLOAD_BYTES,
} from "@/lib/media/validation";

type GalleryPreviewFile = {
  file: File;
};

export type GalleryFileSelectionResult =
  | { ok: true; files: File[]; totalBytes: number }
  | { ok: false; files: File[]; error: string };

export function replaceGalleryFormDataFiles(
  formData: FormData,
  files: readonly File[],
) {
  formData.delete("galleryImages");
  for (const file of files) {
    if (file.size === 0 && file.name.trim() === "") continue;
    formData.append("galleryImages", file);
  }
}

export function validateGalleryFileSelection(
  previousFiles: readonly File[],
  incomingFiles: readonly File[],
  otherMediaBytes: number | bigint,
): GalleryFileSelectionResult {
  const preservedFiles = [...previousFiles];
  const files = [...preservedFiles, ...incomingFiles];
  const invalid = (error: string): GalleryFileSelectionResult => ({
    ok: false,
    files: preservedFiles,
    error,
  });

  if (files.length > MAX_MEDIA_GALLERY_FILES) {
    return invalid(`Maksimal ${MAX_MEDIA_GALLERY_FILES} file galeri dapat diunggah.`);
  }

  for (const file of files) {
    if (!isSupportedKeyVisualMetadata(file.name, file.type)) {
      return invalid(`${file.name}: Pilih file PNG, JPG, atau WEBP yang valid.`);
    }
    if (!file.size || file.size > MAX_KEY_VISUAL_BYTES) {
      return invalid(
        `File galeri${file.name ? ` "${file.name}"` : ""} harus berukuran 1 byte hingga 8 MB.`,
      );
    }
  }

  const totalBytes = files.reduce((total, file) => total + file.size, 0);
  if (
    BigInt(otherMediaBytes) + BigInt(totalBytes) >
    BigInt(MAX_MEDIA_UPLOAD_BYTES)
  ) {
    return invalid(
      "Ukuran total Cover Image dan seluruh gambar galeri maksimal 8 MB.",
    );
  }

  return { ok: true, files, totalBytes };
}

export function galleryFileListsMatch(
  files: readonly File[],
  previews: readonly GalleryPreviewFile[],
) {
  return (
    files.length === previews.length &&
    files.every((file, index) => {
      const previewFile = previews[index].file;
      return (
        file.name === previewFile.name &&
        file.size === previewFile.size &&
        file.type === previewFile.type &&
        file.lastModified === previewFile.lastModified
      );
    })
  );
}

export function validateGalleryFormSubmission(
  files: readonly File[],
  previews: readonly GalleryPreviewFile[],
  otherMediaBytes: number | bigint,
  currentError: string,
) {
  const validation = validateGalleryFileSelection([], files, otherMediaBytes);
  if (!validation.ok) return validation.error;
  if (!galleryFileListsMatch(files, previews)) {
    return "Daftar file galeri berubah. Pilih ulang gambar sebelum menyimpan.";
  }

  return currentError || null;
}

export function revokeRemovedGalleryPreviewUrls(
  activeUrls: Set<string>,
  retainedUrls: ReadonlySet<string>,
  revoke: (url: string) => void,
) {
  for (const url of activeUrls) {
    if (retainedUrls.has(url)) continue;
    revoke(url);
    activeUrls.delete(url);
  }
}

export function revokeAllGalleryPreviewUrls(
  activeUrls: Set<string>,
  revoke: (url: string) => void,
) {
  for (const url of activeUrls) revoke(url);
  activeUrls.clear();
}
