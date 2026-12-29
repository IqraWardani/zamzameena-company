import { buildPublishedMediaWhere } from "@/lib/media/policy";
import {
  isMediaImageReferencedInline,
  selectPublicMediaGalleryImages,
} from "@/lib/media/rich-content";
import { isMediaUuid, MEDIA_SLUG_PATTERN } from "@/lib/media/validation";

export type PublicMediaImageMeta = {
  objectKey: string;
  contentType: string;
  byteSize: bigint;
};

type PublishedMediaWhere = ReturnType<typeof buildPublishedMediaWhere>;
type PublishedMediaTargetWhere = Omit<PublishedMediaWhere, "slug"> & {
  slug: string;
};

type GalleryIndexImage = PublicMediaImageMeta & {
  id: string;
  showInPublicGallery: boolean;
};

type GalleryIdImage = GalleryIndexImage & {
  mediaPost: { content: string };
};

type PublishedArticleGalleryQuery = {
  where: PublishedMediaTargetWhere;
  select: {
    content: true;
    galleryImages: {
      where: { showInPublicGallery: true };
      select: {
        id: true;
        showInPublicGallery: true;
        objectKey: true;
        contentType: true;
        byteSize: true;
      };
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }];
    };
  };
};

type GalleryImageByIdQuery = {
  where: {
    id: string;
    mediaPost: PublishedMediaTargetWhere;
  };
  select: {
    id: true;
    showInPublicGallery: true;
    objectKey: true;
    contentType: true;
    byteSize: true;
    mediaPost: { select: { content: true } };
  };
};

type PublishedCoverQuery = {
  where: PublishedMediaTargetWhere;
  select: {
    coverObjectKey: true;
    coverContentType: true;
    coverByteSize: true;
  };
};

type PublicMediaImageQueryAdapter = {
  findArticleWithGallery(
    query: PublishedArticleGalleryQuery,
  ): Promise<{
    content: string;
    galleryImages: GalleryIndexImage[];
  } | null>;
  findGalleryImage(
    query: GalleryImageByIdQuery,
  ): Promise<GalleryIdImage | null>;
  findCover(
    query: PublishedCoverQuery,
  ): Promise<{
    coverObjectKey: string | null;
    coverContentType: string | null;
    coverByteSize: bigint | null;
  } | null>;
};

type PublicMediaImageRepository = {
  findGalleryImageAtIndex(input: {
    slug: string;
    index: number;
    publishedWhere: PublishedMediaWhere;
  }): Promise<GalleryIndexImage | null>;
  findGalleryImageById(input: {
    slug: string;
    id: string;
    publishedWhere: PublishedMediaWhere;
  }): Promise<GalleryIdImage | null>;
  findCoverBySlug(input: {
    slug: string;
    publishedWhere: PublishedMediaWhere;
  }): Promise<PublicMediaImageMeta | null>;
};

export function createPublicMediaImageRepository(
  adapter: PublicMediaImageQueryAdapter,
): PublicMediaImageRepository {
  return {
    async findGalleryImageAtIndex({ slug, index, publishedWhere }) {
      const article = await adapter.findArticleWithGallery({
        where: { ...publishedWhere, slug },
        select: {
          content: true,
          galleryImages: {
            where: { showInPublicGallery: true },
            select: {
              id: true,
              showInPublicGallery: true,
              objectKey: true,
              contentType: true,
              byteSize: true,
            },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          },
        },
      });
      if (!article) return null;
      const publicGallery = selectPublicMediaGalleryImages(
        article.content,
        article.galleryImages,
      );
      return publicGallery[index] ?? null;
    },
    findGalleryImageById({ slug, id, publishedWhere }) {
      return adapter.findGalleryImage({
        where: {
          id,
          mediaPost: { ...publishedWhere, slug },
        },
        select: {
          id: true,
          showInPublicGallery: true,
          objectKey: true,
          contentType: true,
          byteSize: true,
          mediaPost: { select: { content: true } },
        },
      });
    },
    async findCoverBySlug({ slug, publishedWhere }) {
      const post = await adapter.findCover({
        where: { ...publishedWhere, slug },
        select: {
          coverObjectKey: true,
          coverContentType: true,
          coverByteSize: true,
        },
      });
      if (
        !post?.coverObjectKey ||
        !post.coverContentType ||
        post.coverByteSize === null
      ) {
        return null;
      }
      return {
        objectKey: post.coverObjectKey,
        contentType: post.coverContentType,
        byteSize: post.coverByteSize,
      };
    },
  };
}

type PublicMediaImageResponseBuilder = (
  meta: PublicMediaImageMeta | null,
  cacheControl: string,
) => Promise<Response>;

const PUBLIC_IMAGE_CACHE_CONTROL =
  "public, max-age=300, stale-while-revalidate=600";
const PUBLIC_GALLERY_IMAGE_CACHE_CONTROL = "private, no-store";

export function createPublicMediaImageGetHandler(
  repository: PublicMediaImageRepository,
  buildImageResponse: PublicMediaImageResponseBuilder,
) {
  return async function GET(request: Request): Promise<Response> {
    const { searchParams } = new URL(request.url);
    const slug = searchParams.get("slug")?.trim() ?? "";
    const galleryId = searchParams.get("galleryId")?.trim() ?? "";
    const galleryIndexValue = searchParams.get("galleryIndex");
    const publishedWhere = buildPublishedMediaWhere(new Date());

    if (galleryIndexValue !== null) {
      const galleryIndex = /^\d+$/.test(galleryIndexValue)
        ? Number(galleryIndexValue)
        : Number.NaN;
      if (
        !slug ||
        slug.length > 180 ||
        !Number.isSafeInteger(galleryIndex) ||
        galleryIndex < 0 ||
        galleryIndex > 10_000 ||
        !MEDIA_SLUG_PATTERN.test(slug)
      ) {
        return new Response(null, {
          status: 400,
          headers: { "Cache-Control": "no-store" },
        });
      }

      const galleryItem = await repository.findGalleryImageAtIndex({
        slug,
        index: galleryIndex,
        publishedWhere,
      });
      return buildImageResponse(
        galleryItem?.showInPublicGallery ? galleryItem : null,
        PUBLIC_GALLERY_IMAGE_CACHE_CONTROL,
      );
    }

    if (galleryId) {
      if (
        !isMediaUuid(galleryId) ||
        !slug ||
        slug.length > 180 ||
        !MEDIA_SLUG_PATTERN.test(slug)
      ) {
        return new Response(null, {
          status: 400,
          headers: { "Cache-Control": "no-store" },
        });
      }

      const galleryItem = await repository.findGalleryImageById({
        slug,
        id: galleryId,
        publishedWhere,
      });
      const isVisible =
        galleryItem &&
        (galleryItem.showInPublicGallery ||
          isMediaImageReferencedInline(
            galleryItem.mediaPost.content,
            galleryItem.id,
          ));
      return buildImageResponse(
        isVisible ? galleryItem : null,
        PUBLIC_GALLERY_IMAGE_CACHE_CONTROL,
      );
    }

    if (slug && slug.length <= 180 && MEDIA_SLUG_PATTERN.test(slug)) {
      const cover = await repository.findCoverBySlug({
        slug,
        publishedWhere,
      });
      return buildImageResponse(cover, PUBLIC_IMAGE_CACHE_CONTROL);
    }

    return new Response(null, { status: 400, headers: { "Cache-Control": "no-store" } });
  };
}
