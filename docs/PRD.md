# FarmlyKart — Product Requirements Document

**Version:** 1.0  
**Date:** October 2026  
**Platform:** Web (React PWA) + Supabase backend + Cloudflare Worker proxy

---

## 1. Product Overview

FarmlyKart is a multi-store online grocery marketplace that connects PACS (Primary Agricultural Credit Societies), FPOs (Farmer Producer Organisations), SHGs (Self-Help Groups), and farmer cooperatives directly with local customers. Each registered organisation operates its own storefront under the same platform. Customers browse, add to cart, and pay via UPI — no cash, no payment gateway integration, and no third-party marketplace cut.

### 1.1 Core Principles

- **UPI-only checkout** — zero payment gateway fees; cooperatives keep 100% of revenue
- **Google Sheets as a CMS** — non-technical store managers manage products by filling a spreadsheet
- **Multi-store, single codebase** — one deployment serves unlimited stores/cooperatives
- **No mandatory accounts** — customers can order without signing up
- **Offline-tolerant admin** — orders persist in Supabase; admin can verify UTR manually if connectivity drops

---

## 2. User Roles

| Role | Access | Auth Mechanism |
|---|---|---|
| **Customer** | Browse stores, browse products, add to cart, checkout, track order | None (anonymous) |
| **Store Manager** | Admin panel for their own store: orders, products, reports | Password stored in `stores.store_password` |
| **Platform Admin** | Admin panel for all stores + global reports + store CRUD | Password stored in `admin_config.admin_password` |

---

## 3. Customer-Facing Features

### 3.1 Store Selection
- Landing page lists all active stores
- Each store card shows: name, description, city/state, phone, delivery/pickup badges, minimum order value
- Customer selects a store; selection is persisted in browser `localStorage`
- All subsequent browsing is scoped to that store

### 3.2 Product Discovery
| Feature | Detail |
|---|---|
| Home page | Hero banner, feature strip (delivery, UPI secure, prices), category tiles, fresh arrivals grid |
| Category browser | All categories with icon + color + item count; tap opens filtered product list |
| Product list | Filterable by category chip, sortable by name / price low-high / price high-low |
| Product search | Instant search by product name via `ilike` |
| Wishlist | Heart-toggle on any product card; persisted in `localStorage` |
| Product detail | Full image, description, stock badge, discount %, quantity picker, related products |

### 3.3 Cart
- Add / increment / decrement / remove items
- Persisted in `localStorage`; survives page reload
- Shows items total, delivery charge (or FREE if above threshold), grand total
- Clear all / proceed to checkout buttons

### 3.4 Checkout Flow

**Step 1 — Customer Details:**
- Full name (required), phone number (required)
- Fulfillment mode selection (if store offers both): **Home Delivery** or **Store Pickup**
- If delivery: delivery address (required), pincode
- If pickup: store address shown as pickup location
- Order notes (optional)
- Minimum order value enforced — button disabled with warning if not met
- Order summary with delivery charge calculation

**Step 2 — Payment:**
- One-tap UPI app buttons: **PhonePe**, **Google Pay**, **Paytm** — opens app with amount and UPI ID pre-filled
- "Open default UPI app" fallback (generic `upi://` deep link)
- UPI QR code for scan-and-pay
- Store UPI ID displayed with one-tap copy
- Amount prominently displayed

**Step 3 — UTR Confirmation:**
- Customer enters the 12-digit UTR/Reference number from their UPI app
- Order saved to database with status `pending`
- Store receives the order and UTR for manual verification

**Step 4 — Order Placed:**
- Confirmation screen with order number, fulfillment type, amount, status
- Links to Order Tracking and Continue Shopping

### 3.5 Order Tracking & Delivery Experience
- **Two-Factor Access Verification**: Accessible via `/track/:orderId`. To protect customer privacy and comply with the DPDP Act 2023, order details, addresses, and tracking radars are locked until the customer verifies their registered 10-digit mobile number.
- **Milestone Status Pipeline**: Pending → Accepted → Packing → Ready → Out for Delivery → Delivered.
- **Hyperlocal Delivery Partner Card**:
  - Displays partner carrier badge (Shadowfax, Porter, Dunzo, Borzo, Shiprocket, Kisan Fleet).
  - Copyable consignment waybill number with direct link to carrier live tracking portals.
  - Live status indicator (`rider_assigned`, `picked_up`, `in_transit`, `near_doorstep`, `delivered`).
