-- Add delivery preference columns to stores table
-- Allows store managers to control whether they offer delivery, store pickup, and a minimum order value

ALTER TABLE stores ADD COLUMN IF NOT EXISTS is_delivery_enabled boolean DEFAULT true;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS is_pickup_enabled boolean DEFAULT true;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS min_order_value numeric DEFAULT 0;