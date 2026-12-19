import assert from "node:assert/strict";
import test from "node:test";
import { authorizeAdmin } from "../lib/admin/access-policy";
import {
  getCmsMediaStorageEnvironment,
  getEventStorageEnvironment,
} from "../lib/config/storage-environment";
import { MEDIA_PERMISSIONS, validateMediaPostFormData } from "../lib/media/validation";
import {
  applyMediaSubmissionIntent,
  buildMediaPublishFormData,
  buildMediaArchiveMutation,
  buildPublishedMediaWhere,
  isSelectableMediaCategory,
} from "../lib/media/policy";

const CATEGORY_ID = "2fc2f31a-e878-4e31-b0df-f8f16e958f34";
const MEDIA_ID = "7ef7a30c-13de-428c-9192-b4719b2307a2";
const ADMIN_ID = "1bcb847d-1185-49e5-b4f3-0e16328e6f56";

test("CMS media storage keeps using the legacy bucket until explicit cutover approval", () => {
  const environment = getCmsMediaStorageEnvironment({
    SUPABASE_URL: "https://legacy.example",
    SUPABASE_SECRET_KEY: "legacy-secret-placeholder",
    SUPABASE_STORAGE_BUCKET: "legacy-media",
    CMS_SUPABASE_URL: "https://cms.example",
    CMS_SUPABASE_SECRET_KEY: "cms-secret-placeholder",
    CMS_SUPABASE_STORAGE_BUCKET: "cms-media",
  });
  assert.equal(environment.variablePrefix, "SUPABASE");
  assert.equal(environment.bucket, "legacy-media");

  const approvedEnvironment = getCmsMediaStorageEnvironment({
    CMS_STORAGE_CUTOVER_APPROVED: "true",
    SUPABASE_URL: "https://legacy.example",
    SUPABASE_SECRET_KEY: "legacy-secret-placeholder",
    SUPABASE_STORAGE_BUCKET: "legacy-media",
    CMS_SUPABASE_URL: "https://cms.example",
    CMS_SUPABASE_SECRET_KEY: "cms-secret-placeholder",
    CMS_SUPABASE_STORAGE_BUCKET: "cms-media",
  });
  assert.equal(approvedEnvironment.variablePrefix, "CMS_SUPABASE");
  assert.equal(approvedEnvironment.bucket, "cms-media");
});

test("Event Storage prefers its explicit configuration while preserving legacy config", () => {
  assert.equal(
    getEventStorageEnvironment({
      SUPABASE_URL: "https://legacy.example",
    }).variablePrefix,
    "SUPABASE",
  );
  assert.equal(
    getEventStorageEnvironment({
      EVENT_SUPABASE_URL: "https://event.example",
      SUPABASE_URL: "https://legacy.example",
    }).variablePrefix,
    "EVENT_SUPABASE",
  );
  assert.equal(
    getEventStorageEnvironment({
      CMS_TEST_MODE: "1",
      CMS_SUPABASE_URL: "http://127.0.0.1:22000",
      SUPABASE_URL: "https://legacy.example",
    }).variablePrefix,
    "CMS_SUPABASE",
  );
});

function mediaForm(overrides: Record<string, string> = {}): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries({
    title: "Media Article",
    slug: "media-article",
    categoryId: CATEGORY_ID,
    excerpt: "",
    content: "Article content",
    status: "draft",
    isFeatured: "no",
    publishedAt: "",
    ...overrides,
  })) {
    formData.set(key, value);
  }
  return formData;
}

test("media slug validation accepts a normalized slug and rejects malformed values", () => {
  const valid = validateMediaPostFormData(mediaForm({ slug: "  media-article-2  " }));
  assert.equal(valid.success, true);
  if (valid.success) assert.equal(valid.data.slug, "media-article-2");

  const invalid = validateMediaPostFormData(mediaForm({ slug: "media/article" }));
  assert.equal(invalid.success, false);
  if (!invalid.success) assert.ok(invalid.fieldErrors.slug);
});

test("media category form validation requires a UUID and the category must be active", () => {
  const invalidId = validateMediaPostFormData(mediaForm({ categoryId: "not-a-uuid" }));
  assert.equal(invalidId.success, false);
  if (!invalidId.success) assert.ok(invalidId.fieldErrors.categoryId);

  assert.equal(isSelectableMediaCategory(null), false);
  assert.equal(isSelectableMediaCategory({ isActive: false }), false);
  assert.equal(isSelectableMediaCategory({ isActive: true }), true);
});

test("media form permits drafts, requires content for publish, and rejects archived form status", () => {
  const draft = validateMediaPostFormData(mediaForm({ content: "" }));
  assert.equal(draft.success, true);
  if (draft.success) assert.equal(draft.data.status, "draft");

  const published = validateMediaPostFormData(mediaForm({ status: "published" }));
  assert.equal(published.success, true);
  if (published.success) assert.equal(published.data.status, "published");

  const emptyPublished = validateMediaPostFormData(
    mediaForm({ status: "published", content: "" }),
  );
  assert.equal(emptyPublished.success, false);
  if (!emptyPublished.success) assert.ok(emptyPublished.fieldErrors.content);

  const archived = validateMediaPostFormData(mediaForm({ status: "archived" }));
  assert.equal(archived.success, false);
  if (!archived.success) assert.ok(archived.fieldErrors.status);
});

