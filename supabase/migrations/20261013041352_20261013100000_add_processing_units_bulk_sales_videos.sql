/*
# Add processing units, bulk sale pricing, and marketing videos

## Overview
1. Processing units: Some stores have attached processing units (mill, packaging, oil extraction, etc.).
   This adds a `processing_units` table linked to stores, and a toggle on stores to indicate
   bulk-sale capability.
2. Bulk sales: Products gain optional bulk pricing fields (bulk_price, bulk_min_qty, is_bulk_available)
   so stores with processing units can sell large quantities at a discounted rate.
3. Marketing videos: A new `store_videos` table lets admins upload short marketing videos (up to 1 min)
   that appear on the storefront home page. Video files are stored in the existing `marketing-assets`
   bucket under a new `videos/` folder.

## New Tables
- `processing_units`: id, store_id, name, unit_type, description, capacity, is_active, created_at
- `store_videos`: id, store_id, title, video_url, thumbnail_url, duration_seconds, is_active, sort_order, created_at

## Modified Tables
- `stores`: adds `has_processing_units` boolean (default false) and `bulk_sale_enabled` boolean (default false)
- `products`: adds `is_bulk_available` boolean (default false), `bulk_price` numeric (default 0), `bulk_min_qty` integer (default 0)

## Security
- RLS enabled on `processing_units` and `store_videos` with anon+authenticated CRUD (same pattern as existing tables)
- Storage policies updated to allow `videos/` folder in the marketing-assets bucket
- No new auth requirements; the app remains single-tenant with anon access
*/

-- === Stores: processing unit and bulk sale flags ===
ALTER TABLE stores ADD COLUMN IF NOT EXISTS has_processing_units boolean DEFAULT false;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS bulk_sale_enabled boolean DEFAULT false;

-- === Products: bulk pricing fields ===
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_bulk_available boolean DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS bulk_price numeric DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS bulk_min_qty integer DEFAULT 0;

-- === Processing units table ===
CREATE TABLE IF NOT EXISTS processing_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT '',
  unit_type text NOT NULL DEFAULT '',
  description text DEFAULT '',
  capacity text DEFAULT '',
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_processing_units_store_id ON processing_units(store_id);

ALTER TABLE processing_units ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_read_processing_units" ON processing_units;
CREATE POLICY "anon_read_processing_units" ON processing_units FOR SELECT
  TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_processing_units" ON processing_units;
CREATE POLICY "anon_insert_processing_units" ON processing_units FOR INSERT
  TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_processing_units" ON processing_units;
CREATE POLICY "anon_update_processing_units" ON processing_units FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_processing_units" ON processing_units;
CREATE POLICY "anon_delete_processing_units" ON processing_units FOR DELETE
  TO anon, authenticated USING (true);

-- === Store videos table ===
CREATE TABLE IF NOT EXISTS store_videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  video_url text NOT NULL DEFAULT '',
  thumbnail_url text DEFAULT '',
  duration_seconds integer DEFAULT 0,
  is_active boolean DEFAULT true,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_store_videos_store_id ON store_videos(store_id);

ALTER TABLE store_videos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_read_store_videos" ON store_videos;
CREATE POLICY "anon_read_store_videos" ON store_videos FOR SELECT
  TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_store_videos" ON store_videos;
CREATE POLICY "anon_insert_store_videos" ON store_videos FOR INSERT
  TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_store_videos" ON store_videos;
CREATE POLICY "anon_update_store_videos" ON store_videos FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_store_videos" ON store_videos;
CREATE POLICY "anon_delete_store_videos" ON store_videos FOR DELETE
  TO anon, authenticated USING (true);

-- === Storage: allow videos/ folder in marketing-assets bucket ===
-- Drop and recreate policies to include 'videos' folder
DROP POLICY IF EXISTS "Admin can upload marketing assets" ON storage.objects;
CREATE POLICY "Admin can upload marketing assets"
ON storage.objects FOR INSERT
TO anon, authenticated
WITH CHECK (
  bucket_id = 'marketing-assets'
  AND (storage.foldername(name))[1] IN ('stores', 'products', 'banners', 'videos')
);

DROP POLICY IF EXISTS "Admin can update marketing assets" ON storage.objects;
CREATE POLICY "Admin can update marketing assets"
ON storage.objects FOR UPDATE
TO anon, authenticated
USING (
  bucket_id = 'marketing-assets'
  AND (storage.foldername(name))[1] IN ('stores', 'products', 'banners', 'videos')
)
WITH CHECK (
  bucket_id = 'marketing-assets'
  AND (storage.foldername(name))[1] IN ('stores', 'products', 'banners', 'videos')
);

DROP POLICY IF EXISTS "Admin can delete marketing assets" ON storage.objects;
CREATE POLICY "Admin can delete marketing assets"
ON storage.objects FOR DELETE
TO anon, authenticated
USING (
  bucket_id = 'marketing-assets'
  AND (storage.foldername(name))[1] IN ('stores', 'products', 'banners', 'videos')
);