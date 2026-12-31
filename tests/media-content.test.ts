import assert from "node:assert/strict";
import test from "node:test";
import {
  getMediaImageRenderProps,
  getMediaImagePresentation,
  getMediaDocumentImageIds,
  getMediaDocumentText,
  isMediaImageReferencedInline,
  MEDIA_IMAGE_PRESET_WIDTHS,
  normalizeSubmittedMediaContent,
  parseMediaVideoUrl,
  sanitizeMediaDocument,
  selectPublicMediaGalleryImages,
  serializeMediaDocument,
} from "../lib/media/rich-content";
import {
  mediaContentReferencesAllowed,
  selectExistingGalleryImagesToRemove,
  splitGalleryVisibilityUpdates,
  validateMediaPostFormData,
  validateSubmittedPublicGalleryImageIds,
  validateSubmittedGalleryImageIds,
} from "../lib/media/validation";

const GALLERY_ID = "2fc2f31a-e878-4e31-b0df-f8f16e958f34";
const OTHER_GALLERY_ID = "7ef7a30c-13de-428c-9192-b4719b2307a2";
const THIRD_GALLERY_ID = "1bcb847d-1185-49e5-b4f3-0e16328e6f56";
const FOURTH_GALLERY_ID = "c1853400-9c70-4e6d-85d8-6f9c30d9db3b";

function documentEnvelope(document: unknown, version = 1): string {
  return JSON.stringify({
    type: "zamzameena-block-content",
    version,
    document,
  });
}

test("legacy article content stays readable as text and retains line breaks", () => {
  const normalized = normalizeSubmittedMediaContent("First line\nsecond line\n\nAnother paragraph");
  assert.equal(normalized.success, true);
  if (!normalized.success) return;

  assert.equal(normalized.legacy, true);
  assert.equal(getMediaDocumentText(normalized.document), "First line\nsecond line\n\nAnother paragraph");
  assert.equal(normalized.document.content[0]?.content?.[1]?.type, "hardBreak");
});

test("public gallery shows only checked images from a four-image selection", () => {
  const images = [
    { id: GALLERY_ID, showInPublicGallery: true },
    { id: OTHER_GALLERY_ID, showInPublicGallery: false },
    { id: THIRD_GALLERY_ID, showInPublicGallery: true },
    { id: FOURTH_GALLERY_ID, showInPublicGallery: false },
  ];

  assert.deepEqual(
    selectPublicMediaGalleryImages("Legacy article text", images).map(
      (image) => image.id,
    ),
    [GALLERY_ID, THIRD_GALLERY_ID],
  );
});

test("public gallery stays hidden when all images are unchecked", () => {
  const images = [
    { id: GALLERY_ID, showInPublicGallery: false },
    { id: OTHER_GALLERY_ID, showInPublicGallery: false },
  ];
  assert.deepEqual(
    selectPublicMediaGalleryImages("Article text", images),
    [],
  );
});

test("checked inline images are omitted from the public gallery by gallery ID", () => {
  const content = documentEnvelope({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text: "Introduction" }],
      },
      { type: "galleryImage", attrs: { galleryId: GALLERY_ID } },
      { type: "galleryImage", attrs: { galleryId: GALLERY_ID } },
    ],
  });
  const images = [
    { id: GALLERY_ID, showInPublicGallery: true },
    { id: OTHER_GALLERY_ID, showInPublicGallery: true },
  ];

  assert.deepEqual(
    selectPublicMediaGalleryImages(content, images).map((image) => image.id),
    [OTHER_GALLERY_ID],
  );
  assert.deepEqual(
    selectPublicMediaGalleryImages("Inline image removed", images).map(
      (image) => image.id,
    ),
    [GALLERY_ID, OTHER_GALLERY_ID],
  );
});

test("inline image visibility follows article references, not the gallery checkbox", () => {
  const content = documentEnvelope({
    type: "doc",
    content: [{ type: "galleryImage", attrs: { galleryId: GALLERY_ID } }],
  });

  assert.equal(isMediaImageReferencedInline(content, GALLERY_ID), true);
  assert.equal(isMediaImageReferencedInline(content, OTHER_GALLERY_ID), false);
  assert.equal(isMediaImageReferencedInline("Legacy article text", GALLERY_ID), false);
});

test("legacy gallery rows remain public until an editor changes their status", () => {
  const legacyRows = [
    { id: GALLERY_ID, showInPublicGallery: true },
    { id: OTHER_GALLERY_ID, showInPublicGallery: true },
  ];
  assert.deepEqual(
    selectPublicMediaGalleryImages("Legacy article body", legacyRows).map(
      (image) => image.id,
    ),
    [GALLERY_ID, OTHER_GALLERY_ID],
  );
});

