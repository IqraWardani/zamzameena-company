import { prisma } from "@/lib/db";
import { buildMediaImageHttpResponse } from "@/lib/media/image-response";
import { isMediaUuid, MEDIA_SLUG_PATTERN } from "@/lib/media/validation";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const slug = searchParams.get("slug")?.trim() ?? "";
  const galleryId = searchParams.get("galleryId")?.trim() ?? "";

  if (galleryId && isMediaUuid(galleryId)) {
    const galleryItem = await prisma.mediaGalleryImage.findFirst({
      where: {
        id: galleryId,
        mediaPost: { status: "published", deletedAt: null },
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
      where: { slug, status: "published", deletedAt: null },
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
