-- ============================================================================
-- MIGRATION: Add Delivery Partner Logistics & Storefront Columns
-- Fixes PGRST204 schema cache errors by ensuring columns exist in PostgreSQL
-- Run this in your Supabase Project SQL Editor if you encounter missing column errors
-- ============================================================================

ALTER TABLE stores ADD COLUMN IF NOT EXISTS is_delivery_partner_enabled boolean DEFAULT false;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_integration_type text DEFAULT 'manual';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS default_delivery_partner text DEFAULT 'shadowfax';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_partner_mode text DEFAULT 'manual';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_api_provider text DEFAULT 'shiprocket';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_api_key text DEFAULT '';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_api_secret text DEFAULT '';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_api_endpoint text DEFAULT '';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_auto_create_order boolean DEFAULT false;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS business_hours jsonb DEFAULT '{}'::jsonb;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS store_email text DEFAULT '';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS whatsapp_number text DEFAULT '';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS logo_url text DEFAULT '';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS banner_url text DEFAULT '';
ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_radius_km numeric DEFAULT 10;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS rating numeric DEFAULT 4.8;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS rating_count integer DEFAULT 0;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS review_count integer DEFAULT 0;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS share_count integer DEFAULT 0;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS has_processing_units boolean DEFAULT false;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS bulk_sale_enabled boolean DEFAULT false;

-- 2. ORDERS TABLE EXTENSIONS
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_otp text DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_partner text DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_number text DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_url text DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rider_name text DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rider_phone text DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rider_vehicle text DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_partner_status text DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS estimated_delivery_time text DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS dispatch_timestamp timestamptz DEFAULT NULL;

-- 3. INDEXES FOR HIGH-THROUGHPUT TRACKING LOOKUPS
CREATE INDEX IF NOT EXISTS idx_orders_tracking_number ON orders(tracking_number);
CREATE INDEX IF NOT EXISTS idx_orders_delivery_partner ON orders(delivery_partner);

-- 4. RELOAD POSTGREST SCHEMA CACHE IMMEDIATELY
NOTIFY pgrst, 'reload schema';
