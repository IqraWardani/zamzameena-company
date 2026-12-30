"use server";

import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/cms";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cmsPrisma as prisma } from "@/lib/db/cms";
import { requireAdminPermission } from "@/lib/admin/authorization";
import {
  createMediaCoverObjectKey,
  createMediaGalleryObjectKey,
  deleteMediaImageObject,
  uploadMediaImageObject,
} from "@/lib/media/storage";
import {
  applyMediaSubmissionIntent,
  buildMediaPublishFormData,
  buildMediaArchiveMutation,
  isSelectableMediaCategory,
} from "@/lib/media/policy";
import {
  isMediaUuid,
  MEDIA_PERMISSIONS,
  selectExistingGalleryImagesToRemove,
  splitGalleryVisibilityUpdates,
  validateGalleryImageEntries,
  validateSubmittedGalleryImageIds,
  validateSubmittedPublicGalleryImageIds,
  mediaContentReferencesAllowed,
  validateMediaUploadSize,
  validateMediaUploadTotalBytes,
  getEffectiveMediaCoverBytes,
  validateMediaPostFormData,
  validateMediaCoverEntry,
  formatMediaPublishDateTimeInput,
  type ValidatedMediaImage,
} from "@/lib/media/validation";
import { normalizeSubmittedMediaContent } from "@/lib/media/rich-content";

export type MediaFormActionState = {
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
};

export type MediaArchiveActionState = {
  error?: string;
  message?: string;
};

async function assertMediaManagePermission(routeLabel: string) {
  const { session, decision } = await requireAdminPermission(
    MEDIA_PERMISSIONS.manage,
    routeLabel,
  );
  if (!session) redirect("/admin/login");
  if (!decision.allowed) redirect("/admin/access-denied");
  return session;
}

function isUniqueSlugConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

async function cleanupUploadedKeys(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const results = await Promise.allSettled(
    keys.map((key) => deleteMediaImageObject(key)),
  );
  const failedCount = results.filter((result) => result.status === "rejected").length;
  if (failedCount > 0) {
    console.error("Failed to clean up media storage objects.", {
      attemptedCount: keys.length,
      failedCount,
    });
  }
}

async function uploadMediaAssets(
  mediaPostId: string,
  coverFile: ValidatedMediaImage | null,
  galleryFiles: ValidatedMediaImage[],
): Promise<
  | {
      coverKey: string | null;
      galleryKeys: string[];
      uploadedKeys: string[];
    }
  | { error: string }
> {
  const uploadedKeys: string[] = [];
  let coverKey: string | null = null;
  const galleryKeys: string[] = [];

  try {
    if (coverFile) {
      coverKey = createMediaCoverObjectKey(mediaPostId, coverFile.contentType);
      await uploadMediaImageObject({
        key: coverKey,
        bytes: coverFile.bytes,
        contentType: coverFile.contentType,
      });
      uploadedKeys.push(coverKey);
    }

    for (const file of galleryFiles) {
      const key = createMediaGalleryObjectKey(mediaPostId, file.contentType);
      await uploadMediaImageObject({
        key,
        bytes: file.bytes,
        contentType: file.contentType,
      });
      uploadedKeys.push(key);
      galleryKeys.push(key);
    }

    return { coverKey, galleryKeys, uploadedKeys };
  } catch (error) {
    console.error("Failed to upload media assets to storage:", error);
    await cleanupUploadedKeys(uploadedKeys);
    return {
      error: "Gambar gagal diunggah ke storage. Pastikan konfigurasi storage aktif.",
    };
  }
}

