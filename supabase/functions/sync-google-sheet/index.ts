import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

function getAllowedOrigins(): string[] {
  const raw = Deno.env.get('ALLOWED_ORIGINS') || '';
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function getCorsHeaders(req: Request): Record<string, string> {
  const requestOrigin = (req.headers.get('Origin') || '').trim();
  const allowedOrigins = getAllowedOrigins();
  let allowOrigin = '';

  if (allowedOrigins.length > 0) {
    if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
      allowOrigin = requestOrigin;
    }
  } else if (requestOrigin) {
    try {
      const parsed = new URL(requestOrigin);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        allowOrigin = parsed.origin;
      }
    } catch {
      allowOrigin = '';
    }
  }

  return {
    ...(allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey, X-Admin-Secret, X-Proxy-Secret',
  };
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

async function verifySignedAdminToken(token: string): Promise<boolean> {
  const secret = (Deno.env.get('ADMIN_SESSION_SECRET') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!secret) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [body, sig] = parts;
  if (!body || !sig || !/^[a-f0-9]{64}$/i.test(sig)) return false;

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
    const expectedHex = Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    if (!timingSafeEqualStr(expectedHex, sig.toLowerCase())) return false;

    const padded = body.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (body.length % 4)) % 4);
    const parsed = JSON.parse(atob(padded));
    return Boolean(
      parsed &&
        parsed.v === 1 &&
        parsed.exp &&
        Date.now() <= Number(parsed.exp) &&
        (parsed.role === 'admin' || parsed.role === 'store_manager')
    );
  } catch {
    return false;
  }
}

async function verifyAuthorizedCaller(
  req: Request,
  supabase: ReturnType<typeof createClient>
): Promise<{ ok: boolean; error?: string }> {
  const configuredSecret = (Deno.env.get('ADMIN_SYNC_SECRET') || '').trim();
  const providedSecret = (req.headers.get('X-Admin-Secret') || '').trim();
  if (configuredSecret && providedSecret && timingSafeEqualStr(providedSecret, configuredSecret)) {
    return { ok: true };
  }

  const authHeader = (req.headers.get('Authorization') || '').trim();
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, error: 'Missing Authorization Bearer token or X-Admin-Secret.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, error: 'Empty Authorization token.' };
  }

  // Accept server-signed Admin / Store Manager Bearer token
  if (await verifySignedAdminToken(token)) {
    return { ok: true };
  }

  // Reject bare anon key; require an authenticated Supabase user JWT
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user?.id) {
    return { ok: false, error: 'Unauthorized caller. Sign in with a valid user session or provide X-Admin-Secret.' };
  }
  return { ok: true };
}

interface SyncRequest {
  mode: 'products' | 'stores' | 'orders_export' | 'sync_all';
  storeId?: string;
  sheetId?: string;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const authCheck = await verifyAuthorizedCaller(req, supabase);
    if (!authCheck.ok) {
      return json({ error: authCheck.error || 'Unauthorized' }, 401, corsHeaders);
    }

    const body: SyncRequest = await req.json();
    const mode = body.mode || 'products';

    if (mode === 'orders_export') {
      return await handleOrdersExport(supabase, body, corsHeaders);
    } else if (mode === 'stores') {
      return await handleStoresSync(supabase, body, corsHeaders);
    } else if (mode === 'sync_all') {
      return await handleSyncAll(supabase, body, corsHeaders);
    } else {
      return await handleProductsSync(supabase, body, corsHeaders);
    }
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Sync failed' }, 500, corsHeaders);
  }
});

// ---------------------------------------------------------------------------
// Sheet ID / URL helpers (strictly restricted to docs.google.com)
// ---------------------------------------------------------------------------

const VALID_SHEET_ID_RE = /^[a-zA-Z0-9_-]{10,120}$/;

function resolveSheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname.toLowerCase() !== 'docs.google.com') {
        return null;
      }
    } catch {
      return null;
    }
  }

  // Handle /d/e/2PACX-... published web format
  const pubMatch = trimmed.match(/\/d\/e\/([a-zA-Z0-9_-]{10,120})/);
  if (pubMatch?.[1] && VALID_SHEET_ID_RE.test(pubMatch[1])) return pubMatch[1];

  // Handle /d/{id} standard format
  if (trimmed.includes('/d/')) {
    const match = trimmed.match(/\/d\/([a-zA-Z0-9_-]{10,120})/);
    if (match?.[1] && match[1] !== 'e' && VALID_SHEET_ID_RE.test(match[1])) return match[1];
    return null;
  }

  const candidate = trimmed.split('/')[0].split('?')[0].split('#')[0];
  return VALID_SHEET_ID_RE.test(candidate) ? candidate : null;
}

function resolveGid(input: string): string | undefined {
  const gidMatch = input.match(/[?&#]gid=([0-9]{1,20})/);
  return gidMatch ? gidMatch[1] : undefined;
}

function buildCsvUrl(sheetIdOrUrl: string, gid?: string): string | null {
  const trimmed = sheetIdOrUrl.trim();
  const sheetId = resolveSheetId(trimmed);
  if (!sheetId) return null;

  const extractedGid = gid && /^[0-9]{1,20}$/.test(gid) ? gid : resolveGid(trimmed);
  const isPub = trimmed.includes('/d/e/') || sheetId.startsWith('2PACX-');

  if (isPub) {
    return `https://docs.google.com/spreadsheets/d/e/${encodeURIComponent(sheetId)}/pub?output=csv${extractedGid ? `&gid=${encodeURIComponent(extractedGid)}` : ''}`;
  }
  const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=csv`;
  return extractedGid ? `${base}&gid=${encodeURIComponent(extractedGid)}` : base;
}

function cleanNumber(val: unknown): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const str = String(val).trim();
  if (!str) return 0;
  const cleaned = str.replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(cleaned);
  return isNaN(parsed) ? 0 : parsed;
}

// ---------------------------------------------------------------------------
// Mode: products
// ---------------------------------------------------------------------------

async function handleProductsSync(
  supabase: ReturnType<typeof createClient>,
  body: SyncRequest,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const storeId = body.storeId;
  if (!storeId) {
    return json({ error: 'storeId is required' }, 400, corsHeaders);
  }

  const { data: store, error: storeError } = await supabase
    .from('stores')
    .select('id, name, google_sheet_id')
    .eq('id', storeId)
    .maybeSingle();

  if (storeError || !store) {
    return json({ error: 'Store not found' }, 404, corsHeaders);
  }

  if (!store.google_sheet_id) {
    return json({ error: 'No Google Sheet linked to this store. Add a Sheet ID in the store settings first.' }, 400, corsHeaders);
  }

  const csvUrl = buildCsvUrl(store.google_sheet_id);
  if (!csvUrl) {
    return json({ error: 'Invalid Google Sheet ID or URL. Only docs.google.com sheets are allowed.' }, 400, corsHeaders);
  }

  const csvText = await fetchCsv(csvUrl);
  if (csvText === null) {
    return json({ error: 'Failed to fetch Google Sheet. Make sure it is publicly viewable (File > Share > Anyone with the link).' }, 502, corsHeaders);
  }

  const rows = parseCSV(csvText);
  if (rows.length < 2) {
    return json({ error: 'Sheet is empty or has no data rows' }, 400, corsHeaders);
  }

  const headers = rows[0].map((h: string) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const dataRows = rows.slice(1);

  const colMap = buildColMap(headers, {
    name: ['name', 'product_name', 'item_name', 'item', 'product', 'title'],
    description: ['description', 'desc', 'details', 'about'],
    category: ['category', 'cat', 'type', 'product_type'],
    unit: ['unit', 'units', 'uom', 'measure', 'size', 'weight'],
    price: ['price', 'selling_price', 'sale_price', 'sp', 'rate', 'sell_price'],
    mrp: ['mrp', 'max_retail_price', 'original_price', 'marked_price', 'mp', 'listed_price', 'list_price'],
    stock: ['stock', 'quantity', 'qty', 'inventory', 'available'],
    image_url: ['image_url', 'image', 'photo', 'img', 'picture', 'img_url'],
    is_bulk_available: ['is_bulk_available', 'bulk_available', 'bulk_enabled', 'bulk', 'wholesale'],
    bulk_price: ['bulk_price', 'bulk_rate', 'wholesale_price'],
    bulk_min_qty: ['bulk_min_qty', 'bulk_qty', 'min_bulk_qty', 'bulk_minimum'],
  });

  if (colMap.name === undefined) {
    return json({ error: "Sheet must have a 'name' (or 'product_name') column" }, 400, corsHeaders);
  }

  const { data: existingProducts } = await supabase
    .from('products')
    .select('id, name')
    .eq('store_id', storeId);

  const existingByName: Record<string, string> = {};
  for (const p of existingProducts || []) {
    existingByName[p.name.toLowerCase().trim()] = p.id;
  }

  let updated = 0, created = 0, skipped = 0;
  const errors: string[] = [];
  const getVal = makeGetter(colMap);

  for (const row of dataRows) {
    const name = getVal(row, 'name');
    if (!name) { skipped++; continue; }

    const price = cleanNumber(getVal(row, 'price'));
    if (price <= 0) { errors.push(`Row skipped: "${name}" has no valid price`); skipped++; continue; }

    const rawMrp = cleanNumber(getVal(row, 'mrp'));
    const mrp = rawMrp >= price ? rawMrp : price;
    const stock = cleanNumber(getVal(row, 'stock'));
    const bulkPrice = cleanNumber(getVal(row, 'bulk_price'));
    const bulkMinQty = cleanNumber(getVal(row, 'bulk_min_qty'));
    const isBulk = Boolean(
      getVal(row, 'is_bulk_available').toLowerCase() === 'true' ||
      getVal(row, 'is_bulk_available') === '1' ||
      (bulkPrice > 0 && bulkMinQty > 0)
    );

    const payload = {
      name,
      description: getVal(row, 'description'),
      category: getVal(row, 'category') || 'Other',
      unit: getVal(row, 'unit') || 'kg',
      price,
      mrp,
      stock,
      image_url: getVal(row, 'image_url'),
      is_active: true,
      is_bulk_available: isBulk,
      bulk_price: bulkPrice > 0 ? bulkPrice : 0,
      bulk_min_qty: bulkMinQty > 0 ? bulkMinQty : 0,
    };

    const existingId = existingByName[name.toLowerCase().trim()];
    if (existingId) {
      const { error: e } = await supabase.from('products').update(payload).eq('id', existingId);
      if (e) errors.push(`Failed to update "${name}": ${e.message}`);
      else updated++;
    } else {
      const { error: e } = await supabase.from('products').insert({ ...payload, store_id: storeId });
      if (e) errors.push(`Failed to create "${name}": ${e.message}`);
      else created++;
    }
  }

  return json(
    {
      success: true,
      mode: 'products',
      message: `Synced ${created + updated} products (${created} new, ${updated} updated, ${skipped} skipped)`,
      stats: { created, updated, skipped, total: dataRows.length },
      errors: errors.length > 0 ? errors : undefined,
    },
    200,
    corsHeaders
  );
}

// ---------------------------------------------------------------------------
// Mode: stores
// ---------------------------------------------------------------------------

async function handleStoresSync(
  supabase: ReturnType<typeof createClient>,
  body: SyncRequest,
  corsHeaders: Record<string, string>
): Promise<Response> {
  let sheetIdRaw = body.sheetId || '';

  if (!sheetIdRaw) {
    const { data: anyStore } = await supabase
      .from('stores')
      .select('google_sheet_id')
      .not('google_sheet_id', 'eq', '')
      .limit(1)
      .maybeSingle();
    if (anyStore?.google_sheet_id) sheetIdRaw = anyStore.google_sheet_id;
  }

  if (!sheetIdRaw) {
    return json({ error: 'No Google Sheet ID provided. Link a sheet to any store first, or pass sheetId in the request.' }, 400, corsHeaders);
  }

  const sheetId = resolveSheetId(sheetIdRaw);
  if (!sheetId) {
    return json({ error: 'Invalid Google Sheet ID or URL. Only docs.google.com sheets are allowed.' }, 400, corsHeaders);
  }

  const candidateGids = ['1', '0', '2'];
  let csvText: string | null = null;
  let usedGid = '';

  for (const gid of candidateGids) {
    const url = buildCsvUrl(sheetId, gid);
    if (!url) continue;
    const text = await fetchCsv(url);
    if (text && text.length > 10) {
      const firstLine = text.split('\n')[0].toLowerCase();
      if (firstLine.includes('store') || firstLine.includes('name') || firstLine.includes('address')) {
        csvText = text;
        usedGid = gid;
        break;
      }
    }
  }

  if (!csvText) {
    const fallbackUrl = buildCsvUrl(sheetId);
    csvText = fallbackUrl ? await fetchCsv(fallbackUrl) : null;
    if (csvText) usedGid = 'default';
  }

  if (!csvText) {
    return json({ error: "Could not fetch a 'Stores' tab from the sheet. Make sure the sheet is publicly viewable." }, 502, corsHeaders);
  }

  const rows = parseCSV(csvText);
  if (rows.length < 2) {
    return json({ error: 'Stores tab is empty or has no data rows' }, 400, corsHeaders);
  }

  const headers = rows[0].map((h: string) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const dataRows = rows.slice(1);

  const colMap = buildColMap(headers, {
    name: ['name', 'store_name', 'store'],
    description: ['description', 'desc'],
    address: ['address', 'location', 'store_address'],
    city: ['city', 'town'],
    state: ['state', 'region', 'province'],
    pincode: ['pincode', 'pin', 'zip', 'zipcode'],
    phone: ['phone', 'store_phone', 'contact'],
    manager_name: ['manager_name', 'manager', 'mgr_name'],
    manager_phone: ['manager_phone', 'mgr_phone', 'manager_contact'],
    upi_id: ['upi_id', 'upi', 'vpa', 'payment_id'],
    logo_url: ['logo_url', 'logo', 'store_image', 'image', 'store_logo'],
    banner_url: ['banner_url', 'banner', 'cover', 'cover_image'],
    free_delivery_above: ['free_delivery_above', 'free_above', 'min_free_delivery'],
    delivery_charge: ['delivery_charge', 'delivery_fee', 'shipping_charge'],
    is_delivery_enabled: ['is_delivery_enabled', 'delivery_enabled', 'delivery', 'home_delivery'],
    is_pickup_enabled: ['is_pickup_enabled', 'pickup_enabled', 'pickup', 'store_pickup'],
    min_order_value: ['min_order_value', 'minimum_order', 'min_order', 'minimum_value'],
    store_password: ['store_password', 'password', 'store_pass'],
    google_sheet_id: ['google_sheet_id', 'sheet_id'],
    is_active: ['is_active', 'active', 'status'],
  });

  if (colMap.name === undefined) {
    return json({ error: "Stores tab must have a 'name' (or 'store_name') column" }, 400, corsHeaders);
  }

  const { data: existingStores } = await supabase.from('stores').select('id, name');
  const existingByName: Record<string, string> = {};
  for (const s of existingStores || []) {
    existingByName[s.name.toLowerCase().trim()] = s.id;
  }

  let updated = 0, created = 0, skipped = 0;
  const errors: string[] = [];
  const getVal = makeGetter(colMap);

  for (const row of dataRows) {
    const name = getVal(row, 'name');
    if (!name) { skipped++; continue; }

    const strToBool = (v: string): boolean =>
      v === '' || v.toLowerCase() === 'true' || v === '1' || v.toLowerCase() === 'yes' || v.toLowerCase() === 'active';

    const payload: Record<string, unknown> = {
      name,
      description: getVal(row, 'description'),
      address: getVal(row, 'address') || 'Address not provided',
      city: getVal(row, 'city'),
      state: getVal(row, 'state'),
      pincode: getVal(row, 'pincode'),
      phone: getVal(row, 'phone'),
      manager_name: getVal(row, 'manager_name'),
      manager_phone: getVal(row, 'manager_phone'),
      upi_id: getVal(row, 'upi_id'),
      logo_url: getVal(row, 'logo_url'),
      banner_url: getVal(row, 'banner_url'),
      free_delivery_above: parseFloat(getVal(row, 'free_delivery_above')) || 500,
      delivery_charge: parseFloat(getVal(row, 'delivery_charge')) || 25,
      is_delivery_enabled: strToBool(getVal(row, 'is_delivery_enabled')),
      is_pickup_enabled: strToBool(getVal(row, 'is_pickup_enabled')),
      min_order_value: parseFloat(getVal(row, 'min_order_value')) || 0,
      google_sheet_id: getVal(row, 'google_sheet_id') || sheetId,
      is_active: strToBool(getVal(row, 'is_active')),
    };

    const providedPass = getVal(row, 'store_password');
    if (providedPass) {
      payload.store_password = providedPass;
    }

    const existingId = existingByName[name.toLowerCase().trim()];
    if (existingId) {
      const { error: e } = await supabase.from('stores').update(payload).eq('id', existingId);
      if (e) errors.push(`Failed to update store "${name}": ${e.message}`);
      else updated++;
    } else {
      const { error: e } = await supabase.from('stores').insert(payload);
      if (e) errors.push(`Failed to create store "${name}": ${e.message}`);
      else created++;
    }
  }

  return json(
    {
      success: true,
      mode: 'stores',
      message: `Synced ${created + updated} stores (${created} new, ${updated} updated, ${skipped} skipped) from tab gid=${usedGid}`,
      stats: { created, updated, skipped, total: dataRows.length },
      errors: errors.length > 0 ? errors : undefined,
    },
    200,
    corsHeaders
  );
}

// ---------------------------------------------------------------------------
// Mode: sync_all
// ---------------------------------------------------------------------------

async function handleSyncAll(
  supabase: ReturnType<typeof createClient>,
  body: SyncRequest,
  corsHeaders: Record<string, string>
): Promise<Response> {
  let sheetIdRaw = body.sheetId || '';

  if (!sheetIdRaw) {
    const { data: anyStore } = await supabase
      .from('stores')
      .select('google_sheet_id')
      .not('google_sheet_id', 'eq', '')
      .limit(1)
      .maybeSingle();
    if (anyStore?.google_sheet_id) sheetIdRaw = anyStore.google_sheet_id;
  }

  if (!sheetIdRaw) {
    return json({ error: 'No Google Sheet ID provided. Link a sheet to any store first, or pass sheetId in the request.' }, 400, corsHeaders);
  }

  const sheetId = resolveSheetId(sheetIdRaw);
  if (!sheetId) {
    return json({ error: 'Invalid Google Sheet ID or URL. Only docs.google.com sheets are allowed.' }, 400, corsHeaders);
  }

  const results: Record<string, unknown> = {};
  const errors: string[] = [];

  const storesCsvUrl = buildCsvUrl(sheetId, '1');
  const storesCsv = storesCsvUrl ? await fetchCsv(storesCsvUrl) : null;
  if (storesCsv && storesCsv.length > 10) {
    const firstLine = storesCsv.split('\n')[0].toLowerCase();
    if (firstLine.includes('store') || firstLine.includes('address')) {
      const storesBody: SyncRequest = { mode: 'stores', sheetId };
      const storesResult = await handleStoresSync(supabase, storesBody, corsHeaders);
      const storesJson = await storesResult.json();
      results.stores = storesJson;
      if (storesJson.errors) errors.push(...storesJson.errors);
    }
  }

  const { data: stores } = await supabase
    .from('stores')
    .select('id, name, google_sheet_id')
    .not('google_sheet_id', 'eq', '');

  const productResults: Record<string, unknown> = {};
  for (const store of stores || []) {
    const storeSheetId = resolveSheetId(store.google_sheet_id);
    if (storeSheetId !== sheetId) continue;

    const productsCsvUrl = buildCsvUrl(storeSheetId);
    const productsCsv = productsCsvUrl ? await fetchCsv(productsCsvUrl) : null;
    if (productsCsv && productsCsv.length > 10) {
      const firstLine = productsCsv.split('\n')[0].toLowerCase();
      if (firstLine.includes('price') || firstLine.includes('product') || firstLine.includes('item')) {
        const productsBody: SyncRequest = { mode: 'products', storeId: store.id };
        const productsResult = await handleProductsSync(supabase, productsBody, corsHeaders);
        const productsJson = await productsResult.json();
        productResults[store.name] = productsJson;
        if (productsJson.errors) errors.push(...productsJson.errors);
      }
    }
  }
  results.products = productResults;

  const storesData = results.stores as Record<string, unknown> | undefined;
  const storesMsg = storesData?.message || 'Stores tab not found';
  const productCount = Object.keys(productResults).length;

  return json(
    {
      success: true,
      mode: 'sync_all',
      message: `Full sync complete. ${storesMsg}. Products synced for ${productCount} store(s).`,
      results,
      errors: errors.length > 0 ? errors : undefined,
    },
    200,
    corsHeaders
  );
}

// ---------------------------------------------------------------------------
// Mode: orders_export
// ---------------------------------------------------------------------------

async function handleOrdersExport(
  supabase: ReturnType<typeof createClient>,
  body: SyncRequest,
  corsHeaders: Record<string, string>
): Promise<Response> {
  let orderQuery = supabase
    .from('orders')
    .select(`
    order_number, customer_name, customer_phone, customer_address, customer_pincode,
    items_total, delivery_charge, grand_total, utr_number, status, delivery_otp, notes,
    created_at, updated_at,
    store:stores(name),
    items:order_items(product_name, unit, price, quantity, line_total)
  `)
    .order('created_at', { ascending: false });

  if (body.storeId) {
    orderQuery = orderQuery.eq('store_id', body.storeId);
  }

  const { data: orders, error } = await orderQuery;

  if (error) {
    return json({ error: `Failed to fetch orders: ${error.message}` }, 500, corsHeaders);
  }

  const csvLines: string[] = [];
  csvLines.push(
    [
      'Order Number', 'Store', 'Customer Name', 'Customer Phone', 'Customer Address',
      'Pincode', 'Items', 'Item Total', 'Delivery Charge', 'Grand Total',
      'UTR Number', 'Status', 'Delivery OTP', 'Notes', 'Order Date',
    ]
      .map(csvEscape)
      .join(',')
  );

  for (const order of orders || []) {
    const storeName = (order as Record<string, unknown>).store
      ? (order as Record<string, { name?: string }>).store?.name || ''
      : '';
    const items = ((order as Record<string, unknown>).items as Array<Record<string, unknown>>) || [];
    const itemsStr = items.map((it) => `${it.product_name} x${it.quantity} ${it.unit}`).join('; ');

    csvLines.push(
      [
        order.order_number,
        storeName,
        order.customer_name,
        order.customer_phone,
        order.customer_address,
        order.customer_pincode,
        itemsStr,
        String(order.items_total),
        String(order.delivery_charge),
        String(order.grand_total),
        order.utr_number || '',
        order.status,
        order.delivery_otp || '',
        (order.notes || '').replace(/[\n\r]/g, ' '),
        new Date(order.created_at).toLocaleString('en-IN'),
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  return new Response(csvLines.join('\n'), {
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="farmlykart_orders_${Date.now()}.csv"`,
    },
  });
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function json(data: unknown, status = 200, corsHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function buildColMap(headers: string[], aliases: Record<string, string[]>): Record<string, number> {
  const map: Record<string, number> = {};
  for (const [canonical, alts] of Object.entries(aliases)) {
    for (let i = 0; i < headers.length; i++) {
      if (alts.includes(headers[i])) {
        map[canonical] = i;
        break;
      }
    }
  }
  return map;
}

function makeGetter(colMap: Record<string, number>) {
  return (row: string[], col: string): string => {
    const idx = colMap[col];
    if (idx === undefined || idx >= row.length) return '';
    return (row[idx] || '').trim();
  };
}

async function fetchCsv(url: string): Promise<string | null> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'docs.google.com') {
      return null;
    }
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function csvEscape(val: unknown): string {
  if (val === null || val === undefined) return '""';
  const raw = String(val);
  // Neutralize spreadsheet formula triggers (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentField += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentField);
        currentField = '';
      } else if (char === '\n') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else if (char === '\r') {
        // skip
      } else {
        currentField += char;
      }
    }
  }

  if (currentField || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}
