-- Add payment_providers_config JSONB column to admin_config for syncing multi-provider gateway rules across devices
ALTER TABLE public.admin_config
  ADD COLUMN IF NOT EXISTS payment_providers_config jsonb;
