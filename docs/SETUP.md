# FarmlyKart — Complete End-to-End Setup & Deployment Guide

This is the complete, production-ready setup file for **FarmlyKart** — covering local development, Supabase database & all 15 migrations, Storage, Firebase Google/Gmail & Supabase customer sign-in, server-side checkout across 5 payment gateways, automatic **Customer + Store Manager** Email & WhatsApp order notifications, Admin security, customizable delivery slabs, Google Sheets sync, logistics partners, Cloudflare Worker proxy, production hosting, and live verification checks.

> A mirrored copy of this guide is also available at the repository root in [`SETUP.md`](../SETUP.md).

---

## Table of Contents

1. [System Architecture & Frontend–Backend API Matrix](#1-system-architecture--frontendbackend-api-matrix)
2. [Prerequisites](#2-prerequisites)
3. [Quick Local Setup](#3-quick-local-setup)
4. [Complete Environment Variables & Secrets Reference](#4-complete-environment-variables--secrets-reference)
5. [Supabase Database, Storage & All 15 Migrations](#5-supabase-database-storage--all-15-migrations)
6. [Customer Authentication (Google / Gmail & Email OTP)](#6-customer-authentication-google--gmail--email-otp)
7. [Deploying All 3 Supabase Edge Functions](#7-deploying-all-3-supabase-edge-functions)
8. [Payment Gateways & Server-Side Checkout Flow](#8-payment-gateways--server-side-checkout-flow)
9. [Automatic Customer & Store Manager Email / WhatsApp Notifications](#9-automatic-customer--store-manager-email--whatsapp-notifications)
10. [Admin & Store Manager Authentication & Security](#10-admin--store-manager-authentication--security)
11. [Customizable Delivery Pricing Slabs & Checkout Fees](#11-customizable-delivery-pricing-slabs--checkout-fees)
12. [Products, Hero Banners, Society Media & Google Sheets Sync](#12-products-hero-banners-society-media--google-sheets-sync)
13. [Logistics Partners, Authenticated Tracking & Delivery OTP](#13-logistics-partners-authenticated-tracking--delivery-otp)
14. [Optional Cloudflare Worker Reverse Proxy](#14-optional-cloudflare-worker-reverse-proxy)
15. [Production Deployment (Vercel / Docker / Cloud Run / Nginx)](#15-production-deployment-vercel--docker--cloud-run--nginx)
16. [Automated Verification & Smoke-Test Suite](#16-automated-verification--smoke-test-suite)
17. [Production Go-Live Checklist & Troubleshooting](#17-production-go-live-checklist--troubleshooting)

---

## 1. System Architecture & Frontend–Backend API Matrix

FarmlyKart runs a React + Vite TypeScript frontend backed by:
- **PostgreSQL + Storage + Auth + 3 Deno Edge Functions** on Supabase
- **Google / Gmail Sign-In** via Firebase Authentication (ID tokens verified server-side)
- **Built-in Node API middleware** (`vite.config.ts` on `0.0.0.0:3000` for dev/preview) paired with matching Supabase Edge Functions for serverless production deployments

### Complete Frontend–Backend Endpoint Map

| Endpoint | Methods | Access Level | Purpose |
|---|---|---|---|
| `/api/admin/auth` | `GET`, `POST` | Public (`GET` status / `POST` login) | Server-verified Platform Admin & Store Manager login (`scrypt` + HMAC-SHA256 Bearer token) |
| `/api/admin/update-password` | `POST` | Platform Admin Bearer | Rotates Platform Admin password (`scrypt` salted hash) |
| `/api/supabase-config` | `GET`, `POST`, `DELETE` | `GET` public / `POST`,`DELETE` Platform Admin | Reads/updates runtime Supabase connection settings |
| `/api/checkout-payment` | `POST` | Signed-in Customer Bearer | Authoritative checkout (`initiate`, `verify`, `list_orders`, `track_order`) + auto Customer & Store Manager notifications |
| `/api/payments/providers` | `GET` | Public (masked status only) | Lists configured payment gateways without exposing secrets |
| `/api/payments/test-connection` | `POST` | Platform Admin Bearer | Tests live gateway API credentials server-side |
| `/api/payments/create-order` | `POST` | Customer or Admin Bearer | Creates payment order on Razorpay, Cashfree, Stripe, PhonePe, or PayU |
| `/api/payments/verify` | `POST` | Customer or Admin Bearer | Cryptographically verifies payment signatures/status |
| `/api/payments/webhook/:provider` | `POST` | Gateway Signature | Signed webhook handler for Cashfree, Stripe, PhonePe, PayU |
| `/api/razorpay/config` | `GET` | Public (Key ID only) | Returns public Razorpay Key ID & mode |
| `/api/razorpay/test-connection` | `POST` | Platform Admin Bearer | Tests Razorpay API connectivity |
| `/api/create-order`, `/api/razorpay/create-order` | `POST` | Customer or Admin Bearer | Creates Razorpay order server-side |
| `/api/verify-payment`, `/api/razorpay/verify-payment` | `POST` | Customer or Admin Bearer | Verifies Razorpay HMAC-SHA256 payment signature |
| `/api/razorpay/order-status` | `GET` | Customer or Admin Bearer | Fetches live payment status from Razorpay |
| `/api/razorpay/webhook` | `POST` | Razorpay Webhook Signature | Verifies `X-Razorpay-Signature` webhook events |
| `/api/notification-status` | `GET` | Public (provider booleans only) | Reports configured Email & WhatsApp channels |
| `/api/notify-store-manager` | `POST` | Customer or Admin Bearer | Dispatches Email & WhatsApp order alerts (Customer + Store Manager) |
| `/api/sync-google-sheet` | `POST` | Admin or Store Manager Bearer | Exports formula-safe store-scoped Orders CSV (`orders_export`) |
| `/api/hero-slides-config` | `GET`, `POST` | `GET` public / `POST` Platform Admin | Persists hero slides to `admin_config` (via `service_role`) & local fallback |
| `/api/checkout-fees-config` | `GET`, `POST` | `GET` public / `POST` Platform Admin | Persists platform checkout fees to `admin_config` & local fallback |
| `/api/payment-providers-config` | `GET`, `POST` | `GET` public / `POST` Platform Admin | Persists enabled gateways to `admin_config` & local fallback |
| `/api/society-photos` | `GET`, `POST`, `DELETE` | `GET` public / `POST`,`DELETE` Admin | Manages society program photos & short videos |

---

## 2. Prerequisites

| Requirement | Minimum Version / Tier | Purpose |
|---|---|---|
| **Node.js** | 20+ (LTS) | Local dev server, TypeScript, and Vite production build |
| **npm** | 9+ | Dependency management |
| **Supabase CLI** | Latest (`npm i -g supabase`) | Applying SQL migrations and deploying Edge Functions |
| **Supabase Project** | Free or Pro | PostgreSQL 15, Auth, `marketing-assets` Storage, 3 Edge Functions |
| **Firebase Project** | Spark (Free) or Blaze | Google / Gmail customer sign-in |
| **Payment Gateway** | At least 1 of Razorpay, Cashfree, Stripe, PhonePe, PayU | Live verified online payments |
| **Messaging Provider** | Optional (Recommended) | Automatic Customer & Store Manager Email (Resend/Brevo/HTTPS Webhook) and WhatsApp (Meta Cloud API/Twilio/HTTPS Webhook) |

---

## 3. Quick Local Setup

```bash
# 1. Clone and enter the project directory
git clone <your-repo-url>
cd farmlykart

# 2. Install all dependencies
npm install

# 3. Create your local environment file
cp .env.example .env

# 4. Edit .env with your Supabase, Firebase, Payment, and Notification keys
#    (See Section 4 below for every variable)

# 5. Start the development server (listens on http://0.0.0.0:3000)
npm run dev
```

Open **`http://localhost:3000`** for the customer storefront and **`http://localhost:3000/admin/login`** for the Admin / Store Manager portal.

### NPM Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Starts Vite dev server + built-in `/api/*` backend middleware on port `3000` |
| `npm run build` | Builds optimized static production bundle into `dist/` |
| `npm run preview` | Serves `dist/` locally on port `3000` with `/api/*` routes |
| `npm run typecheck` | Runs strict TypeScript check (`tsc --noEmit -p tsconfig.app.json`) |
| `npm run lint` | Runs ESLint across the entire repository |

---

## 4. Complete Environment Variables & Secrets Reference

Copy `.env.example` to `.env` for local runs, and configure server secrets in your hosting provider + Supabase Secrets Manager for production.

### A. Public Client Variables (`VITE_*` — safe for browser bundle)

| Variable | Required | Example / Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | Yes | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Yes | Supabase project `anon` public key |
| `VITE_PAYMENT_FUNCTION_NAME` | No | Defaults to `checkout-payment` |
| `VITE_PAYMENT_FUNCTION_URL` | No | Optional override URL if hosting payment function externally |
| `VITE_RAZORPAY_KEY_ID` | Optional | Public Key ID (`rzp_test_...` or `rzp_live_...`) — **never** put Key Secret here |
| `VITE_API_PROXY_URL` | Optional | Cloudflare Worker proxy URL (if enabled) |
| `VITE_PROXY_SECRET` | Optional | Shared proxy header value sent via `X-Proxy-Secret` |

### B. Server-Side Secrets (NEVER prefix with `VITE_`)

| Variable | Required | Used By | Purpose |
|---|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | **Yes** | Server & Edge Functions | Authoritative DB reads/writes for `checkout-payment`, admin auth, and `admin_config` persistence |
| `ADMIN_PASSWORD` | **Yes (Prod)** | Server | Master Platform Admin password (overrides DB default) |
| `ADMIN_SESSION_SECRET` | **Yes (Prod)** | Server & Edge Functions | HMAC-SHA256 signing key for Admin Bearer tokens (set identical value in Node server & Supabase Edge Function secrets!) |
| `ADMIN_SYNC_SECRET` | Recommended | `sync-google-sheet` | Shared secret for automated `X-Admin-Secret` sheet sync calls |
| `ADMIN_NOTIFY_SECRET` | Recommended | `notify-store-manager` | Shared secret for automated `X-Admin-Secret` notification calls |
| `ALLOWED_ORIGINS` | **Yes (Prod)** | Edge Functions & Worker | Comma-separated exact origins, e.g. `https://farmlykart.com,https://www.farmlykart.com` |
| `FIREBASE_WEB_API_KEY` | **Yes (Google Sign-In)** | `checkout-payment` | Verifies Firebase Google/Gmail ID tokens server-side |
| `FIREBASE_PROJECT_ID` | **Yes (Google Sign-In)** | `checkout-payment` | Validates token issuer & audience |
| `PUBLIC_APP_URL` / `APP_URL` | Recommended | `checkout-payment` | Base URL embedded in automatic Customer tracking links (`https://yourdomain.com/track/<id>`) and Store Manager order links |

### C. Payment Gateway Secrets (Server-Side Only)

| Gateway | Environment Variables |
|---|---|
| **Razorpay** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| **Cashfree** | `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV` (`sandbox` or `production`), `CASHFREE_WEBHOOK_SECRET` |
| **Stripe** | `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |
| **PhonePe** | `PHONEPE_MERCHANT_ID`, `PHONEPE_SALT_KEY`, `PHONEPE_SALT_INDEX` (default `1`), `PHONEPE_ENV` (`sandbox` or `production`) |
| **PayU India** | `PAYU_MERCHANT_KEY`, `PAYU_MERCHANT_SALT`, `PAYU_ENV` (`test` or `live`) |

### D. Automatic Email & WhatsApp Notification Secrets (Server-Side Only)

| Channel | Provider Option | Variables |
|---|---|---|
| **Email** | Resend (Recommended) | `RESEND_API_KEY`, `EMAIL_FROM` (e.g. `FarmlyKart <orders@yourdomain.com>`) |
| **Email** | Brevo (Sendinblue) | `BREVO_API_KEY`, `EMAIL_FROM` |
| **Email** | Custom HTTPS Webhook | `EMAIL_WEBHOOK_URL` (must be public `https://`) |
| **WhatsApp** | Meta WhatsApp Cloud API | `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` |
| **WhatsApp** | Twilio WhatsApp | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` (e.g. `whatsapp:+14155238886`) |
| **WhatsApp** | Custom HTTPS Webhook | `WHATSAPP_WEBHOOK_URL` (must be public `https://`) |

---

## 5. Supabase Database, Storage & All 15 Migrations

### 5.1 Link & Push All 15 Migrations

```bash
supabase login
supabase link --project-ref <your-supabase-project-ref>
supabase db push
```

Or run the files in `supabase/migrations/` in exact chronological order via **Supabase Dashboard → SQL Editor**:

| # | Migration File | Purpose |
|---|---|---|
| 01 | `20261009181454_001_farmlykart_schema.sql` | Core tables (`stores`, `products`, `customers`, `orders`, `order_items`, `wishlist`) & base RLS |
| 02 | `20261010080205_002_add_google_sheet_id.sql` | Adds `google_sheet_id` on `stores` |
| 03 | `20261010081905_003_add_password_auth.sql` | Adds `store_password` on `stores` and `admin_config` table |
| 04 | `20261010145346_004_add_delivery_preferences.sql.sql` | Delivery/pickup toggles and `min_order_value` on `stores` |
| 05 | `20261011125353_005_add_storefront_sharing_fields.sql` | WhatsApp number, business hours, delivery radius, `store_banners` |
| 06 | `20261012180003_20261012090000_add_marketing_assets_storage.sql` | Creates public `marketing-assets` Storage bucket |
| 07 | `20261012182205_20261012193000_add_store_email.sql` | Adds `store_email` on `stores` for manager alerts |
| 08 | `20261013041352_20261013100000_add_processing_units_bulk_sales_videos.sql` | Processing units, bulk pricing tiers, `store_videos` |
| 09 | `20261020000000_add_delivery_partner_and_store_columns.sql` | Logistics partner config & live tracking columns on `orders` |
| 10 | `20261201000000_add_razorpay_payment_columns.sql` | Gateway order ID, payment ID, and verified signature columns |
| 11 | `20261202000000_add_hero_slides_config_column.sql` | `hero_slides_config` JSONB column on `admin_config` |
| 12 | `20261203000000_add_checkout_fees_columns.sql` | `checkout_fees_config` on `admin_config` + itemized fee columns on `orders` |
| 13 | `20261204000000_add_payment_providers_config.sql` | `payment_providers_config` JSONB column on `admin_config` |
| 14 | `20261206000000_customer_auth_and_payment_function_rls.sql` | Customer ownership columns (`user_id`, `customer_email`, `auth_provider`, `external_user_id`) & locks order creation/mutation to server `service_role` |
| 15 | `20261206100000_security_hardening_rls.sql` | Drops open `admin_config` write policies and revokes public `SELECT` on `admin_password` and `store_password` |

### 5.2 Verify `marketing-assets` Storage Bucket
In **Supabase Dashboard → Storage → `marketing-assets`**:
- **Public bucket**: Enabled
- **Allowed MIME types**: `image/jpeg`, `image/png`, `image/webp`, `video/mp4`, `video/webm`
- **File size limit**: `50 MB`

---

## 6. Customer Authentication (Google / Gmail & Email OTP)

Customers sign in before placing orders (`/checkout`) or tracking shipments (`/track`, `/track/:id`).

### 6.1 Google / Gmail Sign-In (Firebase Auth)
1. Open **Firebase Console → Project Settings → Your apps (Web)** and update `firebase-applet-config.json` with your `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, and `appId`.
2. Go to **Firebase Console → Authentication → Sign-in method** → enable **Google**.
3. Go to **Authentication → Settings → Authorized domains** → add `localhost` and your exact production domain(s).
4. Set `FIREBASE_WEB_API_KEY` and `FIREBASE_PROJECT_ID` in both your server `.env` and Supabase Edge Function secrets so `checkout-payment` verifies every Google ID token cryptographically.

### 6.2 Email + Password & Email OTP Sign-In (Supabase Auth)
1. Go to **Supabase Dashboard → Authentication → Providers → Email** → enable **Email**.
2. Go to **Authentication → URL Configuration**:
   - **Site URL**: `https://yourdomain.com`
   - **Redirect URLs**: `http://localhost:3000/**`, `https://yourdomain.com/**`

---

## 7. Deploying All 3 Supabase Edge Functions

```bash
# Deploy all 3 Edge Functions
supabase functions deploy checkout-payment
supabase functions deploy notify-store-manager
supabase functions deploy sync-google-sheet
```

Set all required production secrets on Supabase (note: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase):

```bash
supabase secrets set \
  ALLOWED_ORIGINS="https://yourdomain.com,https://www.yourdomain.com" \
  PUBLIC_APP_URL="https://yourdomain.com" \
  ADMIN_SESSION_SECRET="<same-strong-random-hex-as-web-server>" \
  ADMIN_SYNC_SECRET="<strong-random-secret>" \
  ADMIN_NOTIFY_SECRET="<strong-random-secret>" \
  FIREBASE_WEB_API_KEY="<firebase-web-api-key>" \
  FIREBASE_PROJECT_ID="<firebase-project-id>" \
  RAZORPAY_KEY_ID="<rzp_live_...>" \
  RAZORPAY_KEY_SECRET="<rzp_secret>" \
  RESEND_API_KEY="<re_...>" \
  EMAIL_FROM="FarmlyKart <orders@yourdomain.com>" \
  WHATSAPP_CLOUD_TOKEN="<meta-permanent-token>" \
  WHATSAPP_PHONE_NUMBER_ID="<meta-phone-number-id>"
```

> Add secrets for any additional payment gateways you enable (`CASHFREE_*`, `STRIPE_*`, `PHONEPE_*`, `PAYU_*`).

---

## 8. Payment Gateways & Server-Side Checkout Flow

All checkouts follow a zero-trust, server-authoritative flow:

1. Signed-in customer submits cart & delivery details on `/checkout`.
2. Frontend calls `checkout-payment` (`action: 'initiate'`) with the customer's Bearer token (Google Firebase ID token or Supabase JWT).
3. Server verifies the token, reads authoritative product prices, store delivery slabs, and platform fees directly from PostgreSQL, creates the payment order with the selected gateway, and returns a signed `checkoutToken` + gateway payload.
4. Customer completes payment in the gateway UI (Razorpay modal, Cashfree Drop-in, Stripe Checkout, PhonePe PG, or PayU Hosted Checkout).
5. Frontend calls `checkout-payment` (`action: 'verify'`) with gateway payment confirmation + `checkoutToken`.
6. Server verifies the gateway cryptographic signature/status, inserts the order & line items into PostgreSQL via `service_role` (bound to the signed-in customer), generates a 4-digit Delivery OTP, and **automatically dispatches Email & WhatsApp notifications to both the Customer and the Store Manager**.

### Gateway Webhook URLs (Optional Extra Resilience)
Configure in your payment provider dashboard if you want asynchronous webhook reconciliation:
- **Razorpay**: `https://yourdomain.com/api/razorpay/webhook`
- **Cashfree**: `https://yourdomain.com/api/payments/webhook/cashfree`
- **Stripe**: `https://yourdomain.com/api/payments/webhook/stripe`
- **PhonePe**: `https://yourdomain.com/api/payments/webhook/phonepe`
- **PayU**: `https://yourdomain.com/api/payments/webhook/payu`

Enable/disable gateways and test live server credentials anytime in **Admin → Payments**.

---

## 9. Automatic Customer & Store Manager Email / WhatsApp Notifications

Immediately after `checkout-payment` (`action: 'verify'`) confirms payment and saves the order, the server automatically sends notifications to **both parties**:

1. **Customer Receipt (Email & WhatsApp)**:
   - Confirmed Order Number & verified Payment Reference
   - Itemized product summary, delivery/convenience fees, and total paid
   - 4-digit **Delivery Handover OTP**
   - Direct live shipment tracking link (`/track/<order-id>`)
2. **Store Manager Packing Alert (Email & WhatsApp)**:
   - Order Number, customer contact & delivery address/slot
   - Itemized packing list & verified payment status
   - 4-digit Delivery OTP for rider handover verification
   - Direct link to the Admin Orders view

### Provider Configuration
- **Email**: Configure `RESEND_API_KEY` + `EMAIL_FROM`, or `BREVO_API_KEY` + `EMAIL_FROM`, or `EMAIL_WEBHOOK_URL` (`https://` only).
- **WhatsApp**: Configure Meta Cloud API (`WHATSAPP_CLOUD_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`), or Twilio (`TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` + `TWILIO_WHATSAPP_FROM`), or `WHATSAPP_WEBHOOK_URL` (`https://` only).
- **Per-Store Toggles**: Control store alerts under **Admin → Stores → Edit Store** (`notify_email_on_payment`, `notify_whatsapp_on_payment`) and verify live delivery using **Send Test Payment Alert**.

---

## 10. Admin & Store Manager Authentication & Security

1. Navigate to **`/admin/login`**.
2. **Platform Admin**: Verified server-side via `POST /api/admin/auth` against `ADMIN_PASSWORD` (recommended in production) or `admin_config.admin_password` (salted `scrypt` hash). On a fresh preview instance with no password set, the UI provides a guided **First-Time Admin Setup** flow.
3. **Store Manager**: Scoped strictly to their assigned store; verified server-side against `stores.store_password`.
4. **In-Memory Tokens**: Signed HMAC-SHA256 Bearer tokens live strictly in browser memory (`src/lib/adminSession.ts`) and are cleared on sign-out or full reload.
5. **Password Rotation**: Rotate Platform Admin passwords anytime via **Admin Dashboard → Admin Security** (`POST /api/admin/update-password`).

---

## 11. Customizable Delivery Pricing Slabs & Checkout Fees

- **Store-Level Delivery Slabs**: Configure in **Admin → Stores → Edit Store → Delivery Charges & Pricing Slabs**:
  - `flat_threshold`: Flat delivery charge waived above `free_delivery_above`
  - `cart_tiered`: Custom cart value ranges (supports open-ended upper slabs)
  - `product_based`: Per-product delivery rules configured in **Admin → Products** (including bulk apply)
  - `combined`: Cart tier + per-product rules with optional free-delivery item waiver
- **Platform-Level Checkout Fees**: Configure in **Admin → Payments → Checkout Fee Rules** (persisted via server `service_role` to `admin_config.checkout_fees_config`).

---

## 12. Products, Hero Banners, Society Media & Google Sheets Sync

- **Hero Banner Slides**: Managed under **Admin → Banners → Hero Banner Slides** (persisted server-side to `admin_config.hero_slides_config`).
- **Society Program Photos & Short Videos**: Upload photos or short videos (MP4/WebM ≤ 60s, ≤ 50 MB) to `marketing-assets`, or link YouTube / Shorts / Vimeo URLs.
- **Google Sheets Catalog Sync & Orders Export**:
  - Publish your Google Sheet via **File → Share → Publish to web → CSV**, and save the Sheet ID in **Admin → Stores → Edit Store → Google Sheet ID**.
  - `sync-google-sheet` enforces strict `https://docs.google.com/spreadsheets/d/...` URL validation (blocking internal/SSRF targets) and neutralizes spreadsheet formula characters (`=`, `+`, `-`, `@`) on all exported order CSVs.
  - See [`docs/GOOGLE_SHEET_REFERENCE.md`](./GOOGLE_SHEET_REFERENCE.md) for exact column headers and Apps Script templates.

---

## 13. Logistics Partners, Authenticated Tracking & Delivery OTP

- **Supported Logistics Providers**: Kisan Cooperative Fleet, Losung360 ShipMaxx, Shadowfax Quick, Porter Enterprise, Dunzo Hyperlocal, Borzo (WeFast), Shiprocket Local, and Delhivery.
- **Authenticated Order Tracking (`/track`)**:
  - Signed-in customers automatically load their own order history via `checkout-payment` (`action: 'list_orders'`).
  - Looking up an order placed under another account requires 10-digit registered mobile verification (`action: 'track_order'`).
- **Delivery OTP Handover**: Every confirmed order receives a 4-digit Delivery OTP shown on the customer's receipt and tracking page; store managers or riders verify this OTP before marking an order `delivered`.

---

## 14. Optional Cloudflare Worker Reverse Proxy

If you want edge rate-limiting and origin filtering in front of your Supabase Edge Functions:

```bash
npm install -g wrangler
wrangler login
cd cloudflare-worker

wrangler secret put PROXY_SECRET
wrangler secret put SUPABASE_URL
wrangler secret put SUPABASE_ANON_KEY
wrangler secret put ALLOWED_ORIGINS

wrangler deploy
```

Set `VITE_API_PROXY_URL` and `VITE_PROXY_SECRET` in `.env`. The frontend transmits `VITE_PROXY_SECRET` strictly in the `X-Proxy-Secret` header (never in query parameters) and forwards caller `Authorization` Bearer tokens intact.

---

## 15. Production Deployment (Vercel / Docker / Cloud Run / Nginx)

### Option A: Vercel (Recommended for Frontend + Supabase Edge Functions)
1. Push repository to GitHub and import into Vercel (`vercel.json` already configures SPA rewrites, `Strict-Transport-Security`, and `Content-Security-Policy`).
2. Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_PAYMENT_FUNCTION_NAME=checkout-payment`, and optional `VITE_RAZORPAY_KEY_ID` in Vercel Project Settings → Environment Variables.
3. Ensure all 3 Supabase Edge Functions are deployed and configured with your production secrets (Section 7).

### Option B: Docker / Google Cloud Run (`Dockerfile` + `nginx.conf`)
```bash
docker build \
  --build-arg VITE_SUPABASE_URL="https://<project-ref>.supabase.co" \
  --build-arg VITE_SUPABASE_ANON_KEY="<anon-key>" \
  -t farmlykart:latest .

docker run -p 8080:80 farmlykart:latest
```
`nginx.conf` already includes `server_tokens off`, HSTS, CSP, `X-Frame-Options`, `X-Content-Type-Options`, gzip compression, immutable asset caching, and SPA fallback.

For detailed cloud deployment instructions, also see [`DEPLOYMENT_GUIDE.md`](../DEPLOYMENT_GUIDE.md).

---

## 16. Automated Verification & Smoke-Test Suite

Run these checks before every deployment to confirm zero TypeScript, lint, build, or access-control regressions:

```bash
# 1. Static analysis & production bundle verification
npm run typecheck
npm run lint
npm run build

# 2. Dependency vulnerability scan (production dependencies)
npm audit --omit=dev

# 3. Live endpoint security & health check (while `npm run dev` or `npm run preview` is running on port 3000)
curl -i http://127.0.0.1:3000/api/notification-status
curl -i http://127.0.0.1:3000/api/payments/providers
# All protected endpoints MUST return HTTP 401 without credentials:
curl -s -o /dev/null -w "checkout-payment: %{http_code}\n" -X POST http://127.0.0.1:3000/api/checkout-payment -H "Content-Type: application/json" -d '{}'
curl -s -o /dev/null -w "razorpay/test: %{http_code}\n" -X POST http://127.0.0.1:3000/api/razorpay/test-connection -H "Content-Type: application/json" -d '{}'
curl -s -o /dev/null -w "notify-manager: %{http_code}\n" -X POST http://127.0.0.1:3000/api/notify-store-manager -H "Content-Type: application/json" -d '{}'
curl -s -o /dev/null -w "sync-sheet: %{http_code}\n" -X POST http://127.0.0.1:3000/api/sync-google-sheet -H "Content-Type: application/json" -d '{}'
```

---

## 17. Production Go-Live Checklist & Troubleshooting

### Go-Live Checklist
- [ ] All **15 Supabase SQL migrations** applied (confirming migrations `20261206000000` and `20261206100000` are active)
- [ ] Public `marketing-assets` Storage bucket verified (50 MB max size)
- [ ] Strong `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` set (identical `ADMIN_SESSION_SECRET` in server & Edge Functions)
- [ ] Unique, strong `store_password` set for every Store Manager
- [ ] All **3 Edge Functions** deployed (`checkout-payment`, `notify-store-manager`, `sync-google-sheet`) with `ALLOWED_ORIGINS`, `PUBLIC_APP_URL`, `FIREBASE_WEB_API_KEY`, `FIREBASE_PROJECT_ID`, `ADMIN_SYNC_SECRET`, and `ADMIN_NOTIFY_SECRET`
- [ ] Production domain added to Firebase **Authorized domains** & Supabase **Redirect URLs**
- [ ] Live payment gateway keys configured & tested via **Admin → Payments → Test Connection**
- [ ] Email & WhatsApp notification secrets configured & tested via **Admin → Stores → Send Test Payment Alert**
- [ ] `npm run typecheck`, `npm run lint`, and `npm run build` all pass with 0 errors

### Troubleshooting

| Symptom | Cause & Fix |
|---|---|
| **Dev server fails to bind port 3000** | Stop any conflicting process using port 3000 and run `npm run dev` (bound to `0.0.0.0:3000`). |
| **Google / Gmail popup closes with `auth/unauthorized-domain`** | Add your exact domain to **Firebase Console → Authentication → Settings → Authorized domains**. |
| **Checkout or Tracking returns `401 Unauthorized` on Edge Function** | Set `FIREBASE_WEB_API_KEY` and `FIREBASE_PROJECT_ID` via `supabase secrets set` and redeploy `checkout-payment`. |
| **Admin save returns `401` after page reload** | Admin tokens are kept strictly in memory for security; sign in again at `/admin/login`. |
| **Admin panel settings don't persist in Supabase** | Ensure `SUPABASE_SERVICE_ROLE_KEY` is set on the server so `/api/hero-slides-config`, `/api/checkout-fees-config`, and `/api/payment-providers-config` can write to `admin_config` under hardened RLS. |
| **Email / WhatsApp shows "Logged" instead of "Sent"** | Set server-side messaging keys (`RESEND_API_KEY`, `WHATSAPP_CLOUD_TOKEN`, etc.) without a `VITE_` prefix and restart the server / redeploy Edge Functions. |
| **Google Sheet sync fails** | Confirm the sheet is **Published to web as CSV** on `docs.google.com` and only the Sheet ID or official `docs.google.com/spreadsheets/d/...` URL is configured. |
