-- ============================================================================
-- Migration: Customer Auth Ownership & Payment-Function-Only Order Writes
-- Associates orders and customers with auth.users(id) and blocks direct
-- browser client inserts/updates on orders and order_items.
-- ============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS customer_email text DEFAULT '',
  ADD COLUMN IF NOT EXISTS auth_provider text DEFAULT 'supabase',
  ADD COLUMN IF NOT EXISTS external_user_id text DEFAULT '';

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS customer_email text DEFAULT '',
  ADD COLUMN IF NOT EXISTS auth_provider text DEFAULT 'supabase',
  ADD COLUMN IF NOT EXISTS external_user_id text DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_email ON public.orders(customer_email);
CREATE INDEX IF NOT EXISTS idx_orders_external_user_id ON public.orders(external_user_id);
CREATE INDEX IF NOT EXISTS idx_customers_user_id ON public.customers(user_id);

-- Tighten RLS: remove legacy wide-open client write policies on orders, order_items, and customers
DROP POLICY IF EXISTS "Public create and read orders" ON public.orders;
DROP POLICY IF EXISTS "Public create and read order items" ON public.order_items;
DROP POLICY IF EXISTS "Public read and create customers" ON public.customers;

-- Signed-in customers can read their own orders and line items;
-- Order creation & status updates are performed strictly by the server payment function (service_role)
DROP POLICY IF EXISTS "Customers read own orders" ON public.orders;
CREATE POLICY "Customers read own orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Customers read own order items" ON public.order_items;
CREATE POLICY "Customers read own order items"
  ON public.order_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders
      WHERE orders.id = order_items.order_id
        AND orders.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Customers read own profile records" ON public.customers;
CREATE POLICY "Customers read own profile records"
  ON public.customers
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
