import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_MEDIA_UPLOAD_BYTES,
  validateMediaUploadSize,
  type ValidatedMediaImage,
} from "../lib/media/validation";

function imageWithBytes(size: number): ValidatedMediaImage {
  return {
    bytes: new Uint8Array(size),
    contentType: "image/webp",
    originalFilename: "image.webp",
  };
}

test("media upload accepts combined cover and gallery files at the aggregate limit", () => {
  const error = validateMediaUploadSize(
    imageWithBytes(MAX_MEDIA_UPLOAD_BYTES - 1),
    [imageWithBytes(1)],
  );

  assert.equal(error, null);
});

test("media upload rejects combined cover and gallery files above the aggregate limit", () => {
  const error = validateMediaUploadSize(
    imageWithBytes(MAX_MEDIA_UPLOAD_BYTES),
    [imageWithBytes(1)],
  );

  assert.equal(
    error,
    "Ukuran total Cover Image dan seluruh gambar galeri maksimal 8 MB.",
  );
});