test("public gallery checkbox state is validated and follows image IDs after reordering", () => {
  const allowedIds = [GALLERY_ID, OTHER_GALLERY_ID, THIRD_GALLERY_ID];
  const submitted = validateSubmittedPublicGalleryImageIds(
    [THIRD_GALLERY_ID, GALLERY_ID],
    allowedIds,
  );
  assert.ok("ids" in submitted);
  if (!("ids" in submitted)) return;

  assert.deepEqual(
    splitGalleryVisibilityUpdates(
      [THIRD_GALLERY_ID, OTHER_GALLERY_ID, GALLERY_ID],
      submitted.ids,
    ),
    {
      publicIds: [THIRD_GALLERY_ID, GALLERY_ID],
      privateIds: [OTHER_GALLERY_ID],
    },
  );
  assert.deepEqual(
    validateSubmittedPublicGalleryImageIds(
      [GALLERY_ID, GALLERY_ID],
      allowedIds,
    ),
    { error: "Pilihan Galeri Publik tidak valid." },
  );
  assert.deepEqual(
    validateSubmittedPublicGalleryImageIds([FOURTH_GALLERY_ID], allowedIds),
    { error: "Pilihan Galeri Publik tidak valid." },
  );
});

test("unchecking public visibility does not remove a stored gallery image", () => {
  const image = {
    id: GALLERY_ID,
    objectKey: "media/gallery/retained.png",
    showInPublicGallery: false,
  };
  const updates = splitGalleryVisibilityUpdates(
    [image.id],
    new Set<string>(),
  );
  const removals = selectExistingGalleryImagesToRemove([image], []);

  assert.deepEqual(updates, {
    publicIds: [],
    privateIds: [image.id],
  });
  assert.deepEqual(removals, []);
});

test("rich article content is canonicalized and unsafe image attributes are discarded", () => {
  const normalized = normalizeSubmittedMediaContent(
    documentEnvelope({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2, textAlign: "center" },
          content: [{ type: "text", text: "Hello", marks: [{ type: "bold" }] }],
        },
        {
          type: "galleryImage",
          attrs: {
            galleryId: GALLERY_ID,
            alt: "Press image",
            src: "https://attacker.example/image.png",
          },
        },
      ],
    }),
  );
  assert.equal(normalized.success, true);
  if (!normalized.success) return;

  assert.equal(normalized.legacy, false);
  assert.deepEqual(getMediaDocumentImageIds(normalized.document), [GALLERY_ID]);
  const encoded = JSON.parse(normalized.content) as {
    document: { content: { attrs?: Record<string, unknown> }[] };
  };
  assert.equal(encoded.document.content[1]?.attrs?.src, undefined);
  assert.equal(getMediaDocumentText(normalized.document), "Hello");
});

test("gallery images serialize with an empty trailing paragraph from the editor", () => {
  const serialized = serializeMediaDocument({
    type: "doc",
    content: [
      {
        type: "galleryImage",
        attrs: {
          galleryId: GALLERY_ID,
          alt: "CMS-test image",
          alignment: "center",
          sizeMode: "preset",
          sizePreset: "full",
          src: "blob:local-preview",
        },
      },
      {
        type: "paragraph",
        attrs: { textAlign: null },
      },
    ],
  });
  assert.equal(serialized.success, true);
  if (!serialized.success) return;

  const reopened = normalizeSubmittedMediaContent(serialized.content);
  assert.equal(reopened.success, true);
  if (!reopened.success) return;
  assert.equal(reopened.document.content[0]?.type, "galleryImage");
  assert.deepEqual(reopened.document.content[1], {
    type: "paragraph",
    content: [],
  });
});

test("bullet, numbered, and nested lists survive serialization and reopening", () => {
  const document = {
    type: "doc",
    content: [
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Bullet one" }],
              },
              {
                type: "bulletList",
                content: [
                  {
                    type: "listItem",
                    content: [
                      {
                        type: "paragraph",
                        content: [{ type: "text", text: "Nested bullet" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Bullet two" }],
              },
            ],
          },
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Bullet three" }],
              },
            ],
          },
        ],
      },
      {
        type: "orderedList",
        attrs: { start: 3 },
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Number one" }],
              },
              {
                type: "orderedList",
                content: [
                  {
                    type: "listItem",
                    content: [
                      {
                        type: "paragraph",
                        content: [{ type: "text", text: "Nested number" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Number two" }],
              },
            ],
          },
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Number three" }],
              },
            ],
          },
        ],
      },
    ],
  };
  const serialized = serializeMediaDocument(document);
  assert.equal(serialized.success, true);
  if (!serialized.success) return;

  const reopened = normalizeSubmittedMediaContent(serialized.content);
  assert.equal(reopened.success, true);
  if (!reopened.success) return;

  assert.deepEqual(reopened.document, document);
});

