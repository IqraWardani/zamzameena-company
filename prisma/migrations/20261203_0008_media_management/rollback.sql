BEGIN;

DELETE FROM public.role_permissions
WHERE permission_id IN (
  SELECT id FROM public.permissions WHERE code IN ('media.read', 'media.manage')
);

DELETE FROM public.permissions
WHERE code IN ('media.read', 'media.manage');

DROP INDEX IF EXISTS media_gallery_images_post_sort_idx;
DROP TABLE IF EXISTS media_gallery_images;

DROP INDEX IF EXISTS media_posts_featured_published_idx;
DROP INDEX IF EXISTS media_posts_category_status_idx;
DROP INDEX IF EXISTS media_posts_active_status_published_idx;
DROP TABLE IF EXISTS media_posts;

DROP TABLE IF EXISTS media_categories;
DROP TYPE IF EXISTS media_status;

COMMIT;
