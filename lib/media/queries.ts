import "server-only";

import type { Prisma } from "@/generated/cms";
import { cmsPrisma as prisma } from "@/lib/db/cms";
import { buildPublishedMediaWhere } from "@/lib/media/policy";
import {
  MEDIA_PAGE_SIZE,
  MEDIA_SLUG_PATTERN,
  isMediaStatusFilter,
  isMediaUuid,
  normalizeMediaSort,
  type MediaSortOption,
  type MediaStatusValue,
} from "@/lib/media/validation";

export type MediaCategoryItem = {
  id: string;
  slug: string;
  name: string;
};

export type MediaSummaryMetrics = {
  total: number;
  published: number;
  draft: number;
  featured: number;
};

export type AdminMediaListItem = {
  id: string;
  title: string;
  slug: string;
  status: MediaStatusValue;
  isFeatured: boolean;
  publishedAt: Date | null;
  updatedAt: Date;
  hasCover: boolean;
  category: MediaCategoryItem;
};

export type AdminMediaDashboardResult = {
  categories: MediaCategoryItem[];
  summary: MediaSummaryMetrics;
  items: AdminMediaListItem[];
  totalFiltered: number;
  page: number;
  totalPages: number;
  filters: {
    q: string;
    categoryId: string;
    status: string;
    sort: MediaSortOption;
  };
};

export type AdminMediaEditPost = {
  id: string;
  title: string;
  slug: string;
  categoryId: string;
  excerpt: string | null;
  content: string;
  status: MediaStatusValue;
  isFeatured: boolean;
  publishedAt: Date | null;
  coverObjectKey: string | null;
  coverFilename: string | null;
  coverByteSize: bigint | null;
  galleryImages: {
    id: string;
    originalFilename: string;
    caption: string | null;
    sortOrder: number;
    byteSize: bigint;
    showInPublicGallery: boolean;
  }[];
};

export type PublicMediaListItem = {
  title: string;
  slug: string;
  excerpt: string | null;
  publishedAt: Date | null;
  coverObjectKey: string | null;
  isFeatured: boolean;
  category: { slug: string; name: string };
};

export type PublicMediaHeroItem = Omit<PublicMediaListItem, "isFeatured">;

function orderByForSort(
  sort: MediaSortOption,
): Prisma.MediaPostOrderByWithRelationInput[] {
  switch (sort) {
    case "oldest":
      return [{ createdAt: "asc" }, { id: "asc" }];
    case "published_desc":
      return [
        { publishedAt: { sort: "desc", nulls: "last" } },
        { createdAt: "desc" },
      ];
    case "title_asc":
      return [{ title: "asc" }, { createdAt: "desc" }];
    case "newest":
    default:
      return [{ createdAt: "desc" }, { id: "desc" }];
  }
}