test("legacy inline images default to centered full width without losing references", () => {
  const sanitized = sanitizeMediaDocument({
    type: "doc",
    content: [
      {
        type: "galleryImage",
        attrs: {
          galleryId: GALLERY_ID,
          alt: "Older image",
          src: "https://example.invalid/image.jpg",
        },
      },
    ],
  });
  assert.equal(sanitized.success, true);
  if (!sanitized.success) return;

  assert.deepEqual(sanitized.document.content[0]?.attrs, {
    galleryId: GALLERY_ID,
    alt: "Older image",
    caption: "",
    alignment: "center",
    sizeMode: "preset",
    sizePreset: "full",
  });
  assert.deepEqual(
    getMediaImagePresentation(sanitized.document.content[0]?.attrs),
    {
      alignment: "center",
      sizeMode: "preset",
      sizePreset: "full",
      widthValue: 100,
      widthUnit: "percent",
      cssWidth: "100%",
    },
  );
});

test("inline image alignment, caption, and custom widths survive serialization", () => {
  const serialized = serializeMediaDocument({
    type: "doc",
    content: [
      {
        type: "galleryImage",
        attrs: {
          galleryId: GALLERY_ID,
          alt: "Press image",
          caption: "Image caption",
          alignment: "right",
          sizeMode: "custom",
          widthUnit: "px",
          width: 480,
          height: 320,
          src: "https://example.invalid/image.jpg",
        },
      },
    ],
  });
  assert.equal(serialized.success, true);
  if (!serialized.success) return;

  const reopened = normalizeSubmittedMediaContent(serialized.content);
  assert.equal(reopened.success, true);
  if (!reopened.success) return;

  assert.deepEqual(reopened.document.content[0]?.attrs, {
    galleryId: GALLERY_ID,
    alt: "Press image",
    caption: "Image caption",
    alignment: "right",
    sizeMode: "custom",
    widthUnit: "px",
    width: 480,
    height: 320,
  });
  assert.deepEqual(
    getMediaImagePresentation(reopened.document.content[0]?.attrs),
    {
      alignment: "right",
      sizeMode: "custom",
      sizePreset: null,
      widthValue: 480,
      widthUnit: "px",
      cssWidth: "480px",
    },
  );
  assert.deepEqual(
    getMediaImageRenderProps(
      reopened.document.content[0]?.attrs,
      "Gallery fallback caption",
    ),
    {
      presentation: {
        alignment: "right",
        sizeMode: "custom",
        sizePreset: null,
        widthValue: 480,
        widthUnit: "px",
        cssWidth: "480px",
      },
      alt: "Press image",
      caption: "Image caption",
      width: 480,
      height: 320,
    },
  );

  const customPercent = sanitizeMediaDocument({
    type: "doc",
    content: [
      {
        type: "galleryImage",
        attrs: {
          galleryId: GALLERY_ID,
          sizeMode: "custom",
          widthUnit: "percent",
          widthPercent: 80,
        },
      },
    ],
  });
  assert.equal(customPercent.success, true);
  if (!customPercent.success) return;
  assert.equal(
    getMediaImagePresentation(customPercent.document.content[0]?.attrs).cssWidth,
    "80%",
  );
  assert.equal(
    getMediaImageRenderProps(
      customPercent.document.content[0]?.attrs,
      " Gallery caption ",
    ).caption,
    "Gallery caption",
  );
});

test("inline image presets map to content-relative render widths", () => {
  const alignments = ["left", "center", "right", "left"] as const;
  for (const [index, [sizePreset, width]] of Object.entries(
    MEDIA_IMAGE_PRESET_WIDTHS,
  ).entries()) {
    const sanitized = sanitizeMediaDocument({
      type: "doc",
      content: [
        {
          type: "galleryImage",
          attrs: {
            galleryId: GALLERY_ID,
            alignment: alignments[index],
            sizeMode: "preset",
            sizePreset,
          },
        },
      ],
    });
    assert.equal(sanitized.success, true);
    if (!sanitized.success) return;
    assert.equal(
      getMediaImageRenderProps(sanitized.document.content[0]?.attrs).presentation
        .cssWidth,
      `${width}%`,
    );
    assert.equal(
      getMediaImageRenderProps(sanitized.document.content[0]?.attrs).presentation
        .alignment,
      alignments[index],
    );
  }
});

