# FarmlyKart

> **Multi-Store Agricultural Cooperative Digital Commerce Platform — Empowering Local Farmer Cooperatives, PACS, and FPOs with Authenticated Online Checkout, Multi-Gateway Payment Verification, and Hyperlocal Logistics.**

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue.svg)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-cyan.svg)](https://react.dev/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-v4-teal.svg)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-green.svg)](https://supabase.com/)
[![Compliance](https://img.shields.io/badge/Compliance-India_E--Commerce_2020_|_DPDP_2023-brightgreen.svg)](/compliance)

---

## Overview

**FarmlyKart** (operated by **NOAH AGRI**) is a multi-store digital commerce platform built for agricultural cooperatives, Primary Agricultural Credit Societies (PACS), Farmer Producer Organizations (FPOs), and regional farming collectives across India.

### Core Capabilities

1. **Authenticated Customer Checkout & Shipment Tracking**: Shoppers sign in with **Google / Gmail** (via Firebase Authentication) or **Email + Password / Email OTP** (via Supabase Auth) before placing orders or tracking shipments.
2. **Server-Side Payment Processing (`checkout-payment`)**: Checkout requests go exclusively through the authenticated server payment function, which computes authoritative cart totals from database records, initiates payment gateway orders (**Razorpay**, **Cashfree**, **Stripe**, **PhonePe**, **PayU**), cryptographically verifies completed payments, and persists orders server-side with `service_role`.
3. **Hyperlocal Delivery Partner Logistics**: Multi-carrier dispatch supporting **Cooperative Kisan Fleet**, **Losung360 ShipMaxx**, **Shadowfax Quick**, **Porter Enterprise**, **Dunzo Hyperlocal**, **Borzo (WeFast)**, and **Shiprocket Local**.
4. **Account-Verified Order Tracking & Delivery OTP Handover**: Customers view their own orders directly after sign-in, or verify orders placed under a different account via registered 10-digit mobile number matching. A 4-digit Delivery OTP secures physical handover.
5. **Google Sheets Catalog Sync**: Cooperative managers can manage product inventory and pricing inside Google Sheets with one-click synchronization.
6. **Platform Admin & Store Manager Portals**: Role-scoped management verified server-side via signed Bearer sessions (`POST /api/admin/auth`) with scrypt password hashing and in-memory session storage.
7. **Indian Statutory Disclosures**: Transparent legal & compliance pages (`/compliance`, `/privacy`, `/data-policy`, `/terms`, `/returns`, `/shipping`) aligned with the Consumer Protection (E-Commerce) Rules, 2020, Legal Metrology Rules, 2011, and the Digital Personal Data Protection Act, 2023.

---

## Key Features

### Shopper Experience
- **Multi-Store Discovery**: Browse active regional farmer cooperatives with store details, fulfillment badges, delivery radius, and society program photo/video galleries.
- **Fresh Harvest Catalog**: Filterable produce categories with clear MRP, selling price, unit rates, and bulk wholesale pricing tiers.
- **Signed-In Multi-Provider Checkout (`/checkout`)**:
  - Sign in with Google / Gmail or Email before payment.
  - Itemized breakdown of subtotal, store/platform delivery charges, convenience fee, and payment gateway fee (configurable by Platform Admin).
  - Standard Razorpay Checkout modal, Cashfree JS SDK modal, and hosted checkout flows for Stripe, PhonePe, and PayU.
- **Authenticated Live Shipment Tracking (`/track`, `/track/:id`)**:
  - Automatic order list for signed-in customers plus search by Order Number / Waybill.
  - Live milestone timeline (`Pending → Accepted → Packing → Ready → Out for Delivery → Delivered`), delivery partner waybill link, rider contact, and 4-digit Delivery OTP.

### Admin & Store Manager Portal (`/admin`)
- **Server-Authenticated RBAC**: Independent Platform Admin and Store Manager sign-in verified server-side; Store Managers are strictly scoped to their assigned cooperative store.
- **Payment Gateway & Checkout Fee Control**: Enable/disable payment gateways, test live server credentials, and configure delivery/convenience/platform fee policies.
- **Logistics Dispatch & OTP Verification**: Assign hyperlocal carriers, generate waybills, trigger customer/rider WhatsApp updates, and require the customer's 4-digit OTP before marking an order `delivered`.
- **Automatic Store Manager Alerts**: Server-side Email (Resend, Brevo, or HTTPS webhook) and WhatsApp (Meta Cloud API, Twilio, or HTTPS webhook) alerts upon verified payment.
- **Marketing & Media Management**: Manage storefront hero carousel slides, promotional banners, and society program photos & short videos (up to 60s).
- **Analytics & Sanitized CSV Exports**: Revenue metrics, fulfillment breakdowns, and formula-safe order CSV exports.

---

## Security Architecture

- **Server-Side Order & Payment Integrity**: Browser clients cannot directly insert or mutate `orders`, `order_items`, or `customers`. All order creation and payment verification execute server-side in `checkout-payment` using verified customer auth tokens and gateway signature/API verification.
- **Hardened Admin Authentication**: Admin and Store Manager logins authenticate against `POST /api/admin/auth`, receiving HMAC-SHA256 signed tokens stored strictly in memory (never in `localStorage`). Passwords updated via the Admin Security modal are hashed with Node `crypto.scrypt` and verified in constant time.
- **Database Row Level Security & Column Grants**: SQL migrations enforce customer ownership RLS on `orders`, `order_items`, and `customers`, remove public write policies on `admin_config`, and revoke public `SELECT` privileges on `admin_config.admin_password` and `stores.store_password`.
- **Authenticated Edge Functions & Allowlisted CORS**: All three Supabase Edge Functions (`checkout-payment`, `notify-store-manager`, `sync-google-sheet`) require authenticated callers, enforce `ALLOWED_ORIGINS` allowlists, validate external URLs against internal/private network access, and neutralize CSV spreadsheet formulas.
- **Production HTTP Headers**: Both [`nginx.conf`](./nginx.conf) and [`vercel.json`](./vercel.json) enforce `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.
- **Optional Cloudflare Worker Proxy**: [`cloudflare-worker/worker.js`](./cloudflare-worker/worker.js) enforces exact origin allowlisting, constant-time header-only `X-Proxy-Secret` checks, per-IP rate limiting, and a strict Edge Function allowlist.

---

## Tech Stack

- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS v4, Lucide Icons, React Router DOM
- **Authentication**: Firebase Authentication (Google / Gmail sign-in) + Supabase Auth (Email / Password & OTP)
- **Backend & Database**: Supabase PostgreSQL 15 (RLS + Storage `marketing-assets`) & Deno Edge Functions
- **Payments**: Razorpay, Cashfree, Stripe, PhonePe, PayU (server-side order initiation & signature verification)
- **Hosting & Infrastructure**: Vercel, Docker + Nginx (port 3000), Google Cloud Run, Cloudflare Worker

---

## Getting Started

### Prerequisites
- Node.js 20+ & npm 9+
- Supabase project (PostgreSQL + Auth + Edge Functions)
- Firebase project (for Google / Gmail customer login)

### Local Setup
```bash
# 1. Clone repository
git clone <your-repo-url>
cd farmlykart

# 2. Install dependencies
npm install

# 3. Configure environment variables
cp .env.example .env
# Populate VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY,
# ADMIN_PASSWORD, FIREBASE_WEB_API_KEY, FIREBASE_PROJECT_ID, and payment gateway keys

# 4. Launch local development server (port 3000)
npm run dev
```

Open `http://localhost:3000` (and `/admin/login` for Platform Admin / Store Manager access).

---

## Documentation Index

| Document | Description |
|---|---|
| [docs/SETUP.md](./docs/SETUP.md) | Complete setup guide — local dev, all 15 SQL migrations, 3 Edge Functions, customer auth, payment gateways, notifications & go-live checklist |
| [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md) | Production deployment guide (Vercel, Cloudflare Pages + Worker, Docker / Cloud Run) and security architecture |
| [docs/PRD.md](./docs/PRD.md) | Product Requirements Document and data model |
| [docs/GOOGLE_SHEET_REFERENCE.md](./docs/GOOGLE_SHEET_REFERENCE.md) | Google Sheets columns, publishing steps, and catalog sync reference |
| [supabase/schema.sql](./supabase/schema.sql) | Base database schema reference |

---

## Compliance & Contact

Operated by **NOAH AGRI**.
For statutory grievance redressal, privacy/erasure requests, or compliance inquiries: `info@noahexim.com` (see `/compliance` and `/privacy` in the application).

---

## License

Released under the [MIT License](LICENSE).