export async function listActiveMediaCategories(): Promise<MediaCategoryItem[]> {
  return prisma.mediaCategory.findMany({
    where: { isActive: true },
    select: { id: true, slug: true, name: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function getAdminMediaDashboardData(input: {
  q?: string;
  categoryId?: string;
  status?: string;
  sort?: string;
  page?: number;
}): Promise<AdminMediaDashboardResult> {
  const q = (input.q ?? "").trim().slice(0, 120);
  const categoryId =
    input.categoryId && isMediaUuid(input.categoryId) ? input.categoryId : "";
  const statusFilter = isMediaStatusFilter(input.status) ? input.status : "all";
  const sort = normalizeMediaSort(input.sort);
  const requestedPage =
    Number.isInteger(input.page) && (input.page ?? 0) > 0 ? Number(input.page) : 1;

  const activeScopeWhere: Prisma.MediaPostWhereInput = {
    deletedAt: null,
    status: { not: "archived" },
  };

  const listWhere: Prisma.MediaPostWhereInput = {
    ...(statusFilter === "archived"
      ? { status: "archived" }
      : statusFilter === "all"
        ? activeScopeWhere
        : { deletedAt: null, status: statusFilter }),
    ...(categoryId ? { categoryId } : {}),
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" } },
            { slug: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [categories, summaryGroups, totalFiltered] = await Promise.all([
    listActiveMediaCategories(),
    prisma.mediaPost.groupBy({
      by: ["status", "isFeatured"],
      where: activeScopeWhere,
      _count: { _all: true },
    }),
    prisma.mediaPost.count({ where: listWhere }),
  ]);

  let totalCount = 0;
  let publishedCount = 0;
  let draftCount = 0;
  let featuredCount = 0;
  for (const group of summaryGroups) {
    const count = group._count._all;
    totalCount += count;
    if (group.status === "published") publishedCount += count;
    if (group.status === "draft") draftCount += count;
    if (group.isFeatured) featuredCount += count;
  }

  const totalPages = Math.max(1, Math.ceil(totalFiltered / MEDIA_PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);

  const rows = await prisma.mediaPost.findMany({
    where: listWhere,
    select: {
      id: true,
      title: true,
      slug: true,
      status: true,
      isFeatured: true,
      publishedAt: true,
      updatedAt: true,
      coverObjectKey: true,
      category: {
        select: { id: true, slug: true, name: true },
      },
    },
    orderBy: orderByForSort(sort),
    take: MEDIA_PAGE_SIZE,
    skip: (page - 1) * MEDIA_PAGE_SIZE,
  });

  return {
    categories,
    summary: {
      total: totalCount,
      published: publishedCount,
      draft: draftCount,
      featured: featuredCount,
    },
    items: rows.map((row) => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      status: row.status,
      isFeatured: row.isFeatured,
      publishedAt: row.publishedAt,
      updatedAt: row.updatedAt,
      hasCover: Boolean(row.coverObjectKey),
      category: row.category,
    })),
    totalFiltered,
    page,
    totalPages,
    filters: {
      q,
      categoryId,
      status: statusFilter,
      sort,
    },
  };
}

export async function getAdminMediaPostForEdit(
  mediaId: string,
): Promise<AdminMediaEditPost | null> {
  if (!isMediaUuid(mediaId)) return null;

  return prisma.mediaPost.findFirst({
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
      coverFilename: true,
      coverByteSize: true,
      galleryImages: {
        select: {
          id: true,
          originalFilename: true,
          caption: true,
          sortOrder: true,
          byteSize: true,
          showInPublicGallery: true,
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      },
    },
  });
}

export async function listPublishedMedia(input: {
  categorySlug?: string;
  excludeSlug?: string;
  page?: number;
  limit?: number;
  now?: Date;
}): Promise<PublicMediaListItem[]> {
  const limit = Math.min(Math.max(input.limit ?? MEDIA_PAGE_SIZE, 1), 24);
  const page = Math.max(input.page ?? 1, 1);
  const now = input.now ?? new Date();

  return prisma.mediaPost.findMany({
    where: buildPublishedMediaWhere(now, {
      categorySlug: input.categorySlug,
      excludeSlug: input.excludeSlug,
    }),
    select: {
      id: true,
      title: true,
      slug: true,
      excerpt: true,
      publishedAt: true,
      coverObjectKey: true,
      isFeatured: true,
      category: { select: { slug: true, name: true } },
    },
    orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: limit,
    skip: (page - 1) * limit,
  });
}

export async function countPublishedMedia(input: {
  categorySlug?: string;
  excludeSlug?: string;
  now?: Date;
}) {
  return prisma.mediaPost.count({
    where: buildPublishedMediaWhere(input.now ?? new Date(), input),
  });
}

export async function listLatestPublishedMedia(input: {
  categorySlug?: string;
  limit?: number | null;
  now?: Date;
} = {}): Promise<PublicMediaHeroItem[]> {
  const now = input.now ?? new Date();
  return prisma.mediaPost.findMany({
    where: buildPublishedMediaWhere(now, {
      categorySlug: input.categorySlug,
    }),
    select: {
      title: true,
      slug: true,
      excerpt: true,
      publishedAt: true,
      coverObjectKey: true,
      category: { select: { slug: true, name: true } },
    },
    orderBy: [
      { publishedAt: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
      { id: "desc" },
    ],
    ...(input.limit === null ? {} : { take: input.limit ?? 5 }),
  });
}

export type PublicMediaArticle = Omit<PublicMediaListItem, "isFeatured"> & {
  content: string;
  galleryImages: {
    id: string;
    caption: string | null;
    originalFilename: string;
    sortOrder: number;
    showInPublicGallery: boolean;
  }[];
};

export async function getPublishedMediaBySlug(slug: string) {
  if (!slug || slug.length > 180 || !MEDIA_SLUG_PATTERN.test(slug)) {
    return null;
  }

  return prisma.mediaPost.findFirst({
    where: { slug, ...buildPublishedMediaWhere(new Date()) },
    select: {
      title: true,
      slug: true,
      excerpt: true,
      content: true,
      publishedAt: true,
      coverObjectKey: true,
      coverContentType: true,
      coverByteSize: true,
      category: { select: { slug: true, name: true } },
      galleryImages: {
        select: {
          id: true,
          caption: true,
          originalFilename: true,
          sortOrder: true,
          showInPublicGallery: true,
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      },
    },
  });
}

export async function listFeaturedPublishedMedia(
  limit = 4,
  options: { categorySlug?: string; now?: Date } = {},
) {
  const cappedLimit = Math.min(Math.max(limit, 1), 12);
  const now = options.now ?? new Date();
  return prisma.mediaPost.findMany({
    where: buildPublishedMediaWhere(now, {
      categorySlug: options.categorySlug,
      featured: true,
    }),
    select: {
      id: true,
      title: true,
      slug: true,
      excerpt: true,
      publishedAt: true,
      coverObjectKey: true,
      category: { select: { slug: true, name: true } },
    },
    orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: cappedLimit,
  });
}
