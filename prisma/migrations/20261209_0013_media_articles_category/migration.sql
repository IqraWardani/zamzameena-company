BEGIN;

WITH articles_category_exists AS (
  SELECT 1
  FROM media_categories
  WHERE slug = 'articles' OR lower(name) = lower('Articles')
)
INSERT INTO media_categories (slug, name, sort_order)
SELECT
  'articles',
  'Articles',
  COALESCE((SELECT MAX(sort_order) FROM media_categories), 0) + 1
WHERE NOT EXISTS (SELECT 1 FROM articles_category_exists)
ON CONFLICT (slug) DO NOTHING;

COMMIT;
