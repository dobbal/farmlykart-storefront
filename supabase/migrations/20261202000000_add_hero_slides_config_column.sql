-- Idempotent migration: persist global hero slides visibility & slides across all users/devices
ALTER TABLE public.admin_config
  ADD COLUMN IF NOT EXISTS hero_slides_config jsonb DEFAULT '{"enabled":false,"slides":[]}'::jsonb;
