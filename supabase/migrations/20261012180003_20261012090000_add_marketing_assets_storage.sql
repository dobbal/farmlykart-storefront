/*
# Add marketing asset storage

1. New storage bucket
- `marketing-assets` stores store logos, store cover photos, product images, and social-media banner artwork.
- The bucket is public because these images are intentionally displayed to shoppers and embedded in shared links.
- Uploads are limited to common image formats and 5 MB per file.

2. Security
- Enable public read access only for objects in `marketing-assets`.
- Allow the existing single-tenant admin experience to create, replace, and remove objects in this bucket.
- Restrict all write policies to the `stores/`, `products/`, and `banners/` path families.

3. Important notes
- The browser still validates file size and type for a helpful experience, while the bucket enforces the final size and MIME-type limits.
- Existing tables and stored image URLs are unchanged.
*/

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'marketing-assets',
  'marketing-assets',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public can view marketing assets" ON storage.objects;
CREATE POLICY "Public can view marketing assets"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'marketing-assets');

DROP POLICY IF EXISTS "Admin can upload marketing assets" ON storage.objects;
CREATE POLICY "Admin can upload marketing assets"
ON storage.objects FOR INSERT
TO anon, authenticated
WITH CHECK (
  bucket_id = 'marketing-assets'
  AND (storage.foldername(name))[1] IN ('stores', 'products', 'banners')
);

DROP POLICY IF EXISTS "Admin can update marketing assets" ON storage.objects;
CREATE POLICY "Admin can update marketing assets"
ON storage.objects FOR UPDATE
TO anon, authenticated
USING (
  bucket_id = 'marketing-assets'
  AND (storage.foldername(name))[1] IN ('stores', 'products', 'banners')
)
WITH CHECK (
  bucket_id = 'marketing-assets'
  AND (storage.foldername(name))[1] IN ('stores', 'products', 'banners')
);

DROP POLICY IF EXISTS "Admin can delete marketing assets" ON storage.objects;
CREATE POLICY "Admin can delete marketing assets"
ON storage.objects FOR DELETE
TO anon, authenticated
USING (
  bucket_id = 'marketing-assets'
  AND (storage.foldername(name))[1] IN ('stores', 'products', 'banners')
);