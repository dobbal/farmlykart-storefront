-- ============================================================================
-- Migration: Security Hardening — Protect Admin & Store Passwords via Column
-- Grants & Strict RLS on admin_config
-- ============================================================================
-- Purpose:
--   1. Remove legacy public write policies on `admin_config`.
--   2. Prevent `anon` and `authenticated` browser roles from reading or writing
--      `admin_config.admin_password` or `stores.store_password`.
--   3. Keep non-secret storefront configuration (`hero_slides_config`,
--      `checkout_fees_config`, `payment_providers_config`, `updated_at`)
--      readable while all credential verification and password updates run
--      exclusively server-side with `service_role`.
-- ============================================================================

-- 1. Lock down admin_config write access from browser clients
DROP POLICY IF EXISTS "anon_write_admin_config" ON public.admin_config;
DROP POLICY IF EXISTS "anon_insert_admin_config" ON public.admin_config;

REVOKE INSERT, UPDATE, DELETE ON public.admin_config FROM anon, authenticated;

-- 2. Restrict SELECT on admin_config to non-secret storefront config columns only
REVOKE SELECT ON public.admin_config FROM anon, authenticated;
GRANT SELECT (id, hero_slides_config, checkout_fees_config, payment_providers_config, updated_at)
  ON public.admin_config TO anon, authenticated;

-- 3. Prevent browser clients from reading store_password from public.stores
REVOKE SELECT (store_password) ON public.stores FROM anon, authenticated;
REVOKE UPDATE (store_password) ON public.stores FROM anon;

-- Ensure service_role retains full server-side access for /api/admin/auth & Edge Functions
GRANT ALL ON public.admin_config TO service_role;
GRANT ALL ON public.stores TO service_role;

NOTIFY pgrst, 'reload schema';
