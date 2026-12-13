# FarmlyKart — Google Sheet & Apps Script Reference

This document is the definitive reference for the Google Sheet format that FarmlyKart reads for product and store management.

---

## Part 1 — Products Sheet (Tab 1)

### Sheet Structure

Create one sheet per store. The first tab (any name) holds products.

#### Required Headers — Row 1

The sync engine accepts any of the alias names listed below. Column order doesn't matter. Extra columns are ignored.

| Canonical Field | Accepted Column Header Aliases | Required | Type |
|---|---|---|---|
| `name` | `name`, `product_name`, `item_name`, `item` | **Yes** | Text |
| `description` | `description`, `desc`, `details`, `about` | No | Text |
| `category` | `category`, `cat`, `type`, `product_type` | No | Text |
| `unit` | `unit`, `units`, `uom`, `measure`, `size`, `weight` | No | Text |
| `price` | `price`, `selling_price`, `sale_price`, `sp` | **Yes** | Number |
| `mrp` | `mrp`, `original_price`, `marked_price`, `mp`, `listed_price` | No | Number |
| `stock` | `stock`, `quantity`, `qty`, `inventory`, `available` | No | Integer |
| `image_url` | `image_url`, `image`, `img`, `photo`, `picture`, `img_url` | No | URL |

#### Rules

- Rows with **no name** are skipped
- Rows with **price ≤ 0** are skipped
- If `mrp` is blank or 0, no discount badge is shown to customers
- If `stock` is blank, it defaults to 0 (Out of Stock)
- If `category` is blank, it defaults to `"Other"`
- If `unit` is blank, it defaults to `"kg"`
- **Matching is by name** (case-insensitive). Existing product with same name → updated. New name → created.

#### Valid Unit Values (for best display)

| Unit | Display |
|---|---|
| `kg` | Per kilogram |
| `500g` | Per 500 grams |
| `250g` | Per 250 grams |
| `200g` | Per 200 grams |
| `100g` | Per 100 grams |
| `litre` | Per litre |
| `dozen` | Per dozen |
| `piece` | Per piece |
| `bunch` | Per bunch |

Other values are accepted and displayed as-is.

#### Example — Products Tab

| name | description | category | unit | price | mrp | stock | image_url |
|---|---|---|---|---|---|---|---|
| Tomatoes | Fresh farm tomatoes | Vegetables | kg | 40 | 50 | 150 | |
| Spinach | Organic leafy spinach | Greens | bunch | 15 | 20 | 60 | https://img.example.com/spinach.jpg |
| Turmeric Powder | Pure haldi powder | Spices | 100g | 55 | 70 | 40 | |
| Fresh Milk | Farm-direct A2 milk | Dairy | litre | 65 | 75 | 80 | |
| Wheat Flour | Stone-ground atta | Grains | kg | 35 | 42 | 200 | |
| Green Chilli | Fresh green chillies | Vegetables | 250g | 20 | 25 | 45 | |
| Coconut Oil | Cold-pressed coconut oil | Oil | litre | 180 | 220 | 20 | |
| Banana | Local Robusta bananas | Fruits | dozen | 45 | 55 | 30 | |

---

## Part 2 — Stores Sheet (Tab 2)

### Sheet Structure

A second tab named `Stores` in any linked Google Sheet can be used to bulk-create or update stores. Typically this is in the platform admin's master sheet.

#### Required Headers — Row 1

| Canonical Field | Accepted Aliases | Required | Type | Default |
|---|---|---|---|---|
| `name` | `name`, `store_name`, `shop_name`, `cooperative_name` | **Yes** | Text | — |
| `description` | `description`, `desc`, `about`, `tagline` | No | Text | '' |
| `address` | `address`, `location`, `addr` | No | Text | 'Address not provided' |
| `city` | `city`, `town` | No | Text | '' |
| `state` | `state`, `region`, `province` | No | Text | '' |
| `pincode` | `pincode`, `pin`, `zip`, `zipcode` | No | Text | '' |
| `phone` | `phone`, `store_phone`, `contact` | No | Text | '' |
| `manager_name` | `manager_name`, `manager`, `mgr_name` | No | Text | '' |
| `manager_phone` | `manager_phone`, `mgr_phone`, `manager_contact` | No | Text | '' |
| `upi_id` | `upi_id`, `upi`, `vpa`, `payment_id` | No | Text | '' |
| `logo_url` | `logo_url`, `logo`, `store_image`, `image`, `store_logo` | No | URL | '' |
| `banner_url` | `banner_url`, `banner`, `cover`, `cover_image` | No | URL | '' |
| `free_delivery_above` | `free_delivery_above`, `free_above`, `min_free_delivery` | No | Number | 500 |
| `delivery_charge` | `delivery_charge`, `delivery_fee`, `shipping_charge` | No | Number | 25 |
| `is_delivery_enabled` | `is_delivery_enabled`, `delivery_enabled`, `delivery`, `home_delivery` | No | Boolean | true |
| `is_pickup_enabled` | `is_pickup_enabled`, `pickup_enabled`, `pickup`, `store_pickup` | No | Boolean | true |
| `min_order_value` | `min_order_value`, `minimum_order`, `min_order`, `minimum_value` | No | Number | 0 |
| `store_password` | `store_password`, `password`, `store_pass` | No | Text | '' |
| `google_sheet_id` | `google_sheet_id`, `sheet_id` | No | Text | '' |
| `is_active` | `is_active`, `active`, `status` | No | Boolean | true |

