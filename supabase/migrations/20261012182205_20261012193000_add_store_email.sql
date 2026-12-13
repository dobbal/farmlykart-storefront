/*
# Add store email for order management

1. Modified tables
- `stores.store_email` stores the operational email address for a store.
- The field is optional so existing stores and checkout continue to work unchanged.

2. Application use
- Admins can add or edit the store email from Store settings.
- The order management screen can open a prefilled email draft addressed to the selected store.
- The draft includes the order number, customer details, items, amount, payment reference, and current status.

3. Security
- The field uses the existing stores table policies.
- No customer email is collected or required for checkout.
- No external email provider or secret is introduced by this change.
*/

ALTER TABLE stores
ADD COLUMN IF NOT EXISTS store_email text DEFAULT '';