- **Verified Rider Card**:
  - Rider name, vehicle registration details, and security check badge.
  - Direct 1-tap communication: **Call Rider** (`tel:`) and **WhatsApp Rider** (`wa.me`).
- **Real-Time GPS Route Radar**:
  - Live route radar animation with distance countdown (e.g. "1.4 km from doorstep").
  - Multi-waypoint visual progress tracker (Harvest Packed → Dispatched → In Transit → Arrived).
- **Contactless Delivery OTP**:
  - Prominent 4-digit verification code banner with 1-click copy.
  - Informs customer to inspect fresh produce before revealing the OTP to the runner.
- **Simulation Bar**: Interactive testing controls allowing testing of every milestone and delivery carrier status.

---

## 4. Admin Panel Features

**URL:** `/admin`  
**Login:** `/admin/login`

### 4.1 Dashboard
- Today's orders count and revenue
- Total orders and all-time revenue (delivered orders only)
- Pending orders count
- Active products count
- Low stock alert count (stock ≤ 10)
- Recent 5 orders table with status badges
- "Sync All from Sheet" button (admin only) — runs full sync of stores + products

### 4.2 Order Management & Dispatch System
- Full order list, newest first, filterable by status (`all`, `pending`, `accepted`, `packing`, `ready`, `out_for_delivery`, `delivered`, `cancelled`).
- Expand order row to see itemised breakdown, payment UTR status, and delivery details.
- Status progression buttons with 1-click quick transitions.
- "Verify Payment" shortcut (pending → accepted).
- **Delivery Partner Dispatch Modal**:
  - Triggered on orders in `ready` or `packing` state.
  - Carrier selector supporting 6 logistics networks.
  - Standardized auto-generated or custom waybill numbers.
  - Rider assignment from verified preset fleet or custom runner phone/vehicle.
  - 1-click **WhatsApp Customer Dispatch Alert** (contains ETA, waybill, and tracking link).
  - 1-click **WhatsApp Rider Pickup Manifest** (contains pickup warehouse, customer doorstep address, and items).
- **Digital Handover OTP Verification Modal**:
  - Before an order can transition to `delivered`, the admin must verify the customer's 4-digit OTP.
  - Prevents erroneous or fraudulent delivery completions.
- Export orders to CSV (via edge function).

### 4.3 Product Management
- Add / edit / delete products
- Fields: name, description, category, unit, price (selling), MRP (crossed-out), stock, image URL, store (admin only), active toggle
- Low stock warning badge on each row (stock ≤ 10)
- Sync products from linked Google Sheet
- Client-side search by product name

### 4.4 Store Management (Admin only)
- Add / edit / delete stores
- All store fields including UPI ID, manager credentials, Google Sheet ID
- **Delivery & Fulfillment Preferences:**
  - Home Delivery toggle (on/off)
  - Store Pickup toggle (on/off)
  - Minimum Order Value (₹0 = no minimum)
  - Free Delivery Above threshold (₹)
  - Delivery Charge (₹)
  - Delivery Radius (km)
- **Delivery Partner Integration Preferences:**
  - Default Partner Network (`shadowfax`, `porter`, `dunzo`, `borzo`, `shiprocket`, `cooperative_fleet`)
  - Dispatch Mode (`manual`, `auto_dispatch`, `store_fleet`)
- Sync stores from Google Sheet's "Stores" tab

### 4.5 Reports
- Total orders, delivered orders, total revenue (delivered), pending revenue
- Average order value
- Orders by status breakdown
- Top 5 products by revenue
- Last 7 days: daily order count and revenue chart data

---

## 5. Data Model

