import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_MEDIA_UPLOAD_BYTES,
  MAX_MEDIA_GALLERY_FILES,
  getEffectiveMediaCoverBytes,
  omitUnselectedEditCover,
  selectExistingGalleryImagesToRemove,
  validateGalleryImageEntries,
  validateMediaCoverEntry,
  validateSingleMediaImageEntry,
  validateMediaUploadTotalBytes,
  validateMediaUploadSize,
  type ValidatedMediaImage,
} from "../lib/media/validation";
import {
  galleryFileListsMatch,
  replaceGalleryFormDataFiles,
  revokeAllGalleryPreviewUrls,
  revokeRemovedGalleryPreviewUrls,
  validateGalleryFileSelection,
  validateGalleryFormSubmission,
} from "../lib/media/gallery-selection";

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

test("media upload total includes retained cover and gallery image sizes", () => {
  const coverBytes = BigInt(MAX_MEDIA_UPLOAD_BYTES / 2);
  const retainedGalleryBytes = BigInt(MAX_MEDIA_UPLOAD_BYTES / 2 - 1);
  assert.equal(
    validateMediaUploadTotalBytes(coverBytes, [retainedGalleryBytes, 1]),
    null,
  );
  assert.equal(
    validateMediaUploadTotalBytes(coverBytes, [retainedGalleryBytes, 2]),
    "Ukuran total Cover Image dan seluruh gambar galeri maksimal 8 MB.",
  );
  assert.equal(
    validateMediaUploadTotalBytes(BigInt(0), [MAX_MEDIA_UPLOAD_BYTES]),
    null,
  );
});

test("effective cover bytes account for keeping, replacing, or removing the existing cover", () => {
  const existingCover = {
    objectKey: "supabase/media/post/cover.png",
    byteSize: BigInt(321),
  };

  assert.equal(
    getEffectiveMediaCoverBytes(existingCover, null, false),
    BigInt(321),
  );
  assert.equal(
    getEffectiveMediaCoverBytes(existingCover, 123, false),
    BigInt(123),
  );
  assert.equal(
    getEffectiveMediaCoverBytes(existingCover, null, true),
    BigInt(0),
  );
  assert.equal(
    getEffectiveMediaCoverBytes(
      { objectKey: null, byteSize: null },
      null,
      false,
    ),
    BigInt(0),
  );
  assert.equal(
    getEffectiveMediaCoverBytes(
      { objectKey: existingCover.objectKey, byteSize: null },
      null,
      false,
    ),
    null,
  );
});

