# FarmlyKart Production Deployment & Security Guide

FarmlyKart (operated by **NOAH AGRI**) is a multi-store agricultural e-commerce platform built for Primary Agricultural Credit Societies (PACS), Farmer Producer Organizations (FPOs), and local agricultural cooperative stores.

This guide covers deploying FarmlyKart to production with Supabase PostgreSQL, Firebase Google Authentication, server-side payment gateways, Edge Functions, security hardening, and Indian statutory compliance.

---

## Table of Contents
1. [Architecture Overview](#1-architecture-overview)
2. [Prerequisites](#2-prerequisites)
3. [Step 1: Database Setup & All 15 Migrations (Supabase)](#3-step-1-database-setup--all-15-migrations-supabase)
4. [Step 2: Deploy All 3 Supabase Edge Functions & Secrets](#4-step-2-deploy-all-3-supabase-edge-functions--secrets)
5. [Step 3: Environment Variables](#5-step-3-environment-variables)
6. [Step 4: Frontend Hosting & Deployment Options](#6-step-4-frontend-hosting--deployment-options)
   - [Option A: Vercel (Recommended)](#option-a-vercel-recommended)
   - [Option B: Cloudflare Pages & Hardened Reverse Proxy Worker](#option-b-cloudflare-pages--hardened-reverse-proxy-worker)
   - [Option C: Docker & Google Cloud Run / AWS ECS](#option-c-docker--google-cloud-run--aws-ecs)
7. [Step 5: Security Architecture & Controls](#7-step-5-security-architecture--controls)
8. [Step 6: Statutory Legal & Regulatory Compliance (India)](#8-step-6-statutory-legal--regulatory-compliance-india)
9. [Step 7: Post-Deployment Verification Checklist](#9-step-7-post-deployment-verification-checklist)

---

## 1. Architecture Overview

```
                    ┌──────────────────────────────────────────┐
                    │   Shopper & Admin SPA (Vite + React 18)  │
                    │  Google/Gmail Login + Email Auth + RBAC  │
                    └────────────────────┬─────────────────────┘
                                         │
          ┌──────────────────────────────┼──────────────────────────────┐
          │                              │                              │
          ▼                              ▼                              ▼
┌──────────────────────┐    ┌──────────────────────────┐    ┌──────────────────────┐
│ Supabase Edge Fns    │    │   Supabase PostgreSQL    │    │  Payment Gateways &  │
│ • checkout-payment   │───►│   • Strict RLS Policies  │    │  Logistics Partners  │
│ • notify-store-mgr   │    │   • Column-Level Grants  │    │  • Razorpay/Cashfree │
│ • sync-google-sheet  │    │   • marketing-assets     │    │  • Stripe/PhonePe    │
└──────────────────────┘    └──────────────────────────┘    │  • Shadowfax/Porter  │
                                                            └──────────────────────┘
```

- **Frontend Application**: React 18 SPA, Vite, TypeScript, Tailwind CSS v4, React Router DOM.
- **Customer Authentication**: Google / Gmail sign-in (Firebase Auth) and Email + Password / Email OTP (Supabase Auth), required for Checkout and Shipment Tracking.
- **Server-Side Payment Function (`checkout-payment`)**: Verifies customer tokens (Firebase ID token or Supabase JWT), recalculates authoritative prices and checkout fees from database records, initiates payment orders, verifies gateway signatures/statuses, and writes `customers`, `orders`, and `order_items` using `service_role`.
- **Admin & Store Manager Auth**: Verified server-side via `POST /api/admin/auth`, returning short-lived HMAC-SHA256 signed Bearer tokens kept strictly in memory.

---

## 2. Prerequisites

| Tool / Service | Version / Tier | Purpose |
|---|---|---|
| **Node.js** | 20+ (LTS) | Build & runtime |
| **npm** | 9+ | Dependency management |
| **Supabase** | Free or Pro | PostgreSQL 15, Auth, Storage, Edge Functions |
| **Firebase** | Spark / Blaze | Google / Gmail customer authentication |
| **Payment Gateway** | Razorpay / Cashfree / Stripe / PhonePe / PayU | Live or sandbox online payments |
| **Hosting** | Vercel / Cloudflare / Docker + Cloud Run | Production SPA hosting |

---

## 3. Step 1: Database Setup & All 15 Migrations (Supabase)

1. Create a Supabase project in your nearest region (e.g., `ap-south-1` Mumbai).
2. Run all **15 SQL migrations** inside `supabase/migrations/` in chronological order via **Supabase CLI (`supabase db push`)** or **SQL Editor**:
   - `20261009181454_001_farmlykart_schema.sql` — Core tables (`stores`, `products`, `customers`, `orders`, `order_items`, `wishlist`)
   - `20261010080205_002_add_google_sheet_id.sql` — Google Sheet ID linking
   - `20261010081905_003_add_password_auth.sql` — `store_password` and `admin_config`
   - `20261010145346_004_add_delivery_preferences.sql.sql` — Delivery toggles & min order value
   - `20261011125353_005_add_storefront_sharing_fields.sql` — WhatsApp, business hours, `store_banners`
   - `20261012180003_20261012090000_add_marketing_assets_storage.sql` — `marketing-assets` storage bucket
   - `20261012182205_20261012193000_add_store_email.sql` — `store_email` column
   - `20261013041352_20261013100000_add_processing_units_bulk_sales_videos.sql` — Bulk pricing, processing units, videos
   - `20261020000000_add_delivery_partner_and_store_columns.sql` — Hyperlocal carrier tracking columns
   - `20261201000000_add_razorpay_payment_columns.sql` — Gateway order/payment/signature columns
   - `20261202000000_add_hero_slides_config_column.sql` — Storefront hero carousel config
   - `20261203000000_add_checkout_fees_columns.sql` — Checkout fee rules & breakdown columns
   - `20261204000000_add_payment_providers_config.sql` — Multi-provider gateway enablement config
   - `20261206000000_customer_auth_and_payment_function_rls.sql` — Customer auth ownership columns (`user_id`, `customer_email`, `auth_provider`, `external_user_id`) and payment-function-only order writes
   - `20261206100000_security_hardening_rls.sql` — Drops public write policies on `admin_config` and revokes public `SELECT` access on `admin_config.admin_password` and `stores.store_password`

3. Configure **Supabase Auth → URL Configuration**:
   - Add your production domain to **Site URL** and **Redirect URLs** (e.g., `https://yourdomain.com/**`).
4. Configure **Firebase Console → Authentication → Settings → Authorized domains**:
   - Add your production domain so Google / Gmail sign-in popups work seamlessly.

---

## 4. Step 2: Deploy All 3 Supabase Edge Functions & Secrets

Deploy all three functions using the Supabase CLI (config is pre-set in `supabase/config.toml`):

```bash
supabase login
supabase link --project-ref <your-project-ref>

supabase functions deploy checkout-payment
supabase functions deploy notify-store-manager
supabase functions deploy sync-google-sheet
```

Set required server-side secrets on Supabase:

```bash
# Required for CORS restriction & Google/Gmail token verification
supabase secrets set \
  ALLOWED_ORIGINS="https://yourdomain.com,https://www.yourdomain.com" \
  FIREBASE_WEB_API_KEY="<firebase-web-api-key>" \
  FIREBASE_PROJECT_ID="<firebase-project-id>" \
  ADMIN_SYNC_SECRET="<long-random-secret>" \
  ADMIN_NOTIFY_SECRET="<long-random-secret>"

# Payment Gateway Secrets (configure whichever gateways you enable)
supabase secrets set \
  RAZORPAY_KEY_ID="rzp_live_..." \
  RAZORPAY_KEY_SECRET="..." \
  RAZORPAY_WEBHOOK_SECRET="..."

# Optional Email & WhatsApp Store Manager Alert Secrets
supabase secrets set \
  RESEND_API_KEY="re_..." \
  EMAIL_FROM="FarmlyKart Orders <orders@yourdomain.com>" \
  WHATSAPP_CLOUD_TOKEN="..." \
  WHATSAPP_PHONE_NUMBER_ID="..."
```

> Note: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are automatically injected into Supabase Edge Functions by Supabase.

---

## 5. Step 3: Environment Variables

Configure public frontend variables (only `VITE_*` variables are embedded in the browser bundle) and server-side secrets (when running a Node/Vite server or preview host):

```env
# Public Frontend Variables (safe for browser bundle)
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
VITE_PAYMENT_FUNCTION_NAME=checkout-payment
VITE_RAZORPAY_KEY_ID=rzp_live_...

# Optional Cloudflare Worker Reverse Proxy
VITE_API_PROXY_URL=https://your-proxy.workers.dev
VITE_PROXY_SECRET=your-proxy-secret

# Server-Side Only (NEVER prefix with VITE_)
SUPABASE_SERVICE_ROLE_KEY=...
ADMIN_PASSWORD=<strong-production-admin-password>
ADMIN_SESSION_SECRET=<random-64-char-hex-secret>
FIREBASE_WEB_API_KEY=...
FIREBASE_PROJECT_ID=...
RAZORPAY_KEY_ID=rzp_live_...
RAZORPAY_KEY_SECRET=...
```

See [`.env.example`](./.env.example) for the complete list of supported payment gateways (Cashfree, Stripe, PhonePe, PayU) and notification channels.

---

## 6. Step 4: Frontend Hosting & Deployment Options

### Option A: Vercel (Recommended)
1. Push the repository to GitHub and import into [Vercel](https://vercel.com) using the **Vite** preset.
2. Add the public `VITE_*` environment variables in Vercel Project Settings.
3. Deploy all 3 Supabase Edge Functions (Step 2) so checkout, tracking, notifications, and sheet sync run serverlessly.
4. [`vercel.json`](./vercel.json) automatically configures SPA rewrites and strict HTTP security headers (`HSTS`, `CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`).

### Option B: Cloudflare Pages & Hardened Reverse Proxy Worker
1. Deploy the static SPA on Cloudflare Pages (`npm run build`, output directory `dist`).
2. Deploy [`cloudflare-worker/worker.js`](./cloudflare-worker/worker.js) via Wrangler:
   ```bash
   cd cloudflare-worker
   wrangler secret put SUPABASE_URL
   wrangler secret put SUPABASE_ANON_KEY
   wrangler secret put PROXY_SECRET
   wrangler secret put ALLOWED_ORIGINS   # e.g. https://yourdomain.com
   wrangler deploy
   ```
3. The worker enforces exact origin validation, header-only constant-time `X-Proxy-Secret` checks, per-IP rate limiting, and an explicit Edge Function allowlist (`checkout-payment`, `notify-store-manager`, `sync-google-sheet`), while preserving caller `Authorization` and `X-Auth-Provider` headers.

### Option C: Docker & Google Cloud Run / AWS ECS
Build and run the multi-stage Nginx container (passes only public `VITE_*` build arguments; never pass secret keys into `docker build`):

```bash
docker build \
  --build-arg VITE_SUPABASE_URL="https://your-project.supabase.co" \
  --build-arg VITE_SUPABASE_ANON_KEY="your-anon-key" \
  --build-arg VITE_PAYMENT_FUNCTION_NAME="checkout-payment" \
  -t farmlykart:latest .

docker run -p 3000:3000 farmlykart:latest
```

[`nginx.conf`](./nginx.conf) disables Nginx version banners (`server_tokens off`) and sends `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy` on all responses.

---

## 7. Step 5: Security Architecture & Controls

1. **Zero Direct Browser Order Writes**: Migration `20261206000000` blocks direct `anon`/`authenticated` writes to `orders`, `order_items`, and `customers`. All order creation and payment verification happen exclusively inside `checkout-payment`.
2. **Server-Side Pricing & Cryptographic Payment Verification**: Cart totals, delivery slabs, and checkout fees are recalculated on the server from live database rows. Razorpay HMAC-SHA256 signatures and gateway statuses (Cashfree, Stripe, PhonePe, PayU) are verified server-side before an order is confirmed.
3. **Protected Admin & Store Manager Credentials**:
   - Migration `20261206100000` revokes public `SELECT`/`UPDATE` on `admin_config.admin_password` and `stores.store_password`.
   - Admin sessions are signed server-side (`HMAC-SHA256`) and held strictly in memory (never persisted in `localStorage`).
   - All privileged `/api/*` admin mutation routes require a valid signed admin Bearer token.
   - Passwords updated via Admin Security are salted and hashed with Node `crypto.scrypt` and compared in constant time.
4. **Hardened Edge Functions**:
   - `sync-google-sheet` requires a valid authenticated caller or `X-Admin-Secret`, restricts CSV fetches strictly to `https://docs.google.com/spreadsheets/d/...`, and sanitizes exported CSV cells against spreadsheet formula injection.
   - `notify-store-manager` requires an authenticated caller (Admin, Customer, or `X-Admin-Secret`) and restricts custom webhooks strictly to public HTTPS endpoints.
5. **Account-Scoped Shipment Tracking**: `/track` requires customer sign-in (Google / Gmail or Email). Signed-in users automatically view their own shipments; looking up an order placed under a different account requires verifying the 10-digit registered phone number.

---

## 8. Step 6: Statutory Legal & Regulatory Compliance (India)

Operated by **NOAH AGRI** (`info@noahexim.com`).

- **Consumer Protection (E-Commerce) Rules, 2020**: Grievance redressal contact (`info@noahexim.com`), seller identity transparency, and clear cancellation/return policies published at `/compliance` and `/returns`.
- **Legal Metrology (Packaged Commodities) Rules, 2011**: Metric units (`kg`, `g`, `L`, `ml`), MRP, selling price, and unit rates displayed clearly on catalog cards.
- **Digital Personal Data Protection Act, 2023 (DPDP Act)**: Privacy Policy (`/privacy`) and Data Protection Policy (`/data-policy`) outlining data collection scope, consent, and erasure requests.

---

## 9. Step 7: Post-Deployment Verification Checklist

- [ ] All **15 SQL migrations** applied cleanly (including `20261206000000` and `20261206100000`)
- [ ] `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` set to strong random production values (default `admin123` rotated)
- [ ] Unique, strong `store_password` configured for every store manager
- [ ] All **3 Edge Functions** deployed (`checkout-payment`, `notify-store-manager`, `sync-google-sheet`) with `ALLOWED_ORIGINS`, `FIREBASE_WEB_API_KEY`, `FIREBASE_PROJECT_ID`, and gateway secrets configured
- [ ] Production domain added to **Firebase Authorized Domains** (for Google / Gmail sign-in) and **Supabase Auth Redirect URLs**
- [ ] End-to-end test completed: Sign in with Google / Gmail → add item → complete live/test payment via `checkout-payment` → confirm order appears in `/track` and **Admin → Orders**
- [ ] Confirmed unauthenticated requests to admin `/api/*` endpoints return `401 Unauthorized`
- [ ] Verified HTTP response headers (`Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`) in browser DevTools
- [ ] Verified legal pages (`/compliance`, `/privacy`, `/data-policy`, `/terms`, `/returns`, `/shipping`) load cleanly without 404s
