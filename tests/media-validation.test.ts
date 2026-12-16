import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_MEDIA_UPLOAD_BYTES,
  MAX_MEDIA_GALLERY_FILES,
  selectExistingGalleryImagesToRemove,
  validateGalleryImageEntries,
  validateSingleMediaImageEntry,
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

function validPngBytes() {
  const bytes = new Uint8Array(45);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  new DataView(bytes.buffer).setUint32(8, 13, false);
  bytes.set(new TextEncoder().encode("IHDR"), 12);
  new DataView(bytes.buffer).setUint32(16, 1, false);
  new DataView(bytes.buffer).setUint32(20, 1, false);
  bytes.set(new TextEncoder().encode("IEND"), 37);
  return bytes;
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

test("media upload accepts supported image bytes and rejects spoofed image metadata", async () => {
  const validFile = new File([validPngBytes()], "cover.png", { type: "image/png" });
  const valid = await validateSingleMediaImageEntry(validFile, "Cover Image");
  assert.ok("file" in valid);
  if ("file" in valid) {
    assert.equal(valid.file?.contentType, "image/png");
    assert.equal(valid.file?.originalFilename, "cover.png");
  }

  const spoofedFile = new File(["not an image"], "cover.png", { type: "image/png" });
  const spoofed = await validateSingleMediaImageEntry(spoofedFile, "Cover Image");
  assert.ok("error" in spoofed);
});

test("media gallery validates supported files and enforces the file-count limit", async () => {
  const validFile = new File([validPngBytes()], "gallery.png", { type: "image/png" });
  const additionalFiles = [
    new File([validPngBytes()], "gallery-2.png", { type: "image/png" }),
    new File([validPngBytes()], "gallery-3.png", { type: "image/png" }),
  ];
  const valid = await validateGalleryImageEntries([validFile, ...additionalFiles]);
  assert.ok("files" in valid);
  if ("files" in valid) assert.equal(valid.files.length, 3);

  const tooManyFiles = Array.from(
    { length: MAX_MEDIA_GALLERY_FILES + 1 },
    (_, index) => new File([], `gallery-${index}.png`, { type: "image/png" }),
  );
  const tooMany = await validateGalleryImageEntries(tooManyFiles);
  assert.ok("error" in tooMany);
});

test("gallery deletion only selects existing rows with valid submitted IDs", () => {
  const firstId = "2fc2f31a-e878-4e31-b0df-f8f16e958f34";
  const secondId = "7ef7a30c-13de-428c-9192-b4719b2307a2";
  const unownedId = "1bcb847d-1185-49e5-b4f3-0e16328e6f56";
  const selected = selectExistingGalleryImagesToRemove(
    [{ id: firstId }, { id: secondId }],
    [firstId, "not-a-uuid", unownedId, new File([], "ignored")],
  );

  assert.deepEqual(selected, [{ id: firstId }]);
});
