-- ============================================================================
-- FARMLYKART MASTER DATABASE INITIALIZATION SCHEMA
-- Multi-Store Farmer Cooperative E-Commerce Platform
-- Compatible with Supabase PostgreSQL (Run in Supabase SQL Editor)
-- ============================================================================

-- Enable pgcrypto for UUID generation if not already enabled
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. STORES TABLE (PACS, FPOs, Cooperatives & Local Stores)
-- ============================================================================
CREATE TABLE IF NOT EXISTS stores (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL,
  description text DEFAULT '',
  address text NOT NULL,
  city text DEFAULT '',
  state text DEFAULT '',
  pincode text DEFAULT '',
  phone text DEFAULT '',
  email text DEFAULT '',
  store_email text DEFAULT '',
  manager_name text DEFAULT '',
  manager_phone text DEFAULT '',
  whatsapp_number text DEFAULT '',
  upi_id text NOT NULL DEFAULT '',
  store_password text DEFAULT 'store123',
  google_sheet_id text DEFAULT '',
  logo_url text DEFAULT '',
  banner_url text DEFAULT '',
  delivery_radius_km numeric DEFAULT 10,
  free_delivery_above numeric DEFAULT 500,
  delivery_charge numeric DEFAULT 25,
  min_order_value numeric DEFAULT 0,
  is_delivery_enabled boolean DEFAULT true,
  is_pickup_enabled boolean DEFAULT true,
  has_processing_units boolean DEFAULT false,
  bulk_sale_enabled boolean DEFAULT false,
  rating numeric DEFAULT 4.8,
  review_count integer DEFAULT 0,
  rating_count integer DEFAULT 0,
  share_count integer DEFAULT 0,
  default_delivery_partner text DEFAULT 'shadowfax',
  delivery_partner_mode text DEFAULT 'manual',
  business_hours jsonb DEFAULT '{}'::jsonb,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- ============================================================================
-- 2. PRODUCTS TABLE (Per-Store Fresh Produce & Grocery Catalog)
-- ============================================================================
CREATE TABLE IF NOT EXISTS products (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text DEFAULT '',
  category text NOT NULL DEFAULT 'Vegetables',
  unit text NOT NULL DEFAULT 'kg',
  price numeric NOT NULL DEFAULT 0,
  mrp numeric DEFAULT 0,
  stock integer NOT NULL DEFAULT 0,
  image_url text DEFAULT '',
  is_bulk_available boolean DEFAULT false,
  bulk_price numeric DEFAULT 0,
  bulk_min_qty integer DEFAULT 0,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- ============================================================================
-- 3. STORE PROMOTIONAL BANNERS
-- ============================================================================
CREATE TABLE IF NOT EXISTS store_banners (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  title text NOT NULL,
  subtitle text DEFAULT '',
  image_url text DEFAULT '',
  product_id text REFERENCES products(id) ON DELETE SET NULL,
  bg_color text DEFAULT '#059669',
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- ============================================================================
-- 4. CUSTOMERS TABLE (Guest Customers & Profile Records)
-- ============================================================================
CREATE TABLE IF NOT EXISTS customers (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL,
  phone text NOT NULL,
  address text DEFAULT '',
  pincode text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

-- ============================================================================
-- 5. ORDERS TABLE (Guest Checkout, Delivery OTP & Status Lifecycle)
-- ============================================================================
CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  order_number text UNIQUE NOT NULL,
  store_id text NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  customer_id text DEFAULT '',
  customer_name text NOT NULL DEFAULT '',
  customer_phone text NOT NULL DEFAULT '',
  customer_address text NOT NULL DEFAULT '',
  customer_pincode text DEFAULT '',
  fulfillment_mode text NOT NULL DEFAULT 'delivery',
  delivery_slot text DEFAULT 'Standard Delivery',
  items_total numeric NOT NULL DEFAULT 0,
  delivery_charge numeric NOT NULL DEFAULT 0,
  grand_total numeric NOT NULL DEFAULT 0,
  utr_number text DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  delivery_otp text DEFAULT '',
  delivery_partner text DEFAULT '',
  tracking_number text DEFAULT '',
  tracking_url text DEFAULT '',
  rider_name text DEFAULT '',
  rider_phone text DEFAULT '',
  rider_vehicle text DEFAULT '',
  delivery_partner_status text DEFAULT '',
  estimated_delivery_time text DEFAULT '',
  dispatch_timestamp timestamptz DEFAULT NULL,
  notes text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- ============================================================================
-- 6. ORDER ITEMS TABLE (Line Items Snapshot at Checkout)
-- ============================================================================
CREATE TABLE IF NOT EXISTS order_items (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id text REFERENCES products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  unit text NOT NULL DEFAULT 'kg',
  price numeric NOT NULL DEFAULT 0,
  quantity integer NOT NULL DEFAULT 1,
  line_total numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  image_url text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

-- ============================================================================
-- 7. PROCESSING UNITS (Food Processing & Value Addition Units)
-- ============================================================================
CREATE TABLE IF NOT EXISTS processing_units (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name text NOT NULL,
  unit_type text NOT NULL,
  capacity text DEFAULT '',
  address text DEFAULT '',
  manager_name text DEFAULT '',
  manager_phone text DEFAULT '',
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- ============================================================================
-- 8. STORE VIDEOS (Farmer Stories & Crop Harvest Reels)
-- ============================================================================
CREATE TABLE IF NOT EXISTS store_videos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text DEFAULT '',
  video_url text NOT NULL,
  thumbnail_url text DEFAULT '',
  duration_seconds integer DEFAULT 0,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- ============================================================================
-- 9. ADMIN PLATFORM CONFIGURATION
-- ============================================================================
CREATE TABLE IF NOT EXISTS admin_config (
  id integer PRIMARY KEY DEFAULT 1,
  admin_password text NOT NULL DEFAULT 'admin123',
  platform_name text DEFAULT 'FarmlyKart',
  updated_at timestamptz DEFAULT now()
);

INSERT INTO admin_config (id, admin_password, platform_name)
VALUES (1, 'admin123', 'FarmlyKart')
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 10. PERFORMANCE INDEXES
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_products_store_id ON products(store_id);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_orders_store_id ON orders(store_id);
CREATE INDEX IF NOT EXISTS idx_orders_order_number ON orders(order_number);
CREATE INDEX IF NOT EXISTS idx_orders_tracking_number ON orders(tracking_number);
CREATE INDEX IF NOT EXISTS idx_orders_delivery_partner ON orders(delivery_partner);
CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON orders(customer_phone);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_store_banners_store_id ON store_banners(store_id);

-- ============================================================================
-- 11. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
ALTER TABLE stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE processing_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_config ENABLE ROW LEVEL SECURITY;

-- Allow public read & management for demo/operational convenience
CREATE POLICY "Public read active stores" ON stores FOR SELECT USING (true);
CREATE POLICY "Public insert/update stores" ON stores FOR ALL USING (true);

CREATE POLICY "Public read active products" ON products FOR SELECT USING (true);
CREATE POLICY "Public manage products" ON products FOR ALL USING (true);

CREATE POLICY "Public read banners" ON store_banners FOR SELECT USING (true);
CREATE POLICY "Public manage banners" ON store_banners FOR ALL USING (true);

CREATE POLICY "Public read and create customers" ON customers FOR ALL USING (true);
CREATE POLICY "Public create and read orders" ON orders FOR ALL USING (true);
CREATE POLICY "Public create and read order items" ON order_items FOR ALL USING (true);

CREATE POLICY "Public read processing units" ON processing_units FOR ALL USING (true);
CREATE POLICY "Public read store videos" ON store_videos FOR ALL USING (true);

-- Admin configuration policies
CREATE POLICY "Public read admin config" ON admin_config FOR SELECT USING (true);
CREATE POLICY "Public update admin config" ON admin_config FOR UPDATE USING (true);

-- ============================================================================
-- SECURITY HARDENING ADVISORY (For Live Production Deployments):
-- 1. Password Protection: In production, revoke unconstrained SELECT on
--    `stores.store_password` and `admin_config.admin_password` for the anon role,
--    or manage credentials via Supabase Vault / Edge Functions.
-- 2. Order Privacy: Enforce phone number verification in application layer
--    (FarmlyKart implements 2-factor Order ID + registered phone number matching).
-- 3. Payment Verification: Never store customer banking pins; match 12-digit UTR
--    directly against official cooperative society bank statement reconciliation.
-- ============================================================================

-- ============================================================================
-- 12. STORAGE BUCKET FOR MARKETING ASSETS & PRODUCT IMAGES
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('marketing-assets', 'marketing-assets', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public Access for Marketing Assets"
ON storage.objects FOR SELECT
USING (bucket_id = 'marketing-assets');

CREATE POLICY "Public Upload for Marketing Assets"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'marketing-assets');

-- ============================================================================
-- 13. IDEMPOTENT SCHEMA UPGRADE FOR EXISTING DATABASES
-- Ensures existing installations receive all new columns without recreating tables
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

-- Notify PostgREST to reload schema cache
NOTIFY pgrst, 'reload schema';