#### Boolean Values Accepted

For boolean columns (`is_active`, `is_delivery_enabled`, `is_pickup_enabled`):
- **True:** `true`, `TRUE`, `1`, `yes`, `YES`, `active`, `ACTIVE` — or leave **blank** (blank = true)
- **False:** `false`, `FALSE`, `0`, `no`, `NO`, `inactive`

#### Example — Stores Tab

| name | description | address | city | state | upi_id | free_delivery_above | delivery_charge | is_delivery_enabled | is_pickup_enabled | min_order_value | store_password | google_sheet_id | is_active |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Village Organic PACS | Fresh produce direct from farmers | 123 Farm Road | Vadodara | Gujarat | pacs01@ybl | 500 | 25 | true | true | 100 | pacs2024 | 1BxiMVs0XRA5... | true |
| Green Fields FPO | Organic vegetables and grains | 45 Farmer Lane | Surat | Gujarat | greenfpo@okicici | 400 | 30 | true | false | 200 | gf2024 | 2CyiMVs1XRB6... | true |

---

## Part 3 — Published URL vs Sheet ID

You can paste either format into the Google Sheet ID field in the admin panel or the Apps Script config:

| Format | Example |
|---|---|
| **Sheet ID only** | `1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms` |
| **Full URL** | `https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5.../edit` |
| **Published CSV URL** | `https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5.../pub?output=csv` |

The sync engine extracts the Sheet ID from any of these formats automatically.

---

## Part 4 — Apps Script Reference

### Complete Script with All Options