export async function createMediaPost(
  _previousState: MediaFormActionState,
  formData: FormData,
): Promise<MediaFormActionState> {
  const session = await assertMediaManagePermission("/admin/media/new");

  const validation = validateMediaPostFormData(formData);
  if (!validation.success) {
    return {
      error: validation.error,
      fieldErrors: validation.fieldErrors,
    };
  }

  const category = await prisma.mediaCategory.findUnique({
    where: { id: validation.data.categoryId },
    select: { isActive: true },
  });
  if (!isSelectableMediaCategory(category)) {
    return {
      error: "Kategori media tidak ditemukan.",
      fieldErrors: { categoryId: "Pilih kategori media yang aktif." },
    };
  }

  const existingSlug = await prisma.mediaPost.findUnique({
    where: { slug: validation.data.slug },
    select: { id: true },
  });
  if (existingSlug) {
    return {
      error: "Slug media sudah digunakan. Gunakan slug yang berbeda.",
      fieldErrors: { slug: "Slug sudah digunakan oleh media lain." },
    };
  }

  const coverResult = await validateMediaCoverEntry(
    formData.get("coverImage"),
    "create",
  );
  if ("error" in coverResult) {
    return {
      error: coverResult.error,
      fieldErrors: { coverImage: coverResult.error },
    };
  }

  const galleryResult = await validateGalleryImageEntries(
    formData.getAll("galleryImages"),
  );
  if ("error" in galleryResult) {
    return {
      error: galleryResult.error,
      fieldErrors: { galleryImages: galleryResult.error },
    };
  }
  const galleryImageIdsResult = validateSubmittedGalleryImageIds(
    formData.getAll("galleryImageIds"),
    galleryResult.files.length,
  );
  if ("error" in galleryImageIdsResult) {
    return {
      error: galleryImageIdsResult.error,
      fieldErrors: { galleryImages: galleryImageIdsResult.error },
    };
  }
  const publicGalleryImageIdsResult = validateSubmittedPublicGalleryImageIds(
    formData.getAll("publicGalleryImageIds"),
    galleryImageIdsResult.ids,
  );
  if ("error" in publicGalleryImageIdsResult) {
    return {
      error: publicGalleryImageIdsResult.error,
      fieldErrors: { galleryImages: publicGalleryImageIdsResult.error },
    };
  }
  const normalizedContent = normalizeSubmittedMediaContent(validation.data.content);
  if (
    !normalizedContent.success ||
    !mediaContentReferencesAllowed(
      normalizedContent.document,
      new Set(galleryImageIdsResult.ids),
    )
  ) {
    return {
      error: "Artikel merujuk gambar galeri yang tidak tersedia.",
      fieldErrors: { content: "Pilih kembali gambar galeri yang digunakan di artikel." },
    };
  }
  const uploadSizeError = validateMediaUploadSize(
    coverResult.file,
    galleryResult.files,
  );
  if (uploadSizeError) {
    return { error: uploadSizeError };
  }

  const mediaId = randomUUID();
  const uploadOutcome = await uploadMediaAssets(
    mediaId,
    coverResult.file,
    galleryResult.files,
  );
  if ("error" in uploadOutcome) {
    return { error: uploadOutcome.error };
  }

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.mediaPost.create({
        data: {
          id: mediaId,
          title: validation.data.title,
          slug: validation.data.slug,
          categoryId: validation.data.categoryId,
          excerpt: validation.data.excerpt,
          content: validation.data.content,
          status: validation.data.status,
          isFeatured: validation.data.isFeatured,
          publishedAt: validation.data.publishedAt,
          coverObjectKey: uploadOutcome.coverKey,
          coverFilename: coverResult.file?.originalFilename ?? null,
          coverContentType: coverResult.file?.contentType ?? null,
          coverByteSize: coverResult.file
            ? BigInt(coverResult.file.bytes.byteLength)
            : null,
          createdByAdminUserId: session.id,
          updatedByAdminUserId: session.id,
        },
      });

      if (galleryResult.files.length > 0) {
        await transaction.mediaGalleryImage.createMany({
          data: galleryResult.files.map((file, index) => ({
              id: galleryImageIdsResult.ids[index],
            mediaPostId: mediaId,
            objectKey: uploadOutcome.galleryKeys[index],
            originalFilename: file.originalFilename,
            contentType: file.contentType,
            byteSize: BigInt(file.bytes.byteLength),
            showInPublicGallery: publicGalleryImageIdsResult.ids.has(
              galleryImageIdsResult.ids[index],
            ),
            sortOrder: index,
            uploadedByAdminUserId: session.id,
          })),
        });
      }

      await transaction.auditLog.create({
        data: {
          actorAdminUserId: session.id,
          action: "media_post_created",
          entityType: "media_post",
          entityId: mediaId,
          metadata: {
            slug: validation.data.slug,
            status: validation.data.status,
            isFeatured: validation.data.isFeatured,
            galleryCount: galleryResult.files.length,
          },
        },
      });
    });
  } catch (error) {
    await cleanupUploadedKeys(uploadOutcome.uploadedKeys);
    if (isUniqueSlugConflict(error)) {
      return {
        error: "Slug media sudah digunakan. Gunakan slug yang berbeda.",
        fieldErrors: { slug: "Slug sudah digunakan oleh media lain." },
      };
    }
    console.error("Failed to create media post:", error);
    return { error: "Media belum berhasil disimpan. Silakan coba kembali." };
  }

  revalidatePath("/admin/media");
  if (validation.data.status === "published") {
    revalidatePath("/media/zamzameena-news");
    revalidatePath(`/media/zamzameena-news/${validation.data.slug}`);
    if (validation.data.isFeatured) revalidatePath("/");
  }
  redirect("/admin/media?notice=created");
}

