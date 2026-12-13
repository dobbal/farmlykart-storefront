/*
# Add store_password column for password-based admin login

## Overview
Replaces the phone-based OTP login with a simple password system.
Admins use a shared admin password; store managers use their store's password.

## Changes
1. New column on `stores`: `store_password` (text, nullable, default '')
   - Set per-store by admin; the store manager enters this to log in
2. New table `admin_config` — single-row config table for the admin password
   - `admin_password` (text) — the shared admin login password

## Security
- No new RLS policies needed on stores (existing UPDATE policy covers the new column)
- admin_config has public read (the frontend needs to check the password)
*/

ALTER TABLE stores ADD COLUMN IF NOT EXISTS store_password text DEFAULT '';

CREATE TABLE IF NOT EXISTS admin_config (
  id integer PRIMARY KEY DEFAULT 1,
  admin_password text NOT NULL DEFAULT 'admin123',
  CONSTRAINT single_row CHECK (id = 1)
);

INSERT INTO admin_config (id, admin_password)
VALUES (1, 'admin123')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE admin_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_read_admin_config" ON admin_config;
CREATE POLICY "anon_read_admin_config" ON admin_config
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_write_admin_config" ON admin_config;
CREATE POLICY "anon_write_admin_config" ON admin_config
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_insert_admin_config" ON admin_config;
CREATE POLICY "anon_insert_admin_config" ON admin_config
  FOR INSERT TO anon, authenticated WITH CHECK (true);
