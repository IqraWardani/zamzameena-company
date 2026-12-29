import { cmsPrisma as prisma } from "@/lib/db/cms";
import { buildMediaImageHttpResponse } from "@/lib/media/image-response";
import {
  createPublicMediaImageGetHandler,
  createPublicMediaImageRepository,
} from "@/lib/media/public-image-route";

export const runtime = "nodejs";

export const GET = createPublicMediaImageGetHandler(
  createPublicMediaImageRepository({
    findArticleWithGallery(query) {
      return prisma.mediaPost.findFirst(query);
    },
    findGalleryImage(query) {
      return prisma.mediaGalleryImage.findFirst(query);
    },
    findCover(query) {
      return prisma.mediaPost.findFirst(query);
    },
  }),
  buildMediaImageHttpResponse,
);