test("publish intent upgrades a draft for server validation and save intent preserves selected status", () => {
  const publishForm = mediaForm({
    content: "",
    status: "draft",
    submitIntent: "publish",
  });
  assert.equal(applyMediaSubmissionIntent(publishForm), "publish");
  const publishValidation = validateMediaPostFormData(
    publishForm,
    new Date("2026-12-09T00:00:00.000Z"),
  );
  assert.equal(publishValidation.success, false);
  if (!publishValidation.success) {
    assert.ok(publishValidation.fieldErrors.content);
  }

  const validPublishForm = mediaForm({
    submitIntent: "publish",
    status: "draft",
  });
  assert.equal(applyMediaSubmissionIntent(validPublishForm), "publish");
  const validPublishValidation = validateMediaPostFormData(
    validPublishForm,
    new Date("2026-12-09T00:00:00.000Z"),
  );
  assert.equal(validPublishValidation.success, true);
  if (validPublishValidation.success) {
    assert.equal(validPublishValidation.data.status, "published");
    assert.equal(
      validPublishValidation.data.publishedAt?.toISOString(),
      "2026-12-09T00:00:00.000Z",
    );
  }

  const draftForm = mediaForm({ submitIntent: "save", status: "draft" });
  assert.equal(applyMediaSubmissionIntent(draftForm), "save");
  const draftValidation = validateMediaPostFormData(draftForm);
  assert.equal(draftValidation.success, true);
  if (draftValidation.success) assert.equal(draftValidation.data.status, "draft");

  const publishedEditForm = mediaForm({
    submitIntent: "save",
    status: "published",
  });
  assert.equal(applyMediaSubmissionIntent(publishedEditForm), "save");
  const publishedValidation = validateMediaPostFormData(publishedEditForm);
  assert.equal(publishedValidation.success, true);
  if (publishedValidation.success) {
    assert.equal(publishedValidation.data.status, "published");
  }
});

test("list publish form is built from stored article values and uses publish validation", () => {
  const formData = buildMediaPublishFormData({
    title: "Existing draft",
    slug: "existing-draft",
    categoryId: CATEGORY_ID,
    excerpt: "Stored excerpt",
    content: "Stored article content",
    isFeatured: false,
    publishedAtInput: "",
  });
  assert.equal(applyMediaSubmissionIntent(formData), "publish");

  const validation = validateMediaPostFormData(
    formData,
    new Date("2026-12-09T00:00:00.000Z"),
  );
  assert.equal(validation.success, true);
  if (validation.success) {
    assert.equal(validation.data.title, "Existing draft");
    assert.equal(validation.data.content, "Stored article content");
    assert.equal(validation.data.status, "published");
    assert.equal(
      validation.data.publishedAt?.toISOString(),
      "2026-12-09T00:00:00.000Z",
    );
  }
});

test("publication date accepts a valid scheduled date and rejects invalid input", () => {
  const scheduled = validateMediaPostFormData(
    mediaForm({ status: "published", publishedAt: "2026-12-10T12:30" }),
    new Date("2026-12-08T00:00:00.000Z"),
  );
  assert.equal(scheduled.success, true);
  if (scheduled.success) {
    assert.equal(scheduled.data.publishedAt?.toISOString(), "2026-12-10T04:30:00.000Z");
  }

  const invalid = validateMediaPostFormData(
    mediaForm({ status: "published", publishedAt: "not-a-date" }),
  );
  assert.equal(invalid.success, false);
  if (!invalid.success) assert.ok(invalid.fieldErrors.publishedAt);
});

test("public media filters exclude drafts, archived posts, deleted rows, and future publications", () => {
  const now = new Date("2026-12-08T00:00:00.000Z");
  assert.deepEqual(buildPublishedMediaWhere(now), {
    status: "published",
    deletedAt: null,
    publishedAt: { lte: now },
  });
});

test("featured public media requires featured status and publication eligibility", () => {
  const now = new Date("2026-12-08T00:00:00.000Z");
  assert.deepEqual(buildPublishedMediaWhere(now, { featured: true }), {
    status: "published",
    deletedAt: null,
    publishedAt: { lte: now },
    isFeatured: true,
  });
});

test("media authorization distinguishes read and manage permissions", () => {
  assert.deepEqual(authorizeAdmin(null, MEDIA_PERMISSIONS.read), {
    allowed: false,
    reason: "unauthenticated",
  });
  assert.deepEqual(authorizeAdmin(null, MEDIA_PERMISSIONS.manage), {
    allowed: false,
    reason: "unauthenticated",
  });

  const reader = { id: ADMIN_ID, permissions: [MEDIA_PERMISSIONS.read], eventIds: [] };
  assert.deepEqual(authorizeAdmin(reader, MEDIA_PERMISSIONS.read), { allowed: true });
  assert.deepEqual(authorizeAdmin(reader, MEDIA_PERMISSIONS.manage), {
    allowed: false,
    reason: "permission_denied",
  });

  const manager = {
    id: ADMIN_ID,
    permissions: [MEDIA_PERMISSIONS.read, MEDIA_PERMISSIONS.manage],
    eventIds: [],
  };
  assert.deepEqual(authorizeAdmin(manager, MEDIA_PERMISSIONS.manage), { allowed: true });
});

test("media archive mutation soft-deletes and clears featured status", () => {
  const archivedAt = new Date("2026-12-08T00:00:00.000Z");
  assert.deepEqual(
    buildMediaArchiveMutation(MEDIA_ID, ADMIN_ID, archivedAt),
    {
      where: {
        id: MEDIA_ID,
        deletedAt: null,
        status: { not: "archived" },
      },
      data: {
        status: "archived",
        deletedAt: archivedAt,
        isFeatured: false,
        updatedByAdminUserId: ADMIN_ID,
      },
    },
  );
});
