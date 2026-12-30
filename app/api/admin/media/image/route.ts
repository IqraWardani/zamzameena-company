import { cmsPrisma as prisma } from "@/lib/db/cms";
import { requireAdminPermission } from "@/lib/admin/authorization";
import { buildMediaImageHttpResponse } from "@/lib/media/image-response";
import { isMediaUuid, MEDIA_PERMISSIONS } from "@/lib/media/validation";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const postId = searchParams.get("postId")?.trim() ?? "";
  const galleryId = searchParams.get("galleryId")?.trim() ?? "";

  const { session, decision } = await requireAdminPermission(
    MEDIA_PERMISSIONS.read,
    "/api/admin/media/image",
  );
  if (!session) {
    return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  if (!decision.allowed) {
    return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  if (galleryId && isMediaUuid(galleryId)) {
    const galleryItem = await prisma.mediaGalleryImage.findFirst({
      where: {
        id: galleryId,
        mediaPost: { deletedAt: null },
      },
      select: {
        objectKey: true,
        contentType: true,
        byteSize: true,
      },
    });
    return buildMediaImageHttpResponse(galleryItem, "private, max-age=120");
  }

  if (postId && isMediaUuid(postId)) {
    const post = await prisma.mediaPost.findFirst({
      where: { id: postId, deletedAt: null },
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
    return buildMediaImageHttpResponse(meta, "private, max-age=120");
  }

  return new Response(null, { status: 400, headers: { "Cache-Control": "no-store" } });
}
