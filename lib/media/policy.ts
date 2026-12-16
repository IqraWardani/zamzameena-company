export function buildPublishedMediaWhere(
  now: Date,
  options: {
    categorySlug?: string;
    excludeSlug?: string;
    featured?: boolean;
  } = {},
) {
  return {
    status: "published" as const,
    deletedAt: null,
    publishedAt: { lte: now },
    ...(options.excludeSlug ? { slug: { not: options.excludeSlug } } : {}),
    ...(options.categorySlug
      ? { category: { slug: options.categorySlug, isActive: true } }
      : {}),
    ...(options.featured ? { isFeatured: true } : {}),
  };
}

export function isSelectableMediaCategory(
  category: { isActive: boolean } | null,
): boolean {
  return category?.isActive === true;
}

export function applyMediaSubmissionIntent(
  formData: FormData,
): "save" | "publish" | null {
  const intent = formData.get("submitIntent");
  if (intent === null || intent === "save") return "save";
  if (intent !== "publish") return null;

  formData.set("status", "published");
  return "publish";
}

export function buildMediaPublishFormData(input: {
  title: string;
  slug: string;
  categoryId: string;
  excerpt: string | null;
  content: string;
  isFeatured: boolean;
  publishedAtInput: string;
}): FormData {
  const formData = new FormData();
  formData.set("title", input.title);
  formData.set("slug", input.slug);
  formData.set("categoryId", input.categoryId);
  formData.set("excerpt", input.excerpt ?? "");
  formData.set("content", input.content);
  formData.set("status", "draft");
  formData.set("isFeatured", input.isFeatured ? "yes" : "no");
  formData.set("publishedAt", input.publishedAtInput);
  formData.set("submitIntent", "publish");
  return formData;
}

export function buildMediaArchiveMutation(
  mediaId: string,
  adminUserId: string,
  archivedAt: Date,
) {
  return {
    where: {
      id: mediaId,
      deletedAt: null,
      status: { not: "archived" as const },
    },
    data: {
      status: "archived" as const,
      deletedAt: archivedAt,
      isFeatured: false,
      updatedByAdminUserId: adminUserId,
    },
  };
}
