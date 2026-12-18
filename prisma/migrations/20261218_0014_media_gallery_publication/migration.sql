BEGIN;

ALTER TABLE media_gallery_images
ADD COLUMN show_in_public_gallery BOOLEAN NOT NULL DEFAULT TRUE;

COMMIT;