### `stores`
| Column | Type | Default | Notes |
|---|---|---|---|
| id | uuid | gen_random_uuid() | PK |
| name | text | — | NOT NULL |
| description | text | '' | |
| address | text | — | NOT NULL |
| city | text | '' | |
| state | text | '' | |
| pincode | text | '' | |
| phone | text | '' | |
| manager_name | text | '' | |
| manager_phone | text | '' | |
| upi_id | text | '' | NOT NULL |
| logo_url | text | '' | |
| banner_url | text | '' | |
| free_delivery_above | numeric | 500 | |
| delivery_charge | numeric | 25 | |
| is_delivery_enabled | boolean | true | |
| is_pickup_enabled | boolean | true | |
| min_order_value | numeric | 0 | |
| is_active | boolean | true | |
| google_sheet_id | text | '' | Sheet ID or published CSV URL |
| store_password | text | '' | Manager login password |
| default_delivery_partner | text | 'shadowfax' | Default carrier (shadowfax, porter, dunzo, borzo, shiprocket, cooperative_fleet) |
| delivery_partner_mode | text | 'manual' | manual, auto_dispatch, or store_fleet |
| created_at | timestamptz | now() | |

### `products`
| Column | Type | Default | Notes |
|---|---|---|---|
| id | uuid | gen_random_uuid() | PK |
| store_id | uuid | — | FK → stores, CASCADE DELETE |
| name | text | — | NOT NULL |
| description | text | '' | |
| category | text | 'Other' | |
| unit | text | 'kg' | e.g. kg, 500g, litre, piece |
| price | numeric | 0 | Selling price |
| mrp | numeric | 0 | Maximum retail price (for discount display) |
| stock | integer | 0 | NOT NULL |
| image_url | text | '' | |
| is_active | boolean | true | |
| created_at | timestamptz | now() | |

### `customers`
| Column | Type | Default | Notes |
|---|---|---|---|
| id | uuid | gen_random_uuid() | PK |
| name | text | '' | |
| phone | text | '' | |
| email | text | '' | |
| address | text | '' | |
| city | text | '' | |
| pincode | text | '' | |
| created_at | timestamptz | now() | |

### `orders`
| Column | Type | Default | Notes |
|---|---|---|---|
| id | uuid | gen_random_uuid() | PK |
| order_number | text | — | UNIQUE, format FK########NNN |
| store_id | uuid | — | FK → stores |
| customer_id | uuid | NULL | FK → customers, SET NULL on delete |
| customer_name | text | '' | Denormalised for resilience |
| customer_phone | text | '' | Verified during tracking |
| customer_address | text | '' | |
| customer_pincode | text | '' | |
| items_total | numeric | 0 | |
| delivery_charge | numeric | 0 | |
| grand_total | numeric | 0 | |
| utr_number | text | '' | UTR/Reference from UPI payment |
| status | text | 'pending' | See status flow below |
| delivery_otp | text | '' | 4-digit OTP, verified before marking delivered |
| delivery_partner | text | '' | Assigned logistics carrier |
| tracking_number | text | '' | Carrier consignment waybill number |
| tracking_url | text | '' | Direct deep-link to carrier portal |
| rider_name | text | '' | Name of assigned runner |
| rider_phone | text | '' | Runner contact for WhatsApp & calling |
| rider_vehicle | text | '' | Vehicle make/registration |
| delivery_partner_status | text | '' | rider_assigned, picked_up, in_transit, near_doorstep, delivered |
| estimated_delivery_time | text | '' | Estimated arrival time |
| dispatch_timestamp | timestamptz | NULL | Recorded when dispatched |
| notes | text | '' | Customer notes; [STORE PICKUP] prefix for pickup orders |
| created_at | timestamptz | now() | |
| updated_at | timestamptz | now() | |

### `order_items`
| Column | Type | Notes |
|---|---|---|
| id | uuid | PK |
| order_id | uuid | FK → orders, CASCADE DELETE |
| product_id | uuid | FK → products, SET NULL on delete |
| product_name | text | Denormalised |
| unit | text | |
| price | numeric | Price at time of order |
| quantity | integer | |
| line_total | numeric | price × quantity |

### `admin_config`
| Column | Type | Notes |
|---|---|---|
| id | integer | PK, always 1 (single-row table) |
| admin_password | text | Platform admin password (plaintext) |

### `wishlist`
| Column | Type | Notes |
|---|---|---|
| id | uuid | PK |
| customer_id | uuid | FK → customers |
| product_id | uuid | FK → products |
| store_id | uuid | FK → stores |
| created_at | timestamptz | |

---

## 6. Order Status Flow

```
pending → accepted → packing → ready → out_for_delivery → delivered
```

