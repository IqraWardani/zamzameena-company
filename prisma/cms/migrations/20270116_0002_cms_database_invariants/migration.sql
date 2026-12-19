BEGIN;

ALTER TABLE public.admin_users
  ADD CONSTRAINT admin_users_email_lowercase
  CHECK (email = lower(email));

ALTER TABLE public.contact_submissions
  ADD CONSTRAINT contact_submissions_email_lowercase
  CHECK (email = lower(email));

ALTER TABLE public.media_posts
  ADD CONSTRAINT media_posts_cover_content_type_check
    CHECK (
      cover_content_type IS NULL
      OR cover_content_type IN ('image/png', 'image/jpeg', 'image/webp')
    ),
  ADD CONSTRAINT media_posts_cover_byte_size_check
    CHECK (
      cover_byte_size IS NULL
      OR cover_byte_size BETWEEN 1 AND 8388608
    ),
  ADD CONSTRAINT media_posts_cover_metadata_consistency_check
    CHECK (
      (
        cover_object_key IS NULL
        AND cover_filename IS NULL
        AND cover_content_type IS NULL
        AND cover_byte_size IS NULL
      )
      OR
      (
        cover_object_key IS NOT NULL
        AND cover_filename IS NOT NULL
        AND cover_content_type IS NOT NULL
        AND cover_byte_size IS NOT NULL
      )
    ),
  ADD CONSTRAINT media_posts_archived_deleted_check
    CHECK (deleted_at IS NULL OR status = 'archived');

ALTER TABLE public.media_gallery_images
  ADD CONSTRAINT media_gallery_images_content_type_check
    CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  ADD CONSTRAINT media_gallery_images_byte_size_check
    CHECK (byte_size BETWEEN 1 AND 8388608);

CREATE INDEX media_posts_active_status_published_idx
  ON public.media_posts (status, published_at DESC, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX media_posts_category_status_idx
  ON public.media_posts (category_id, status, published_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX media_posts_featured_published_idx
  ON public.media_posts (published_at DESC, created_at DESC)
  WHERE status = 'published' AND is_featured = true AND deleted_at IS NULL;

COMMIT;