test("natural image sizing resets dimensions but retains selected alignment", () => {
  const serialized = serializeMediaDocument({
    type: "doc",
    content: [
      {
        type: "galleryImage",
        attrs: {
          galleryId: GALLERY_ID,
          alignment: "left",
          sizeMode: "natural",
          width: 640,
          height: 480,
        },
      },
    ],
  });
  assert.equal(serialized.success, true);
  if (!serialized.success) return;

  const reopened = normalizeSubmittedMediaContent(serialized.content);
  assert.equal(reopened.success, true);
  if (!reopened.success) return;
  assert.deepEqual(reopened.document.content[0]?.attrs, {
    galleryId: GALLERY_ID,
    alt: "",
    caption: "",
    alignment: "left",
    sizeMode: "natural",
  });
  assert.equal(
    getMediaImagePresentation(reopened.document.content[0]?.attrs).cssWidth,
    "fit-content",
  );
});

test("inline image custom widths reject invalid dimensions", () => {
  for (const attrs of [
    { sizeMode: "custom", widthUnit: "px", width: -1, height: 100 },
    { sizeMode: "custom", widthUnit: "px", width: 2_001, height: 100 },
    { sizeMode: "custom", widthUnit: "percent", widthPercent: 101 },
  ]) {
    assert.equal(
      serializeMediaDocument({
        type: "doc",
        content: [{ type: "galleryImage", attrs: { galleryId: GALLERY_ID, ...attrs } }],
      }).success,
      false,
    );
  }
});

test("rich content rejects unsafe links and unsupported format versions", () => {
  const unsafeLink = normalizeSubmittedMediaContent(
    documentEnvelope({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "unsafe",
              marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
            },
          ],
        },
      ],
    }),
  );
  assert.equal(unsafeLink.success, false);

  const unsupported = normalizeSubmittedMediaContent(
    documentEnvelope({ type: "doc", content: [] }, 2),
  );
  assert.equal(unsupported.success, false);
});

test("publishing rejects an empty rich document but accepts a video-only article", () => {
  const formData = new FormData();
  for (const [key, value] of Object.entries({
    title: "Media Article",
    slug: "media-article",
    categoryId: GALLERY_ID,
    excerpt: "",
    status: "published",
    isFeatured: "no",
    publishedAt: "",
  })) {
    formData.set(key, value);
  }
  formData.set(
    "content",
    documentEnvelope({
      type: "doc",
      content: [{ type: "paragraph", content: [] }],
    }),
  );
  const empty = validateMediaPostFormData(formData);
  assert.equal(empty.success, false);
  if (!empty.success) assert.ok(empty.fieldErrors.content);

  formData.set(
    "content",
    documentEnvelope({
      type: "doc",
      content: [
        {
          type: "videoEmbed",
          attrs: { provider: "youtube", videoId: "AbCdEf12345" },
        },
      ],
    }),
  );
  assert.equal(validateMediaPostFormData(formData).success, true);
});

test("gallery image references must belong to retained or newly uploaded rows", () => {
  const document = {
    type: "doc",
    content: [
      { type: "galleryImage", attrs: { galleryId: GALLERY_ID } },
      { type: "galleryImage", attrs: { galleryId: OTHER_GALLERY_ID } },
    ],
  };
  const sanitized = sanitizeMediaDocument(document);
  assert.equal(sanitized.success, true);
  if (!sanitized.success) return;

  assert.equal(
    mediaContentReferencesAllowed(sanitized.document, new Set([GALLERY_ID])),
    false,
  );
  assert.equal(
    sanitizeMediaDocument(document, new Set([GALLERY_ID])).success,
    false,
  );
});

test("submitted gallery IDs are ordered, unique, and cannot collide with stored images", () => {
  assert.deepEqual(
    validateSubmittedGalleryImageIds([GALLERY_ID, OTHER_GALLERY_ID], 2),
    { ids: [GALLERY_ID, OTHER_GALLERY_ID] },
  );
  assert.ok("error" in validateSubmittedGalleryImageIds([GALLERY_ID], 2));
  assert.ok(
    "error" in
      validateSubmittedGalleryImageIds([GALLERY_ID, GALLERY_ID], 2),
  );
  assert.ok(
    "error" in
      validateSubmittedGalleryImageIds([GALLERY_ID], 1, [GALLERY_ID]),
  );
});

test("video embeds only accept recognized HTTPS YouTube and Vimeo URLs", () => {
  assert.deepEqual(
    parseMediaVideoUrl("https://youtu.be/AbCdEf12345"),
    { provider: "youtube", videoId: "AbCdEf12345" },
  );
  assert.deepEqual(
    parseMediaVideoUrl("https://vimeo.com/12345678"),
    { provider: "vimeo", videoId: "12345678" },
  );
  assert.equal(parseMediaVideoUrl("javascript:alert(1)"), null);
  assert.equal(parseMediaVideoUrl("https://youtube.com.attacker.example/watch?v=AbCdEf12345"), null);
});

test("serialization refuses unsupported document nodes", () => {
  const serialized = serializeMediaDocument({
    type: "doc",
    content: [{ type: "script", attrs: { src: "https://attacker.example" } }],
  });
  assert.equal(serialized.success, false);
});
