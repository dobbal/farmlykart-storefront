# Security Summary

**Reviewed Files**: `vite.config.ts`, `src/lib/api.ts`, `src/lib/razorpay.ts`, `src/lib/emailService.ts`, `src/lib/deliveryPricing.ts`, `src/lib/types.ts`, `src/components/BrochureModal.tsx`, `src/pages/admin/AdminOrdersPage.tsx`, `src/pages/admin/AdminProductsPage.tsx`, `src/pages/admin/AdminStoresPage.tsx`, `supabase/functions/checkout-payment/index.ts`, `supabase/functions/notify-store-manager/index.ts`, `supabase/functions/sync-google-sheet/index.ts`, `cloudflare-worker/worker.js`, `nginx.conf`, `vercel.json`, `package.json`

**Issues Resolved**: 6 security vulnerabilities, 5 frontend-backend integration gaps, and 18 TypeScript/runtime mismatches (including a bulk delivery-update crash and broken order item pricing display).

### Issues Resolved

| Risk Area | What Could Have Happened | Fix Applied | Status |
|---|---|---|---|
| **Unauthenticated Razorpay Routes** | Anyone on the internet could call `/api/razorpay/test-connection`, `/api/create-order`, `/api/verify-payment`, or `/api/razorpay/order-status` without signing in, probing gateway credentials, creating stray payment orders, or looking up gateway order status. | Required signed Platform Admin tokens on `/api/razorpay/test-connection`, and verified Customer or Admin Bearer tokens on `/api/create-order`, `/api/verify-payment`, `/api/razorpay/create-order`, `/api/razorpay/verify-payment`, and `/api/razorpay/order-status`; updated `src/lib/razorpay.ts` to attach session auth headers. | Fixed & Verified |
| **Printable Brochure HTML Injection** | `BrochureModal.tsx` opened a pop-up window and wrote unescaped store names and raw markup via `document.write()` and `innerHTML`, allowing a malicious store name or product field to inject scripts during printing. | Removed `window.open`, `document.write`, and `innerHTML`. Replaced printing with a hidden same-origin iframe built strictly with safe DOM APIs (`textContent` and `importNode`) and automatically cleaned up after print. | Fixed & Verified |
| **Plaintext Webhook & Email Header Newlines** | `/api/notify-store-manager` allowed unencrypted `http://` webhook URLs and both the server route and `notify-store-manager` Edge Function passed email subjects without stripping `\r`/`\n` line breaks. | Enforced `https://` strictly on external email/WhatsApp webhook URLs (while still blocking private/loopback/metadata hosts) and stripped CR/LF characters from email subjects on both the Node server and Supabase Edge Function. | Fixed & Verified |
| **Reverse Tabnabbing on Rider WhatsApp Link** | Clicking the rider WhatsApp dispatch button in `AdminOrdersPage.tsx` opened an external tab without `noopener,noreferrer`, exposing `window.opener` to the external window. | Added `'noopener,noreferrer'` flags to the external WhatsApp `window.open` call. | Fixed & Verified |
| **Vulnerable Frontend Router Dependency** | `react-router` / `react-router-dom` (7.0.0–7.18.4) had two high-severity advisories affecting route manifest expansion and deserializer safety. | Upgraded `react-router-dom` and `react-router` via `npm audit fix`, clearing both advisories completely from `npm audit --omit=dev`. | Fixed & Verified |
| **Admin Config & Edge Function Auth Wiring** | After RLS hardening revoked browser writes to `admin_config`, Admin Panel saves to Hero Slides, Checkout Fees, and Payment Providers only wrote local JSON files; direct Edge Function calls from the Admin Panel also lacked signed Admin Bearer authentication and a server-side CSV export route. | Added `persistAdminConfigColumn(...)` using `SUPABASE_SERVICE_ROLE_KEY` in `vite.config.ts`, added authenticated `POST /api/sync-google-sheet` with spreadsheet formula neutralization, added HMAC-SHA256 signed admin token verification in `sync-google-sheet` and `notify-store-manager` Edge Functions, and updated `src/lib/api.ts` to automatically attach Admin/Supabase Bearer tokens. | Fixed & Verified |

### TypeScript & Runtime Bugs Fixed

- **Bulk Product Delivery Charge Crash (`AdminProductsPage.tsx`)**: Fixed `batchSaveProductDeliveryConfigs` being called with a single object instead of `(productIds, config)` and aligned delivery property reads (`delivery_charge`, `is_free_delivery`, `delivery_charge_type`).
- **Store Delivery Tier Persistence (`AdminStoresPage.tsx`, `deliveryPricing.ts`, `types.ts`)**: Fixed `tier.fee` → `tier.delivery_charge`, fixed `delivery_charge` → `base_delivery_charge` in `saveStoreDeliveryConfig`, and allowed open-ended `max_cart_value: number | null` across `Store` and `CartDeliveryTier`.
- **Admin Order Line-Item Display (`AdminOrdersPage.tsx`)**: Fixed `item.unit_price` (undefined on `OrderItem`) → `item.price`.
- **Notification Dispatch Typing (`emailService.ts`)**: Replaced unsafe type assertion on Edge Function payload with a typed `ServerNotificationPayload` interface.

### Safeguards Verified