```javascript
/**
 * FarmlyKart Google Apps Script — Product & Store Auto-Sync
 * 
 * Setup:
 * 1. Open your Google Sheet → Extensions → Apps Script
 * 2. Paste this entire script, replacing the CONFIG values
 * 3. Run setup() once to create the trigger and custom menu
 * 4. Authorize when prompted
 */

// =============================================================================
// CONFIGURATION — Edit these values
// =============================================================================
const CONFIG = {
  // --- Auth (choose ONE method) ---
  
  // METHOD A: Cloudflare Worker proxy (recommended for production)
  proxyUrl: 'https://farmlykart-proxy.your-subdomain.workers.dev',
  proxySecret: 'your-shared-secret-here',
  
  // METHOD B: Direct Supabase (no proxy — easier to set up, less secure)
  // Leave proxyUrl and proxySecret blank, fill these instead:
  // supabaseUrl: 'https://your-project-id.supabase.co',
  // supabaseAnonKey: 'eyJ...your-anon-key...',

  // --- Store ---
  // Your store's UUID. Find it:
  // Supabase Dashboard → Table Editor → stores → copy the 'id' column value
  storeId: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',

  // Name of the Products tab in this sheet (usually 'Sheet1' or 'Products')
  productsTabName: 'Products',
};

// =============================================================================
// CORE SYNC FUNCTION
// =============================================================================

function syncProducts() {
  const url = buildUrl('sync-google-sheet');
  const headers = buildHeaders();
  
  const payload = {
    mode: 'products',
    storeId: CONFIG.storeId,
  };
  
  const result = callApi(url, headers, payload);
  
  if (result) {
    const msg = result.stats
      ? `Sync complete: ${result.stats.created} new, ${result.stats.updated} updated, ${result.stats.skipped} skipped`
      : (result.message || 'Sync done');
    console.log(msg);
    
    if (result.errors && result.errors.length > 0) {
      console.warn('Row errors:\n' + result.errors.join('\n'));
    }
    
    return msg;
  }
  return 'Sync failed — check logs';
}

function syncStores(sheetId) {
  const url = buildUrl('sync-google-sheet');
  const headers = buildHeaders();
  
  const payload = {
    mode: 'stores',
    sheetId: sheetId || SpreadsheetApp.getActiveSpreadsheet().getId(),
  };
  
  const result = callApi(url, headers, payload);
  console.log(result ? result.message : 'Stores sync failed');
  return result;
}

function syncAll() {
  const url = buildUrl('sync-google-sheet');
  const headers = buildHeaders();
  
  const payload = {
    mode: 'sync_all',
    sheetId: SpreadsheetApp.getActiveSpreadsheet().getId(),
  };
  
  const result = callApi(url, headers, payload);
  console.log(result ? result.message : 'Full sync failed');
  return result;
}

// =============================================================================
// TRIGGERS
// =============================================================================

// Called automatically when a cell is edited
function onEdit(e) {
  if (!e) return;
  const sheetName = e.source.getActiveSheet().getName();
  
  // Only sync for the Products tab
  if (sheetName !== CONFIG.productsTabName) return;
  
  // Skip header row
  if (e.range.getRow() <= 1) return;
  
  // Skip edits to image_url column (avoids syncing for every URL paste character)
  const headerRow = e.source.getActiveSheet().getRange(1, e.range.getColumn()).getValue().toLowerCase();
  if (headerRow === 'image_url' || headerRow === 'image') return;
  
  syncProducts();
}

// Manual sync with UI feedback
function manualSync() {
  const msg = syncProducts();
  SpreadsheetApp.getUi().alert('🌿 FarmlyKart Sync\n\n' + msg);
}

// Sync stores (admin use only)
function manualSyncStores() {
  const result = syncStores();
  const msg = result ? result.message : 'Stores sync failed — check logs';
  SpreadsheetApp.getUi().alert('🏪 Stores Sync\n\n' + msg);
}

// =============================================================================
// SETUP & MENU
// =============================================================================

// Run this ONCE to set up time-based trigger and menu
function setup() {
  // Remove existing triggers to avoid duplicates
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'scheduledSync')
    .forEach(t => ScriptApp.deleteTrigger(t));
  
  // Add hourly sync trigger
  ScriptApp.newTrigger('scheduledSync')
    .timeBased()
    .everyHours(1)
    .create();
  
  SpreadsheetApp.getUi().alert(
    '✅ Setup complete!\n\n' +
    '• Products will sync automatically every hour\n' +
    '• Use the 🌿 FarmlyKart menu to sync manually\n' +
    '• Edits to the Products tab will also trigger a sync'
  );
}

// Hourly scheduled sync
function scheduledSync() {
  console.log('Scheduled sync started at ' + new Date().toISOString());
  syncProducts();
}

// Create custom menu when sheet opens
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('🌿 FarmlyKart')
    .addItem('🔄 Sync Products Now', 'manualSync')
    .addSeparator()
    .addItem('🏪 Sync Stores (Admin)', 'manualSyncStores')
    .addSeparator()
    .addItem('⚙️ Run Setup', 'setup')
    .addToUi();
}

// =============================================================================
// HELPERS
// =============================================================================

function buildUrl(fnName) {
  if (CONFIG.proxyUrl) {
    return `${CONFIG.proxyUrl}/${fnName}`;
  }
  return `${CONFIG.supabaseUrl}/functions/v1/${fnName}`;
}

function buildHeaders() {
  if (CONFIG.proxyUrl) {
    return { 'X-Proxy-Secret': CONFIG.proxySecret };
  }
  return {
    'Authorization': `Bearer ${CONFIG.supabaseAnonKey}`,
    'apikey': CONFIG.supabaseAnonKey,
  };
}

function callApi(url, headers, payload) {
  const options = {
    method: 'POST',
    contentType: 'application/json',
    headers: headers,
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };
  
  try {
    const response = UrlFetchApp.fetch(url, options);
    const code = response.getResponseCode();
    const text = response.getContentText();
    
    if (code !== 200) {
      console.error(`API error ${code}: ${text}`);
      return null;
    }
    
    return JSON.parse(text);
  } catch (e) {
    console.error('API call failed:', e.toString());
    return null;
  }
}
```

### Quick Reference — Apps Script Functions

