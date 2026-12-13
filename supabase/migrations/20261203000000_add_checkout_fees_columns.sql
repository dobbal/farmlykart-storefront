-- Idempotent migration: store admin checkout fee rules globally and record convenience & payment platform fees on orders
ALTER TABLE public.admin_config
  ADD COLUMN IF NOT EXISTS checkout_fees_config jsonb;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS convenience_fee numeric(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_platform_fee numeric(10, 2) NOT NULL DEFAULT 0;