| Area | Verification Summary | Status |
|---|---|---|
| **Server-Side Checkout & Pricing** | All customer orders flow through `checkout-payment` (`initiate` → gateway verification → `verify`), reading authoritative prices and fee rules from PostgreSQL and binding ownership to the verified customer identity. | Verified |
| **Automatic Customer + Manager Alerts** | Verified payments trigger server-side Email & WhatsApp receipts to both the Customer (with itemized breakdown, payment ref, Delivery OTP, and tracking link) and the Store Manager (packing alert), with client deduplication. | Verified |
| **Admin & Store Manager Auth** | `POST /api/admin/auth` verifies passwords server-side with salted `scrypt` hashes and constant-time comparison, issuing HMAC-SHA256 Bearer tokens held strictly in memory (`src/lib/adminSession.ts`). | Verified |
| **Database Credential Isolation** | SQL migrations `20261206000000` and `20261206100000` lock order writes to `service_role`, drop open `admin_config` write policies, and revoke public browser reads of `admin_password` and `store_password`. | Ready to Apply |
| **Cloudflare Worker & Security Headers** | Exact origin matching, header-only constant-time `X-Proxy-Secret`, Edge Function allowlist, `Strict-Transport-Security`, and `Content-Security-Policy` configured in `nginx.conf` and `vercel.json`. | Verified |

### Dependency Review Notes

- **Resolved**: `react-router` and `react-router-dom` upgraded to clean versions (0 router advisories remaining).
- **Remaining Non-Production / Unused Transitive Items**: `npm audit` reports `@grpc/grpc-js` (a Node sub-dependency pulled in transitively by `@firebase/firestore`, which FarmlyKart never imports or bundles — only browser `firebase/app` and `firebase/auth` are used) and `esbuild` (development-only bundler under `vite`). Neither is executed in the production browser bundle.

---

## PoC Verification

All static checks and live endpoint probes were executed against the restarted server (`http://127.0.0.1:3000`).

### 1. Build, Typecheck & Lint Verification
- **TypeScript (`npm run typecheck`)**: Passed with **0 errors** (down from 18).
- **Production Build (`npm run build`)**: Passed with **0 errors**.
- **ESLint (`npm run lint`)**: Passed with **0 errors**.

### 2. Patched Vulnerability Traces

1. **Unauthenticated Razorpay Endpoints**:
   - *Before*: Sending `POST /api/create-order` or `POST /api/razorpay/test-connection` with no `Authorization` header reached the Razorpay gateway handler directly.
   - *After*: Verified live that `POST /api/razorpay/test-connection`, `POST /api/create-order`, `POST /api/verify-payment`, and `GET /api/razorpay/order-status?order_id=order_test123` all return `HTTP 401` both without credentials and with a forged `Bearer forged.invalid.token` header.
2. **Printable Brochure HTML Injection**:
   - *Before*: Setting a store name containing `</title><script>...</script>` was interpolated raw into `printWindow.document.write(...)`.
   - *After*: Confirmed `BrochureModal.tsx` contains zero occurrences of `document.write`, `innerHTML`, or `window.open`; title text is written exclusively via `titleEl.textContent` and brochure markup is cloned via `iframeDoc.importNode(content, true)`.
3. **Plaintext Webhook & Email Subject Newline Injection**:
   - *Before*: `isSafeExternalUrl` accepted `http://` webhook targets, and raw `\r\n` characters in email subjects were forwarded directly.
   - *After*: Confirmed `isSafeExternalUrl` enforces `parsed.protocol === 'https:'` alongside private IP / loopback / metadata host blocking, and both `/vite.config.ts` and `supabase/functions/notify-store-manager/index.ts` strip `/[\r\n]+/g` from email subjects.
4. **Reverse Tabnabbing on Rider WhatsApp Link**:
   - *After*: Confirmed `AdminOrdersPage.tsx` passes `'noopener,noreferrer'` to `window.open(url, '_blank', 'noopener,noreferrer')`.
5. **Protected Server Routes & Secret Non-Disclosure (35 Live Probes)**:

| Endpoint / Probe | Expected | Observed |
|---|---|---|
| `GET /`, `/checkout`, `/track`, `/admin/login`, `/stores` | `200 OK` HTML | **PASS (`200`)** |
| `GET /api/admin/auth`, `/api/notification-status`, `/api/payments/providers`, `/api/razorpay/config`, `/api/hero-slides-config`, `/api/checkout-fees-config`, `/api/payment-providers-config`, `/api/society-photos`, `/api/supabase-config` | `200 OK` JSON (no secret values exposed) | **PASS (`200`)** |
| `POST /api/admin/auth` (wrong password) | `401 Unauthorized` | **PASS (`401`)** |
| `POST /api/razorpay/test-connection`, `/api/create-order`, `/api/verify-payment` (unauth) | `401 Unauthorized` | **PASS (`401`)** |
| `GET /api/razorpay/order-status?order_id=order_test123` (unauth) | `401 Unauthorized` | **PASS (`401`)** |
| `POST /api/payments/test-connection`, `/api/payments/create-order`, `/api/payments/verify` (unauth) | `401 Unauthorized` | **PASS (`401`)** |
| `POST /api/checkout-payment`, `/api/notify-store-manager`, `/api/sync-google-sheet` (unauth) | `401 Unauthorized` | **PASS (`401`)** |
| `POST /api/hero-slides-config`, `/api/checkout-fees-config`, `/api/payment-providers-config`, `/api/society-photos`, `/api/admin/update-password` (unauth) | `401 Unauthorized` | **PASS (`401`)** |
| Forged `Bearer forged.invalid.token` on `/api/checkout-payment`, `/api/notify-store-manager`, `/api/sync-google-sheet`, `/api/razorpay/test-connection` | `401 Unauthorized` | **PASS (`401`)** |
| `GET /api/checkout-payment` (invalid HTTP method) | `405 Method Not Allowed` | **PASS (`405`)** |