| Status | Meaning | Action |
|---|---|---|
| `pending` | Order placed, UTR submitted, awaiting payment verification | Store verifies UTR in UPI app |
| `accepted` | Payment verified, order confirmed | Store begins processing |
| `packing` | Items being packed | |
| `ready` | Packed, waiting for delivery agent or customer pickup | OTP not yet issued |
| `out_for_delivery` | Delivery agent has picked up | Delivery OTP auto-generated |
| `delivered` | Delivered and OTP confirmed | Order complete |

---

## 7. UPI Payment Flow

1. Customer adds items to cart
2. Enters name, phone, delivery details at checkout
3. Sees PhonePe / Google Pay / Paytm deep-link buttons pre-filled with:
   - `pa` = Store's UPI ID
   - `am` = Grand total (items + delivery charge)
   - `tn` = `FK Order {customer_phone}`
4. Customer taps preferred app → app opens with payment pre-filled
5. Customer completes payment in UPI app
6. Customer copies UTR from UPI app transaction history
7. Customer enters UTR in checkout → order saved to database
8. Store manager verifies UTR in their UPI app → advances order status to `accepted`

**Deep-link schemes used:**
- PhonePe: `phonepe://transact?...`
- Google Pay: `tez://upi/pay?...`
- Paytm: `paytmmp://pay?...`
- Generic: `upi://pay?...`
- Fallback: UPI QR code image

---

## 8. Google Sheets Integration

### Products Sheet (Tab 1 — default tab)
Single sheet linked per store via `google_sheet_id`. Must be published as CSV ("File → Share → Publish to web → CSV").

Sync endpoint: Edge Function `sync-google-sheet` with `mode: "products"`.

### Stores Sheet (Tab 2 — named "Stores", gid=1)
Used by platform admin to bulk-import or update all stores at once.

Sync endpoint: Edge Function `sync-google-sheet` with `mode: "stores"`.

### Orders Export
Admin can download all orders as a CSV file. Includes customer details, items, totals, UTR number, status, delivery OTP.

---

## 9. Edge Functions

### `sync-google-sheet`

**Runtime:** Deno (Supabase Edge Functions)  
**Auth:** JWT required (`verify_jwt = true` in config.toml)  
**Credentials used:** `SUPABASE_SERVICE_ROLE_KEY` (bypasses RLS)

| Mode | Input | Output |
|---|---|---|
| `products` | `{ storeId }` | Syncs products from store's linked sheet |
| `stores` | `{ sheetId? }` | Syncs stores from Stores tab of sheet |
| `sync_all` | `{ sheetId? }` | Stores sync + products sync for all linked stores |
| `orders_export` | `{ storeId? }` | Returns CSV file download |

---

## 10. Cloudflare Worker Proxy

**Purpose:** Hides Supabase URL and anon key from the browser. Adds rate limiting and origin allowlisting as a security layer between the frontend and Supabase Edge Functions.

**Flow:** Browser → Cloudflare Worker → Supabase Edge Function

**Secrets stored in Cloudflare (never in code):**
- `PROXY_SECRET` — shared secret between frontend and worker
- `SUPABASE_URL` — your Supabase project URL
- `SUPABASE_ANON_KEY` — your Supabase anon key

**Frontend env vars (when proxy is enabled):**
- `VITE_API_PROXY_URL` — Cloudflare Worker URL
- `VITE_PROXY_SECRET` — same as `PROXY_SECRET` above

**Rate limiting:** 120 requests per IP per 60 seconds (in-memory per Cloudflare isolate).

---

## 11. Non-Functional Requirements

| Area | Requirement |
|---|---|
| Performance | Product list loads within 2s on 4G connection |
| Mobile | Fully responsive; bottom nav for mobile, sidebar for desktop admin |
| Offline | Cart and wishlist survive page reload (localStorage) |
| Browser support | Modern mobile browsers (Chrome, Safari, Firefox, Samsung Internet) |
| Accessibility | Contrast ratios meet WCAG AA; keyboard navigable |
| Security | Admin passwords should be changed from defaults immediately after setup |

---

## 12. Hyperlocal Delivery Partner Engine

FarmlyKart integrates an abstract multi-carrier logistics layer designed for Indian hyperlocal grocery fulfillment:

