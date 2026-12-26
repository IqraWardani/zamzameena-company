import "server-only";

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { assertCmsTestEnvironment } from "@/lib/config/cms-test-environment";
import { getCmsMediaStorageEnvironment } from "@/lib/config/storage-environment";
import type { KeyVisualContentType } from "@/lib/key-visual/validation";

const MEDIA_OBJECT_PREFIX = "supabase/media/";

type SupabaseMediaStorageConfig = {
  bucket: string;
  client: SupabaseClient;
};

let cachedStorageConfig: SupabaseMediaStorageConfig | undefined;

function getMediaStorageConfig(): SupabaseMediaStorageConfig {
  if (process.env.CMS_TEST_MODE !== undefined) {
    assertCmsTestEnvironment(process.env);
  }
  if (cachedStorageConfig) return cachedStorageConfig;

  const storageEnvironment = getCmsMediaStorageEnvironment(process.env);
  const { url, secretKey, bucket } = storageEnvironment;
  if (!url || !secretKey || !bucket) {
    const missing = [
      !url && `${storageEnvironment.variablePrefix}_URL`,
      !secretKey && `${storageEnvironment.variablePrefix}_SECRET_KEY`,
      !bucket && `${storageEnvironment.variablePrefix}_STORAGE_BUCKET`,
    ].filter(Boolean);
    throw new Error(
      `Supabase Media storage is not fully configured: ${missing.join(", ")}.`,
    );
  }

  cachedStorageConfig = {
    bucket,
    client: createClient(url, secretKey, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
      },
    }),
  };
  return cachedStorageConfig;
}

function extensionForContentType(contentType: KeyVisualContentType): string {
  switch (contentType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
  }
}

function toBucketRelativePath(objectKey: string): string {
  if (!objectKey.startsWith(MEDIA_OBJECT_PREFIX)) {
    throw new Error("Invalid media storage object key.");
  }
  return objectKey.slice("supabase/".length);
}

export function createMediaCoverObjectKey(
  mediaPostId: string,
  contentType: KeyVisualContentType,
): string {
  return `${MEDIA_OBJECT_PREFIX}${mediaPostId}/cover-${randomUUID()}.${extensionForContentType(contentType)}`;
}

export function createMediaGalleryObjectKey(
  mediaPostId: string,
  contentType: KeyVisualContentType,
): string {
  return `${MEDIA_OBJECT_PREFIX}${mediaPostId}/gallery-${randomUUID()}.${extensionForContentType(contentType)}`;
}

export async function uploadMediaImageObject(input: {
  key: string;
  bytes: Uint8Array;
  contentType: KeyVisualContentType;
}): Promise<void> {
  const config = getMediaStorageConfig();
  const { error } = await config.client.storage
    .from(config.bucket)
    .upload(toBucketRelativePath(input.key), input.bytes, {
      cacheControl: "300",
      contentType: input.contentType,
      upsert: false,
    });
  if (error) throw error;
}

export async function readMediaImageObject(
  objectKey: string,
  maximumBytes: number,
): Promise<Uint8Array> {
  const config = getMediaStorageConfig();
  const { data, error } = await config.client.storage
    .from(config.bucket)
    .download(toBucketRelativePath(objectKey));
  if (error) throw error;
  if (data.size > maximumBytes) {
    throw new Error("Stored media image exceeds the maximum permitted size.");
  }
  return new Uint8Array(await data.arrayBuffer());
}

export async function deleteMediaImageObject(objectKey: string): Promise<void> {
  const config = getMediaStorageConfig();
  const { error } = await config.client.storage
    .from(config.bucket)
    .remove([toBucketRelativePath(objectKey)]);
  if (error) throw error;
}
