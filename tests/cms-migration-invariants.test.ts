import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL(
    "../prisma/cms/migrations/20270116_0002_cms_database_invariants/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

test("CMS migration restores the historical email and media check constraints", () => {
  for (const constraint of [
    "admin_users_email_lowercase",
    "contact_submissions_email_lowercase",
    "media_posts_cover_content_type_check",
    "media_posts_cover_byte_size_check",
    "media_posts_cover_metadata_consistency_check",
    "media_posts_archived_deleted_check",
    "media_gallery_images_content_type_check",
    "media_gallery_images_byte_size_check",
  ]) {
    assert.ok(migration.includes(constraint), `Missing constraint: ${constraint}`);
  }

  assert.match(migration, /cover_byte_size BETWEEN 1 AND 8388608/);
  assert.match(migration, /byte_size BETWEEN 1 AND 8388608/);
  assert.match(migration, /deleted_at IS NULL OR status = 'archived'/);
});

test("CMS migration restores the historical media partial indexes", () => {
  assert.match(
    migration,
    /media_posts_active_status_published_idx[\s\S]*?WHERE deleted_at IS NULL/,
  );
  assert.match(
    migration,
    /media_posts_category_status_idx[\s\S]*?WHERE deleted_at IS NULL/,
  );
  assert.match(
    migration,
    /media_posts_featured_published_idx[\s\S]*?WHERE status = 'published' AND is_featured = true AND deleted_at IS NULL/,
  );
});