export async function updateMediaPost(
  mediaId: string,
  _previousState: MediaFormActionState,
  formData: FormData,
): Promise<MediaFormActionState> {
  if (!isMediaUuid(mediaId)) {
    return { error: "ID media tidak valid." };
  }
  const session = await assertMediaManagePermission(`/admin/media/${mediaId}/edit`);

  const existingPost = await prisma.mediaPost.findFirst({
    where: {
      id: mediaId,
      deletedAt: null,
      status: { not: "archived" },
    },
    select: {
      id: true,
      title: true,
      slug: true,
      categoryId: true,
      excerpt: true,
      content: true,
      status: true,
      isFeatured: true,
      publishedAt: true,
      coverObjectKey: true,
      coverByteSize: true,
      galleryImages: {
        select: { id: true, objectKey: true, sortOrder: true, byteSize: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      },
    },
  });
  if (!existingPost) {
    return { error: "Media tidak ditemukan atau sudah diarsipkan." };
  }

  const returnToList = formData.get("returnToList") === "1";
  if (returnToList && formData.get("submitIntent") !== "publish") {
    return { error: "Aksi publikasi dari daftar tidak valid." };
  }
  if (returnToList && existingPost.status !== "draft") {
    return { error: "Hanya artikel Draft yang dapat dipublikasikan dari daftar." };
  }

  const updateFormData = returnToList
    ? buildMediaPublishFormData({
        title: existingPost.title,
        slug: existingPost.slug,
        categoryId: existingPost.categoryId,
        excerpt: existingPost.excerpt,
        content: existingPost.content,
        isFeatured: existingPost.isFeatured,
        publishedAtInput: formatMediaPublishDateTimeInput(existingPost.publishedAt),
      })
    : formData;
  const submitIntent = applyMediaSubmissionIntent(updateFormData);
  if (!submitIntent) {
    return { error: "Aksi publikasi tidak valid." };
  }

  const validation = validateMediaPostFormData(updateFormData);
  if (!validation.success) {
    return {
      error: validation.error,
      fieldErrors: validation.fieldErrors,
    };
  }

  const category = await prisma.mediaCategory.findUnique({
    where: { id: validation.data.categoryId },
    select: { isActive: true },
  });
  if (!isSelectableMediaCategory(category)) {
    return {
      error: "Kategori media tidak ditemukan.",
      fieldErrors: { categoryId: "Pilih kategori media yang aktif." },
    };
  }

  const duplicateSlug = await prisma.mediaPost.findFirst({
    where: { slug: validation.data.slug, id: { not: mediaId } },
    select: { id: true },
  });
  if (duplicateSlug) {
    return {
      error: "Slug media sudah digunakan. Gunakan slug yang berbeda.",
      fieldErrors: { slug: "Slug sudah digunakan oleh media lain." },
    };
  }

  const coverResult = await validateMediaCoverEntry(
    updateFormData.get("coverImage"),
    "edit",
  );
  if ("error" in coverResult) {
    return {
      error: coverResult.error,
      fieldErrors: { coverImage: coverResult.error },
    };
  }

  const galleryResult = await validateGalleryImageEntries(
    updateFormData.getAll("galleryImages"),
  );
  if ("error" in galleryResult) {
    return {
      error: galleryResult.error,
      fieldErrors: { galleryImages: galleryResult.error },
    };
  }
  const galleryImageIdsResult = validateSubmittedGalleryImageIds(
    updateFormData.getAll("galleryImageIds"),
    galleryResult.files.length,
    existingPost.galleryImages.map((image) => image.id),
  );
  if ("error" in galleryImageIdsResult) {
    return {
      error: galleryImageIdsResult.error,
      fieldErrors: { galleryImages: galleryImageIdsResult.error },
    };
  }
  const publicGalleryImageIdsResult = returnToList
    ? { ids: new Set<string>() }
    : validateSubmittedPublicGalleryImageIds(
        updateFormData.getAll("publicGalleryImageIds"),
        [
          ...existingPost.galleryImages.map((image) => image.id),
          ...galleryImageIdsResult.ids,
        ],
      );
  if ("error" in publicGalleryImageIdsResult) {
    return {
      error: publicGalleryImageIdsResult.error,
      fieldErrors: { galleryImages: publicGalleryImageIdsResult.error },
    };
  }
  const removeCover = updateFormData.get("removeCover") === "1";
  const removedGalleryRows = selectExistingGalleryImagesToRemove(
    existingPost.galleryImages,
    updateFormData.getAll("removeGalleryIds"),
  );
  const coverBytes = getEffectiveMediaCoverBytes(
    {
      objectKey: existingPost.coverObjectKey,
      byteSize: existingPost.coverByteSize,
    },
    coverResult.file?.bytes.byteLength ?? null,
    removeCover,
  );
  if (coverBytes === null) {
    return {
      error:
        "Ukuran Cover Image tersimpan tidak tersedia. Ganti atau hapus cover untuk melanjutkan.",
      fieldErrors: {
        coverImage:
          "Ganti atau hapus cover agar ukuran total gambar dapat diverifikasi.",
      },
    };
  }
  const retainedGalleryBytes = existingPost.galleryImages
    .filter((image) => !removedGalleryRows.some((removed) => removed.id === image.id))
    .map((image) => image.byteSize);
  const uploadSizeError = validateMediaUploadTotalBytes(coverBytes, [
    ...retainedGalleryBytes,
    ...galleryResult.files.map((file) => file.bytes.byteLength),
  ]);
  if (uploadSizeError) {
    return { error: uploadSizeError };
  }

  const allowedGalleryIds = new Set([
    ...existingPost.galleryImages
      .filter((image) => !removedGalleryRows.some((removed) => removed.id === image.id))
      .map((image) => image.id),
    ...galleryImageIdsResult.ids,
  ]);
  const normalizedContent = normalizeSubmittedMediaContent(validation.data.content);
  if (
    !normalizedContent.success ||
    !mediaContentReferencesAllowed(normalizedContent.document, allowedGalleryIds)
  ) {
    return {
      error: "Artikel merujuk gambar galeri yang tidak tersedia.",
      fieldErrors: { content: "Pilih kembali gambar galeri yang digunakan di artikel." },
    };
  }

  const uploadOutcome = await uploadMediaAssets(
    mediaId,
    coverResult.file,
    galleryResult.files,
  );
  if ("error" in uploadOutcome) {
    return { error: uploadOutcome.error };
  }

  const maxSortOrder = existingPost.galleryImages.reduce(
    (max, item) => Math.max(max, item.sortOrder),
    -1,
  );

  const keysToCleanAfterSuccess: string[] = [];
  if (
    existingPost.coverObjectKey &&
    (coverResult.file !== null || removeCover)
  ) {
    keysToCleanAfterSuccess.push(existingPost.coverObjectKey);
  }
  for (const row of removedGalleryRows) {
    keysToCleanAfterSuccess.push(row.objectKey);
  }

  try {
    await prisma.$transaction(async (transaction) => {
      const coverUpdate = coverResult.file
        ? {
            coverObjectKey: uploadOutcome.coverKey,
            coverFilename: coverResult.file.originalFilename,
            coverContentType: coverResult.file.contentType,
            coverByteSize: BigInt(coverResult.file.bytes.byteLength),
          }
        : removeCover
          ? {
              coverObjectKey: null,
              coverFilename: null,
              coverContentType: null,
              coverByteSize: null,
            }
          : {};

      await transaction.mediaPost.update({
        where: { id: mediaId },
        data: {
          title: validation.data.title,
          slug: validation.data.slug,
          categoryId: validation.data.categoryId,
          excerpt: validation.data.excerpt,
          content: validation.data.content,
          status: validation.data.status,
          isFeatured: validation.data.isFeatured,
          publishedAt: validation.data.publishedAt,
          updatedByAdminUserId: session.id,
          ...coverUpdate,
        },
      });

      if (!returnToList) {
        const retainedGalleryIds = existingPost.galleryImages
          .filter(
            (image) =>
              !removedGalleryRows.some((removed) => removed.id === image.id),
          )
          .map((image) => image.id);
        if (retainedGalleryIds.length > 0) {
          const visibilityUpdates = splitGalleryVisibilityUpdates(
            retainedGalleryIds,
            publicGalleryImageIdsResult.ids,
          );
          if (visibilityUpdates.privateIds.length > 0) {
            await transaction.mediaGalleryImage.updateMany({
              where: {
                mediaPostId: mediaId,
                id: { in: visibilityUpdates.privateIds },
              },
              data: { showInPublicGallery: false },
            });
          }
          if (visibilityUpdates.publicIds.length > 0) {
            await transaction.mediaGalleryImage.updateMany({
              where: {
                mediaPostId: mediaId,
                id: { in: visibilityUpdates.publicIds },
              },
              data: { showInPublicGallery: true },
            });
          }
        }
      }

      if (removedGalleryRows.length > 0) {
        await transaction.mediaGalleryImage.deleteMany({
          where: {
            mediaPostId: mediaId,
            id: { in: removedGalleryRows.map((row) => row.id) },
          },
        });
      }

      if (galleryResult.files.length > 0) {
        await transaction.mediaGalleryImage.createMany({
          data: galleryResult.files.map((file, index) => ({
              id: galleryImageIdsResult.ids[index],
            mediaPostId: mediaId,
            objectKey: uploadOutcome.galleryKeys[index],
            originalFilename: file.originalFilename,
            contentType: file.contentType,
            byteSize: BigInt(file.bytes.byteLength),
            showInPublicGallery: publicGalleryImageIdsResult.ids.has(
              galleryImageIdsResult.ids[index],
            ),
            sortOrder: maxSortOrder + 1 + index,
            uploadedByAdminUserId: session.id,
          })),
        });
      }

      await transaction.auditLog.create({
        data: {
          actorAdminUserId: session.id,
          action: "media_post_updated",
          entityType: "media_post",
          entityId: mediaId,
          metadata: {
            slug: validation.data.slug,
            status: validation.data.status,
            isFeatured: validation.data.isFeatured,
            addedGalleryCount: galleryResult.files.length,
            removedGalleryCount: removedGalleryRows.length,
          },
        },
      });
    });
  } catch (error) {
    await cleanupUploadedKeys(uploadOutcome.uploadedKeys);
    if (isUniqueSlugConflict(error)) {
      return {
        error: "Slug media sudah digunakan. Gunakan slug yang berbeda.",
        fieldErrors: { slug: "Slug sudah digunakan oleh media lain." },
      };
    }
    console.error("Failed to update media post:", error);
    return { error: "Perubahan media belum berhasil disimpan." };
  }

  await cleanupUploadedKeys(keysToCleanAfterSuccess);
  revalidatePath("/admin/media");
  revalidatePath(`/admin/media/${mediaId}/edit`);
  if (
    existingPost.status === "published" ||
    validation.data.status === "published"
  ) {
    revalidatePath("/media/zamzameena-news");
    revalidatePath(`/media/zamzameena-news/${existingPost.slug}`);
    revalidatePath(`/media/zamzameena-news/${validation.data.slug}`);
  }
  if (
    (existingPost.status === "published" && existingPost.isFeatured) ||
    (validation.data.status === "published" && validation.data.isFeatured)
  ) {
    revalidatePath("/");
  }
  if (returnToList) {
    redirect("/admin/media?notice=published");
  }
  redirect(
    `/admin/media/${mediaId}/edit?notice=${submitIntent === "publish" ? "published" : "updated"}`,
  );
}

export async function archiveMediaPost(
  mediaId: string,
  _previousState: MediaArchiveActionState,
  _formData?: FormData,
): Promise<MediaArchiveActionState> {
  void _formData;
  if (!isMediaUuid(mediaId)) {
    return { error: "ID media tidak valid." };
  }
  const session = await assertMediaManagePermission("/admin/media");

  const updated = await prisma.$transaction(async (transaction) => {
    const result = await transaction.mediaPost.updateMany({
      ...buildMediaArchiveMutation(mediaId, session.id, new Date()),
    });
    if (result.count === 0) return false;

    await transaction.auditLog.create({
      data: {
        actorAdminUserId: session.id,
        action: "media_post_archived",
        entityType: "media_post",
        entityId: mediaId,
        metadata: {},
      },
    });
    return true;
  });

  if (!updated) {
    return { error: "Media tidak ditemukan atau sudah diarsipkan." };
  }

  revalidatePath("/admin/media");
  revalidatePath(`/admin/media/${mediaId}/edit`);
  return { message: "Media berhasil diarsipkan." };
}
