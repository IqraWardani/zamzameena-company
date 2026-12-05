BEGIN;

CREATE TYPE media_status AS ENUM ('draft', 'published', 'archived');

CREATE TABLE media_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug varchar(80) NOT NULL,
  name varchar(120) NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_categories_slug_unique UNIQUE (slug)
);

INSERT INTO media_categories (slug, name, sort_order)
VALUES
  ('company-news', 'Company News', 1),
  ('events', 'Events', 2),
  ('participation', 'Participation', 3),
  ('business-activities', 'Business Activities', 4),
  ('partnerships', 'Partnerships', 5)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE media_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(200) NOT NULL,
  slug varchar(180) NOT NULL,
  category_id uuid NOT NULL REFERENCES media_categories(id) ON DELETE RESTRICT,
  excerpt text,
  content text NOT NULL DEFAULT '',
  status media_status NOT NULL DEFAULT 'draft',
  is_featured boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  cover_object_key text,
  cover_filename varchar(255),
  cover_content_type varchar(127),
  cover_byte_size bigint,
  created_by_admin_user_id uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  updated_by_admin_user_id uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT media_posts_slug_unique UNIQUE (slug),
  CONSTRAINT media_posts_cover_object_key_unique UNIQUE (cover_object_key),
  CONSTRAINT media_posts_cover_content_type_check
    CHECK (cover_content_type IS NULL OR cover_content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  CONSTRAINT media_posts_cover_byte_size_check
    CHECK (cover_byte_size IS NULL OR cover_byte_size BETWEEN 1 AND 8388608),
  CONSTRAINT media_posts_cover_metadata_consistency_check
    CHECK (
      (cover_object_key IS NULL AND cover_filename IS NULL AND cover_content_type IS NULL AND cover_byte_size IS NULL)
      OR
      (cover_object_key IS NOT NULL AND cover_filename IS NOT NULL AND cover_content_type IS NOT NULL AND cover_byte_size IS NOT NULL)
    ),
  CONSTRAINT media_posts_archived_deleted_check
    CHECK (deleted_at IS NULL OR status = 'archived')
);

CREATE INDEX media_posts_active_status_published_idx
  ON media_posts (status, published_at DESC, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX media_posts_category_status_idx
  ON media_posts (category_id, status, published_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX media_posts_featured_published_idx
  ON media_posts (published_at DESC, created_at DESC)
  WHERE status = 'published' AND is_featured = true AND deleted_at IS NULL;

CREATE TABLE media_gallery_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  media_post_id uuid NOT NULL REFERENCES media_posts(id) ON DELETE CASCADE,
  object_key text NOT NULL,
  original_filename varchar(255) NOT NULL,
  content_type varchar(127) NOT NULL,
  byte_size bigint NOT NULL,
  caption varchar(240),
  sort_order integer NOT NULL DEFAULT 0,
  uploaded_by_admin_user_id uuid REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_gallery_images_object_key_unique UNIQUE (object_key),
  CONSTRAINT media_gallery_images_content_type_check
    CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  CONSTRAINT media_gallery_images_byte_size_check
    CHECK (byte_size BETWEEN 1 AND 8388608)
);

CREATE INDEX media_gallery_images_post_sort_idx
  ON media_gallery_images (media_post_id, sort_order ASC, created_at ASC);

INSERT INTO public.permissions (code, name, description)
VALUES
  ('media.read', 'View media management', 'View the CMS media dashboard, media posts, categories, and media previews.'),
  ('media.manage', 'Manage media content', 'Create, edit, publish, upload images, and archive CMS media posts.')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT role_row.id, permission_row.id
FROM public.roles AS role_row
CROSS JOIN public.permissions AS permission_row
WHERE role_row.code = 'admin_operator'
  AND permission_row.code IN ('media.read', 'media.manage')
ON CONFLICT DO NOTHING;

COMMIT;
