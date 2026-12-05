import "server-only";

import { NextResponse } from "next/server";
import { readMediaImageObject } from "@/lib/media/storage";
import { MAX_MEDIA_IMAGE_BYTES } from "@/lib/media/validation";

const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export type StoredMediaImageMeta = {
  objectKey: string;
  contentType: string;
  byteSize: bigint;
};

export async function buildMediaImageHttpResponse(
  meta: StoredMediaImageMeta | null,
  cacheControl: string,
): Promise<Response> {
  if (!meta || !ALLOWED_IMAGE_TYPES.has(meta.contentType)) {
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const bytes = await readMediaImageObject(meta.objectKey, MAX_MEDIA_IMAGE_BYTES);
    if (
      bytes.byteLength !== Number(meta.byteSize) ||
      bytes.byteLength > MAX_MEDIA_IMAGE_BYTES
    ) {
      console.error("Stored media image size does not match metadata.");
      return new Response(null, {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const body = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(body).set(bytes);

    return new NextResponse(body, {
      headers: {
        "Content-Type": meta.contentType,
        "Content-Disposition": "inline",
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch {
    console.error("Media image object could not be read from storage.");
    return new Response(null, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