test("edit FormData omits an unselected cover but preserves a named empty replacement", async () => {
  const noReplacement = new FormData();
  noReplacement.append(
    "coverImage",
    new File([], "empty-browser-placeholder.png", { type: "image/png" }),
  );
  omitUnselectedEditCover(noReplacement, "edit", false);
  assert.equal(noReplacement.get("coverImage"), null);

  const selectedZeroByte = new FormData();
  selectedZeroByte.append(
    "coverImage",
    new File([], "empty-cover.png", { type: "image/png" }),
  );
  omitUnselectedEditCover(selectedZeroByte, "edit", true);
  const coverEntry = selectedZeroByte.get("coverImage");
  assert.ok(coverEntry instanceof File);
  if (coverEntry instanceof File) {
    assert.deepEqual(await validateMediaCoverEntry(coverEntry, "edit"), {
      error: "File Cover Image tidak boleh kosong.",
    });
  }

  const createFormData = new FormData();
  createFormData.append(
    "coverImage",
    new File([], "empty-browser-placeholder.png", { type: "image/png" }),
  );
  omitUnselectedEditCover(createFormData, "create", false);
  assert.notEqual(createFormData.get("coverImage"), null);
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

test("create requires a cover while edit accepts no replacement and rejects zero-byte files", async () => {
  const emptySentinel = new File([], "", { type: "application/octet-stream" });
  assert.deepEqual(await validateMediaCoverEntry(null, "edit"), { file: null });
  assert.deepEqual(
    await validateMediaCoverEntry(emptySentinel, "edit"),
    { file: null },
  );
  assert.deepEqual(await validateMediaCoverEntry(null, "create"), {
    error: "Cover Image wajib diunggah.",
  });
  assert.deepEqual(await validateMediaCoverEntry(emptySentinel, "create"), {
    error: "Cover Image wajib diunggah.",
  });

  const emptyNamedFile = new File([], "cover.png", { type: "image/png" });
  assert.deepEqual(await validateMediaCoverEntry(emptyNamedFile, "edit"), {
    error: "File Cover Image tidak boleh kosong.",
  });

  const replacement = new File([validPngBytes()], "replacement.png", {
    type: "image/png",
  });
  const editReplacement = await validateMediaCoverEntry(replacement, "edit");
  assert.ok("file" in editReplacement);
  if ("file" in editReplacement) {
    assert.equal(editReplacement.file?.originalFilename, "replacement.png");
  }
  const createReplacement = await validateMediaCoverEntry(replacement, "create");
  assert.ok("file" in createReplacement);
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

test("media gallery allows an empty selection and ignores the native empty input sentinel", async () => {
  const noFiles = await validateGalleryImageEntries([]);
  assert.deepEqual(noFiles, { files: [] });

  const emptySentinel = new File([], "", { type: "application/octet-stream" });
  const sentinelOnly = await validateGalleryImageEntries([emptySentinel]);
  assert.deepEqual(sentinelOnly, { files: [] });

  const clientSelection = validateGalleryFileSelection([], [], 0);
  assert.deepEqual(clientSelection, { ok: true, files: [], totalBytes: 0 });
  assert.equal(validateGalleryFormSubmission([], [], 0, ""), null);
});

test("valid gallery files in FormData remain matched to the input preview", async () => {
  const formData = new FormData();
  formData.append(
    "galleryImages",
    new File([validPngBytes()], "gallery.png", { type: "image/png" }),
  );
  const submittedFile = formData.get("galleryImages");
  assert.ok(submittedFile instanceof File);
  if (!(submittedFile instanceof File)) return;

  const clientSelection = validateGalleryFileSelection([], [submittedFile], 0);
  assert.ok(clientSelection.ok);
  if (!clientSelection.ok) return;
  assert.equal(clientSelection.files.length, 1);
  assert.equal(
    galleryFileListsMatch(clientSelection.files, [
      { file: clientSelection.files[0] },
    ]),
    true,
  );
  assert.equal(
    validateGalleryFormSubmission(
      clientSelection.files,
      [{ file: clientSelection.files[0] }],
      0,
      "",
    ),
    null,
  );

  const serverValidation = await validateGalleryImageEntries([submittedFile]);
  assert.ok("files" in serverValidation);
  if ("files" in serverValidation) assert.equal(serverValidation.files.length, 1);
});

test("gallery FormData uses the selected four files in their selected order", async () => {
  const files = Array.from({ length: 4 }, (_, index) =>
    new File(
      [validPngBytes()],
      `gallery-${index + 1}.png`,
      { type: "image/png", lastModified: 1_700_000_000_000 + index },
    ),
  );
  const selected = validateGalleryFileSelection([], files, 0);
  assert.ok(selected.ok);
  if (!selected.ok) return;

  const formData = new FormData();
  formData.append("galleryImages", new File([], "stale.png", { type: "image/png" }));
  replaceGalleryFormDataFiles(formData, selected.files);

  const submitted = formData.getAll("galleryImages");
  assert.equal(submitted.length, 4);
  assert.deepEqual(
    submitted.map((entry) => entry instanceof File ? entry.name : ""),
    files.map((file) => file.name),
  );
  assert.ok(submitted.every((entry) => entry instanceof File && entry.size > 0));
  const validation = await validateGalleryImageEntries(submitted);
  assert.ok("files" in validation);
  if ("files" in validation) assert.equal(validation.files.length, 4);
  for (const [index, entry] of submitted.entries()) {
    assert.ok(entry instanceof File);
    if (entry instanceof File) {
      assert.deepEqual(
        new Uint8Array(await entry.arrayBuffer()),
        new Uint8Array(await files[index].arrayBuffer()),
      );
    }
  }
});

test("gallery FormData retains incremental selections, removal, and reordered files", async () => {
  const incoming = Array.from({ length: 4 }, (_, index) =>
    new File(
      [validPngBytes()],
      `gallery-${index + 1}.png`,
      { type: "image/png", lastModified: 1_700_000_000_000 + index },
    ),
  );
  let selectedFiles: File[] = [];
  for (const file of incoming) {
    const selection = validateGalleryFileSelection(selectedFiles, [file], 0);
    assert.ok(selection.ok);
    if (!selection.ok) return;
    selectedFiles = selection.files;
  }

  const formData = new FormData();
  replaceGalleryFormDataFiles(formData, selectedFiles);
  assert.deepEqual(
    formData.getAll("galleryImages").map((entry) =>
      entry instanceof File ? entry.name : "",
    ),
    incoming.map((file) => file.name),
  );
  const validation = await validateGalleryImageEntries(
    formData.getAll("galleryImages"),
  );
  assert.ok("files" in validation);
  if ("files" in validation) assert.equal(validation.files.length, 4);

  const afterRemovingFirst = selectedFiles.slice(1);
  replaceGalleryFormDataFiles(formData, afterRemovingFirst);
  assert.deepEqual(
    formData.getAll("galleryImages").map((entry) =>
      entry instanceof File ? entry.name : "",
    ),
    incoming.slice(1).map((file) => file.name),
  );

  const reordered = [selectedFiles[3], selectedFiles[1], selectedFiles[2]];
  replaceGalleryFormDataFiles(formData, reordered);
  assert.deepEqual(
    formData.getAll("galleryImages").map((entry) =>
      entry instanceof File ? entry.name : "",
    ),
    reordered.map((file) => file.name),
  );
});

test("gallery FormData omits only the unnamed empty input sentinel", async () => {
  const validFile = new File([validPngBytes()], "gallery.png", {
    type: "image/png",
  });
  const emptySentinel = new File([], "", { type: "application/octet-stream" });
  const formData = new FormData();
  replaceGalleryFormDataFiles(formData, [emptySentinel, validFile]);
  assert.deepEqual(formData.getAll("galleryImages"), [validFile]);

  const namedEmptyFile = new File([], "empty.png", { type: "image/png" });
  replaceGalleryFormDataFiles(formData, [namedEmptyFile]);
  const submitted = formData.getAll("galleryImages");
  assert.equal(submitted.length, 1);
  assert.ok(submitted[0] instanceof File);
  if (!(submitted[0] instanceof File)) return;
  assert.equal(submitted[0].size, 0);
  assert.deepEqual(await validateGalleryImageEntries(submitted), {
    error: "File gambar galeri #1 tidak boleh kosong.",
  });
});

test("gallery client validation keeps the combined 8 MiB limit", () => {
  const oneByteFile = new File([new Uint8Array([1])], "gallery.png", {
    type: "image/png",
  });
  const atLimit = validateGalleryFileSelection(
    [],
    [oneByteFile],
    MAX_MEDIA_UPLOAD_BYTES - 1,
  );
  assert.ok(atLimit.ok);

  const aboveLimit = validateGalleryFileSelection(
    [],
    [oneByteFile],
    MAX_MEDIA_UPLOAD_BYTES,
  );
  assert.ok(!aboveLimit.ok);
  if (!aboveLimit.ok) {
    assert.equal(
      aboveLimit.error,
      "Ukuran total Cover Image dan seluruh gambar galeri maksimal 8 MB.",
    );
  }
});

test("gallery rejects named zero-byte files and blocks form submission", async () => {
  const emptyFile = new File([], "empty.png", { type: "image/png" });
  const clientSelection = validateGalleryFileSelection([], [emptyFile], 0);
  assert.ok(!clientSelection.ok);
  if (!clientSelection.ok) {
    assert.match(clientSelection.error, /harus berukuran 1 byte hingga 8 MB/);
  }

  const serverValidation = await validateGalleryImageEntries([emptyFile]);
  assert.deepEqual(serverValidation, {
    error: "File gambar galeri #1 tidak boleh kosong.",
  });
  assert.match(
    validateGalleryFormSubmission([emptyFile], [{ file: emptyFile }], 0, "") ?? "",
    /harus berukuran 1 byte hingga 8 MB/,
  );
});

test("a rejected gallery selection preserves previously valid files", () => {
  const previousFile = new File([validPngBytes()], "kept.png", {
    type: "image/png",
  });
  const rejectedFile = new File([], "empty.png", { type: "image/png" });
  const selection = validateGalleryFileSelection(
    [previousFile],
    [rejectedFile],
    0,
  );

  assert.ok(!selection.ok);
  assert.deepEqual(selection.files, [previousFile]);
  assert.equal(selection.files[0], previousFile);
});

test("gallery preview URLs are revoked only after removal or unmount", () => {
  const activeUrls = new Set(["blob:kept", "blob:removed"]);
  const revoked: string[] = [];

  revokeRemovedGalleryPreviewUrls(
    activeUrls,
    new Set(["blob:kept"]),
    (url) => revoked.push(url),
  );
  assert.deepEqual(revoked, ["blob:removed"]);
  assert.deepEqual([...activeUrls], ["blob:kept"]);

  revokeAllGalleryPreviewUrls(activeUrls, (url) => revoked.push(url));
  assert.deepEqual(revoked, ["blob:removed", "blob:kept"]);
  assert.equal(activeUrls.size, 0);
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
