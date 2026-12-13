/*
# Add Storefront Enhancement Fields to Stores

## Overview
Adds fields to support digital storefront features: business hours, delivery radius,
WhatsApp number, and store ratings. These enable each PACS/FPO to have a richer
storefront page they can share independently.

## Changes
1. New columns on `stores`:
   - `whatsapp_number` (text, default '') — WhatsApp contact number for the store
   - `business_hours` (jsonb, default '{}') — JSON object mapping day names to hours
     e.g. {"mon": "9:00 AM - 8:00 PM", "tue": "9:00 AM - 8:00 PM", "sun": "Closed"}
   - `delivery_radius_km` (numeric, default 0) — Max delivery distance in kilometers (0 = no limit)
   - `rating` (numeric, default 0) — Store rating (0-5, can be manually set or computed later)
   - `rating_count` (integer, default 0) — Number of ratings

2. New table `store_banners` — Promotional banners created by store managers:
   - `id` (uuid, PK)
   - `store_id` (uuid, FK to stores)
   - `title` (text) — Banner headline e.g. "Weekend Offer"
   - `subtitle` (text) — Secondary text
   - `bg_color` (text) — Background color for the banner
   - `is_active` (boolean)
   - `created_at` (timestamptz)

## Security
- No new RLS policies needed on stores (existing UPDATE policy covers new columns)
- store_banners: public read, anon write for admin operations (same pattern as products)
*/

ALTER TABLE stores ADD COLUMN IF NOT EXISTS whatsapp_number text DEFAULT '';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS business_hours jsonb DEFAULT '{}'::jsonb;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_radius_km numeric DEFAULT 0;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS rating numeric DEFAULT 0;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS rating_count integer DEFAULT 0;

CREATE TABLE IF NOT EXISTS store_banners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  subtitle text DEFAULT '',
  bg_color text DEFAULT '#0f8a3e',
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_store_banners_store_id ON store_banners(store_id);

ALTER TABLE store_banners ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_read_store_banners" ON store_banners;
CREATE POLICY "anon_read_store_banners" ON store_banners FOR SELECT
  TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_store_banners" ON store_banners;
CREATE POLICY "anon_insert_store_banners" ON store_banners FOR INSERT
  TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_store_banners" ON store_banners;
CREATE POLICY "anon_update_store_banners" ON store_banners FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_store_banners" ON store_banners;
CREATE POLICY "anon_delete_store_banners" ON store_banners FOR DELETE
  TO anon, authenticated USING (true);