| Function | What It Does | When to Call |
|---|---|---|
| `setup()` | Creates hourly trigger + custom menu | Once, after pasting the script |
| `manualSync()` | Syncs products + shows UI alert | From 🌿 FarmlyKart menu |
| `manualSyncStores()` | Syncs all stores from this sheet's Stores tab | From menu, admin only |
| `onEdit(e)` | Auto-syncs when Products tab is edited | Automatic |
| `scheduledSync()` | Hourly silent sync | Automatic (after setup) |
| `syncAll()` | Syncs both stores and products | Programmatic use |

---

## Part 5 — How the Sync Engine Matches Products

The sync engine uses this priority when matching an incoming sheet row to an existing database product:

1. **Name match (case-insensitive, trimmed)** — if a product with the exact same name exists in the same store, it is **updated**
2. **No match** — a new product is **created**
3. **Price = 0 or name blank** — row is **skipped**

**What is updated:** description, category, unit, price, mrp, stock, image_url  
**What is NOT changed by sync:** `id`, `store_id`, `is_active`, `created_at`

If you want to deactivate a product, do it from the Admin panel. Removing a row from the sheet does **not** delete the product from the database.

---

## Part 6 — Image URLs

Product images must be **direct URLs** to publicly accessible images. Google Sheets cannot serve images directly.

### Recommended Free Image Hosting

| Service | How to Use | URL Format |
|---|---|---|
| **ImgBB** | Upload at imgbb.com → use "Direct link" | `https://i.ibb.co/xxx/image.jpg` |
| **Cloudinary** (free tier) | Upload to your Cloudinary account | `https://res.cloudinary.com/...` |
| **Google Photos** (public albums) | Create public album → Get share link (not Google Drive) | Works if shared publicly |
| **Unsplash** | For placeholder images | `https://images.unsplash.com/...` |
| **Pexels** | For placeholder images | `https://images.pexels.com/...` |

### Google Drive Links Do NOT Work

Google Drive sharing links (`drive.google.com/file/d/...`) will not load as product images. Use ImgBB or Cloudinary instead.

---

## Part 7 — Sync API Reference

The edge function endpoint is: `POST /sync-google-sheet`

### Request Body

```json
{
  "mode": "products" | "stores" | "sync_all" | "orders_export",
  "storeId": "uuid-of-store",      // required for mode=products
  "sheetId": "google-sheet-id"      // required for mode=stores; optional for sync_all
}
```

### Response — Success (mode: products or stores)

```json
{
  "success": true,
  "mode": "products",
  "message": "Synced 45 products (3 new, 42 updated, 0 skipped)",
  "stats": {
    "created": 3,
    "updated": 42,
    "skipped": 0,
    "total": 45
  },
  "errors": [
    "Row 7: Failed to update 'Brinjal': duplicate key"
  ]
}
```

`errors` is omitted if there are none.

### Response — Orders Export (mode: orders_export)

Returns a CSV file with `Content-Type: text/csv` and `Content-Disposition: attachment`.

CSV columns:
```
Order Number, Store, Customer Name, Customer Phone, Customer Address,
Pincode, Items, Item Total, Delivery Charge, Grand Total,
UTR Number, Status, Delivery OTP, Notes, Order Date
```

### Error Responses

| HTTP Code | Meaning |
|---|---|
| 400 | Bad request — missing storeId, invalid sheetId, or missing 'name' column in sheet |
| 401 | Unauthorized — missing or invalid JWT/anon key |
| 404 | Store not found, or store has no Google Sheet linked |
| 500 | Server error — check Supabase Edge Function logs |

---

## Part 8 — Common Google Sheet Mistakes

| Mistake | Symptom | Fix |
|---|---|---|
| Sheet not published as CSV | Sync returns 0 products | File → Share → Publish to web → CSV |
| Wrong sheet ID | Sync fails with "no data" | Copy ID from URL: `.../d/{THIS_PART}/edit` |
| Header row has spaces | Columns not recognised | Remove spaces: `product name` → `product_name` or just `name` |
| Price column has `₹` prefix | Price parsed as 0, row skipped | Use plain numbers: `40` not `₹40` |
| Image URLs from Google Drive | Images broken in app | Use ImgBB or Cloudinary direct URLs |
| Comma in product name | CSV parsing splits the row | Wrap the value in quotes in the sheet: `"Tomatoes, Red"` |
| Category name typos | Products appear in wrong category | Use consistent names: always `Vegetables` not sometimes `Veggies` |
| MRP lower than price | Negative discount shown | Leave MRP blank or set MRP ≥ Price |
