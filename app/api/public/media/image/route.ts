import { cmsPrisma as prisma } from "@/lib/db/cms";
import { buildMediaImageHttpResponse } from "@/lib/media/image-response";
import { buildPublishedMediaWhere } from "@/lib/media/policy";
import { isMediaUuid, MEDIA_SLUG_PATTERN } from "@/lib/media/validation";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const slug = searchParams.get("slug")?.trim() ?? "";
  const galleryId = searchParams.get("galleryId")?.trim() ?? "";
  const galleryIndexValue = searchParams.get("galleryIndex");
  const publishedMediaWhere = buildPublishedMediaWhere(new Date());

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

    const [galleryItem] = await prisma.mediaGalleryImage.findMany({
      where: { mediaPost: { slug, ...publishedMediaWhere } },
      select: {
        objectKey: true,
        contentType: true,
        byteSize: true,
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      skip: galleryIndex,
      take: 1,
    });
    return buildMediaImageHttpResponse(
      galleryItem ?? null,
      "public, max-age=300, stale-while-revalidate=600",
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

    const galleryItem = await prisma.mediaGalleryImage.findFirst({
      where: {
        id: galleryId,
        mediaPost: { slug, ...publishedMediaWhere },
      },
      select: {
        objectKey: true,
        contentType: true,
        byteSize: true,
      },
    });
    return buildMediaImageHttpResponse(
      galleryItem,
      "public, max-age=300, stale-while-revalidate=600",
    );
  }

  if (slug && slug.length <= 180 && MEDIA_SLUG_PATTERN.test(slug)) {
    const post = await prisma.mediaPost.findFirst({
      where: { slug, ...publishedMediaWhere },
      select: {
        coverObjectKey: true,
        coverContentType: true,
        coverByteSize: true,
      },
    });
    const meta =
      post?.coverObjectKey && post.coverContentType && post.coverByteSize
        ? {
            objectKey: post.coverObjectKey,
            contentType: post.coverContentType,
            byteSize: post.coverByteSize,
          }
        : null;
    return buildMediaImageHttpResponse(
      meta,
      "public, max-age=300, stale-while-revalidate=600",
    );
  }

  return new Response(null, { status: 400, headers: { "Cache-Control": "no-store" } });
}
