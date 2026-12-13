import { supabase } from './supabase';
import type { Product } from './types';

export interface SyncStats {
  created: number;
  updated: number;
  skipped: number;
  total: number;
}

export interface SyncResult {
  success: boolean;
  message: string;
  stats?: SyncStats;
  errors?: string[];
  products?: Product[];
}

/**
 * Extracts Sheet ID, GID, and direct URLs from any Google Sheet URL or ID format.
 */
export function resolveSheetDetails(input: string): {
  sheetId: string;
  gid: string;
  candidateUrls: string[];
} | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  let sheetId = '';
  let gid = '0';
  let isPub = false;

  // Check for gid in URL query or hash
  const gidMatch = trimmed.match(/[?&#]gid=([0-9]+)/);
  if (gidMatch) {
    gid = gidMatch[1];
  }

  // Check for /d/e/2PACX-... published web format
  const pubMatch = trimmed.match(/\/d\/e\/([a-zA-Z0-9-_]+)/);
  if (pubMatch) {
    sheetId = pubMatch[1];
    isPub = true;
  } else {
    // Check for standard /d/1BxiMVs... format
    const stdMatch = trimmed.match(/\/d\/([a-zA-Z0-9-_]+)/);
    if (stdMatch && stdMatch[1] !== 'e') {
      sheetId = stdMatch[1];
    } else {
      // Plain ID
      sheetId = trimmed.split('/')[0].split('?')[0].split('#')[0];
    }
  }

  if (!sheetId) return null;

  const candidateUrls: string[] = [];

  if (isPub) {
    // If it's a published web URL
    candidateUrls.push(`https://docs.google.com/spreadsheets/d/e/${sheetId}/pub?output=csv${gid ? `&gid=${gid}` : ''}`);
    candidateUrls.push(`https://docs.google.com/spreadsheets/d/e/${sheetId}/pub?gid=${gid}&single=true&output=csv`);
  } else {
    // Standard Google Sheet URL
    candidateUrls.push(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gid ? `&gid=${gid}` : ''}`);
    candidateUrls.push(`https://docs.google.com/spreadsheets/d/${sheetId}/pub?output=csv${gid ? `&gid=${gid}` : ''}`);
    candidateUrls.push(`https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv${gid ? `&gid=${gid}` : ''}`);
  }

  // Also if the input itself is a direct CSV link
  if (trimmed.includes('output=csv') || trimmed.includes('format=csv')) {
    candidateUrls.unshift(trimmed);
  }

  return { sheetId, gid, candidateUrls };
}

/**
 * Fetch CSV text with direct fetch and CORS proxy fallbacks.
 */
export async function fetchSheetCsv(sheetInput: string): Promise<string> {
  const resolved = resolveSheetDetails(sheetInput);
  if (!resolved) {
    throw new Error('Invalid Google Sheet ID or URL. Please provide a valid Google Sheet link.');
  }

  let lastError: Error | null = null;

  // 1. Try candidate URLs directly
  for (const url of resolved.candidateUrls) {
    try {
      const response = await fetch(url, { headers: { Accept: 'text/csv,text/plain,*/*' } });
      if (response.ok) {
        const text = await response.text();
        if (text && text.trim().length > 10 && !text.includes('<!DOCTYPE html>') && !text.includes('<html')) {
          return text;
        }
      }
    } catch (err: any) {
      lastError = err;
    }
  }

  // 2. Fall back to CORS proxies for browser preview environments
  const primaryUrl = resolved.candidateUrls[0];
  const proxyUrls = [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(primaryUrl)}`,
    `https://corsproxy.io/?url=${encodeURIComponent(primaryUrl)}`,
  ];

  for (const pUrl of proxyUrls) {
    try {
      const response = await fetch(pUrl);
      if (response.ok) {
        const text = await response.text();
        if (text && text.trim().length > 10 && !text.includes('<!DOCTYPE html>') && !text.includes('<html')) {
          return text;
        }
      }
    } catch (err: any) {
      lastError = err;
    }
  }

  throw new Error(
    lastError?.message ||
    'Could not access the Google Sheet. Please ensure the sheet is publicly viewable (File > Share > Anyone with the link can view, or File > Share > Publish to web > CSV).'
  );
}