### 12.1 Supported Carriers & Integration Points
1. **Cooperative Kisan Fleet**: Society-owned runners (bicycles, electric rickshaws, motorcycles) operating with zero platform deduction.
2. **Shadowfax Quick**: Hyperlocal 2-wheeler network with real-time consignment waybill deep links (`https://tracker.shadowfax.in/#/track/{WAYBILL}`).
3. **Porter Enterprise**: 2-wheelers and 3-wheelers for large crates and bulk orders (`https://www.porter.in/track/{WAYBILL}`).
4. **Dunzo Hyperlocal**: Express point-to-point urban fulfillment (`https://www.dunzo.com/track/{WAYBILL}`).
5. **Borzo (WeFast)**: On-demand messenger network (`https://borzodelivery.com/in/tracking?tracking_number={WAYBILL}`).
6. **Shiprocket Local**: Multi-carrier aggregation engine (`https://shiprocket.co/tracking/{WAYBILL}`).

### 12.2 Consignment Waybills & WhatsApp Dispatch
- Automated waybill generator creates carrier-coded tracking numbers (e.g., `SFX-4821-FK`, `PRT-8921-FK`).
- 1-click **WhatsApp Customer Dispatch Alert** notifies buyer with runner contact and live link.
- 1-click **WhatsApp Rider Pickup Manifest** sends society warehouse pickup location, customer delivery destination, and crate item manifest to the runner.

---

## 13. Security Architecture & Threat Model

| Threat Scenario | Risk Level | Architectural Mitigation in FarmlyKart |
|---|---|---|
| Unauthorized tracking snooping | Critical | **Two-Factor Phone Matching**: Public tracking requires 10-digit registered phone number verification. Phone numbers are masked (`******3210`). |
| Card skimming or banking breach | High | **Zero Card / PIN Storage**: All payments occur externally via official UPI apps; only 12-digit UTR is reconciled. |
| Erroneous / fraudulent delivery completion | Medium | **Digital Handover OTP**: Requires matching 4-digit customer code before status transitions to `delivered`. |
| Cross-store data tampering | High | **RBAC Store Isolation**: Store managers are strictly constrained to their own `store_id` scope. |
| API abuse and scraping | Medium | **Reverse Proxy & Security Headers**: Cloudflare Worker enforces origin checks, rate limits (120 req/min), and proxy secrets; Nginx sets `nosniff`, `SAMEORIGIN`, and `Permissions-Policy`. |

---

## 14. Statutory Legal & Regulatory Compliance (India)

| Legislation / Standard | Requirement | Implementation in FarmlyKart |
|---|---|---|
| **Consumer Protection (E-Commerce) Rules 2020** | Rule 5(9) Statutory Grievance Redressal | Designated Grievance Officer: **Mr. Srujan Goud** (`srujangoud202@gmail.com`). SLA: 48h acknowledgment, 30d resolution. Published at `/compliance`. |
| **Consumer Protection Act 2019** | Seller Identity Transparency | Every cooperative store displays legal society name, physical address, and contact numbers. |
| **FSSAI Act 2006** | Safe Food & Ripening Standards | Produce sourced without forbidden calcium carbide; packaged goods state batch IDs, packing dates, and FSSAI licenses. |
| **Legal Metrology Rules 2011** | Metric Unit Pricing | Enforced metric units (kg, g, L, ml); dual MRP and discounted selling prices with unit costs (₹/kg) shown on all cards. |
| **DPDP Act 2023** | Data Minimization & Consent | Guest-first shopping; no customer password storage; purpose-limited data usage; transparent erasure process (`/privacy`). |

---

## 15. Resolved Architecture & Production Status

| Area | Status | Implementation Detail |
|---|---|---|
| **Delivery Partner Logistics** | Complete | 6 carriers, waybill generator, preset & custom riders, WhatsApp dispatch |
| **Delivery OTP Handover** | Complete | Digitally validated via both customer tracking visualizer and admin modal |
| **Order Tracking Privacy** | Complete | Two-factor mobile number verification barrier with phone masking |
| **Legal Disclosures** | Complete | Dedicated routes for `/compliance`, `/privacy`, `/terms`, `/returns`, `/shipping` |
| **Offline-Tolerant Mock Sandbox** | Complete | Seamless fallback to mock database if Supabase environment variables are unset |
| **Production Containers** | Complete | Multi-stage Dockerfile and hardened Nginx configuration serving on port 3000 |