/**
 * Parses RFC-4180 CSV text into a matrix of rows and columns.
 */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i];
    const nextChar = normalized[i + 1];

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
        // Only push row if it contains non-empty fields
        if (currentRow.some((f) => f.trim().length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentField = '';
      } else {
        currentField += char;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((f) => f.trim().length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Cleans numerical inputs by removing currency symbols, spaces, commas, etc.
 */
export function cleanNumber(val: any): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const str = String(val).trim();
  if (!str) return 0;
  const cleaned = str.replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(cleaned);
  return isNaN(parsed) ? 0 : parsed;
}

function buildColMap(headers: string[], aliases: Record<string, string[]>): Record<string, number> {
  const map: Record<string, number> = {};
  for (const [canonical, alts] of Object.entries(aliases)) {
    for (let i = 0; i < headers.length; i++) {
      const h = headers[i];
      if (alts.includes(h)) {
        map[canonical] = i;
        break;
      }
    }
  }
  return map;
}

const PRODUCT_COLUMN_ALIASES: Record<string, string[]> = {
  name: ['name', 'product_name', 'item_name', 'item', 'product', 'title'],
  description: ['description', 'desc', 'details', 'about'],
  category: ['category', 'cat', 'type', 'product_type'],
  unit: ['unit', 'units', 'uom', 'measure', 'size', 'weight'],
  price: ['price', 'selling_price', 'sale_price', 'sp', 'rate', 'sell_price'],
  mrp: ['mrp', 'max_retail_price', 'original_price', 'marked_price', 'mp', 'listed_price', 'list_price'],
  stock: ['stock', 'quantity', 'qty', 'inventory', 'available'],
  image_url: ['image_url', 'image', 'img', 'photo', 'picture', 'img_url'],
  is_bulk_available: ['is_bulk_available', 'bulk_available', 'bulk_enabled', 'bulk', 'wholesale'],
  bulk_price: ['bulk_price', 'bulk_rate', 'wholesale_price'],
  bulk_min_qty: ['bulk_min_qty', 'bulk_qty', 'min_bulk_qty', 'bulk_minimum'],
};

/**
 * Sync products from parsed CSV into the Supabase / persistent database.
 */
export async function syncProductsFromCsv(csvText: string, storeId: string): Promise<SyncResult> {
  if (!storeId) {
    return { success: false, message: 'Store ID is required for product sync' };
  }

  const rows = parseCSV(csvText);
  if (rows.length < 2) {
    return { success: false, message: 'Sheet is empty or has no product rows' };
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const dataRows = rows.slice(1);

  const colMap = buildColMap(headers, PRODUCT_COLUMN_ALIASES);

  if (colMap.name === undefined) {
    return {
      success: false,
      message: "Sheet must have a 'name' (or 'product_name') column in row 1. Found headers: " + headers.join(', '),
    };
  }

  const getVal = (row: string[], col: string): string => {
    const idx = colMap[col];
    if (idx === undefined || idx >= row.length) return '';
    return (row[idx] || '').trim();
  };

  // Fetch existing store products
  const { data: existingProducts } = await supabase
    .from('products')
    .select('*')
    .eq('store_id', storeId);

  const existingByName = new Map<string, Product>();
  for (const p of existingProducts || []) {
    existingByName.set(p.name.toLowerCase().trim(), p);
  }

  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors: string[] = [];
  const processedProducts: Product[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const rowNum = i + 2;
    const name = getVal(row, 'name');

    if (!name) {
      skipped++;
      continue;
    }

    const price = cleanNumber(getVal(row, 'price'));
    if (price <= 0) {
      errors.push(`Row ${rowNum}: Product "${name}" skipped because price must be greater than 0.`);
      skipped++;
      continue;
    }

    const rawMrp = cleanNumber(getVal(row, 'mrp'));
    const mrp = rawMrp >= price ? rawMrp : price;
    const stock = cleanNumber(getVal(row, 'stock'));
    const unit = getVal(row, 'unit') || 'kg';
    const category = getVal(row, 'category') || 'Other';
    const description = getVal(row, 'description') || '';
    const imageUrl = getVal(row, 'image_url') || '';

    const bulkPrice = cleanNumber(getVal(row, 'bulk_price'));
    const bulkMinQty = cleanNumber(getVal(row, 'bulk_min_qty'));
    const isBulk = Boolean(
      getVal(row, 'is_bulk_available').toLowerCase() === 'true' ||
      getVal(row, 'is_bulk_available') === '1' ||
      (bulkPrice > 0 && bulkMinQty > 0)
    );

    const payload = {
      name,
      description,
      category,
      unit,
      price,
      mrp,
      stock,
      image_url: imageUrl,
      store_id: storeId,
      is_active: true,
      is_bulk_available: isBulk,
      bulk_price: bulkPrice > 0 ? bulkPrice : 0,
      bulk_min_qty: bulkMinQty > 0 ? bulkMinQty : 0,
    };

    const existing = existingByName.get(name.toLowerCase().trim());

    if (existing) {
      const { error } = await supabase
        .from('products')
        .update(payload)
        .eq('id', existing.id);

      if (error) {
        errors.push(`Row ${rowNum}: Failed to update "${name}": ${error.message}`);
      } else {
        updated++;
        processedProducts.push({ ...(existing as Product), ...payload });
      }
    } else {
      const { data, error } = await supabase
        .from('products')
        .insert(payload);

      if (error) {
        errors.push(`Row ${rowNum}: Failed to create "${name}": ${error.message}`);
      } else {
        created++;
        if (data) processedProducts.push(data as Product);
      }
    }
  }

  const message = `Synced ${created + updated} products (${created} new, ${updated} updated, ${skipped} skipped).`;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('farmlykart_products_updated'));
  }

  return {
    success: true,
    message,
    stats: { created, updated, skipped, total: dataRows.length },
    errors: errors.length > 0 ? errors : undefined,
    products: processedProducts,
  };
}

/**
 * Performs end-to-end sync for a store by fetching its Google Sheet and saving products.
 */
export async function syncStoreFromGoogleSheet(
  storeId: string,
  explicitSheetInput?: string
): Promise<SyncResult> {
  let sheetSource = explicitSheetInput?.trim();

  // If no explicit sheet passed, fetch store's configured google_sheet_id
  if (!sheetSource) {
    const { data: store, error } = await supabase
      .from('stores')
      .select('id, name, google_sheet_id')
      .eq('id', storeId)
      .maybeSingle();

    if (error || !store) {
      return { success: false, message: 'Store not found' };
    }

    if (!store.google_sheet_id || !store.google_sheet_id.trim()) {
      return {
        success: false,
        message: 'No Google Sheet linked to this store. Add a Google Sheet link or ID in store settings first.',
      };
    }

    sheetSource = store.google_sheet_id.trim();
  }

  if (!sheetSource) {
    return { success: false, message: 'No Google Sheet link or ID available.' };
  }

  try {
    const csvText = await fetchSheetCsv(sheetSource);
    return await syncProductsFromCsv(csvText, storeId);
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'Failed to fetch or parse Google Sheet products.',
    };
  }
}

/**
 * Official CSV template header structure for production product catalog synchronization.
 */
export const PRODUCT_CATALOG_CSV_TEMPLATE = `name,category,unit,price,mrp,stock,description,image_url,is_bulk_available,bulk_price,bulk_min_qty
`;
export const SAMPLE_FARMER_CATALOG_CSV = PRODUCT_CATALOG_CSV_TEMPLATE;
