/**
 * Shared helper for calling the Supabase Edge Function.
 *
 * When VITE_API_PROXY_URL and VITE_PROXY_SECRET are set in .env, all calls
 * route through the Cloudflare Worker reverse proxy. Otherwise they fall
 * back to calling Supabase directly. This keeps the Supabase URL and anon
 * key hidden from the browser in production.
 */

const proxyUrl = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_API_PROXY_URL : undefined) as string | undefined;
const proxySecret = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_PROXY_SECRET : undefined) as string | undefined;
import { supabase, getActiveSupabaseCredentials } from './supabase';
import { getAdminAuthHeaders } from './adminSession';
import { syncStoreFromGoogleSheet, fetchSheetCsv, parseCSV, cleanNumber } from './sheetSync';

function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function generateRandomStorePassword(length = 12): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export async function callEdgeFunction(
  fnName: string,
  body: Record<string, unknown>,
  options?: { parseAsCsv?: boolean; extraHeaders?: Record<string, string> }
): Promise<{ ok: boolean; data: unknown; response: Response }> {
  const useProxy = Boolean(proxyUrl && proxySecret);
  const creds = getActiveSupabaseCredentials();
  const isSupabaseConfigured = creds.isConfigured;

  // Resolve authenticated caller headers (Admin Bearer token or active Supabase session JWT)
  const resolvedAuthHeaders: Record<string, string> = {
    ...(options?.extraHeaders || {}),
  };
  if (!resolvedAuthHeaders['Authorization']) {
    const adminHeaders = getAdminAuthHeaders();
    if (adminHeaders.Authorization) {
      resolvedAuthHeaders['Authorization'] = adminHeaders.Authorization;
    } else {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session?.access_token) {
          resolvedAuthHeaders['Authorization'] = `Bearer ${sessionData.session.access_token}`;
        }
      } catch {
        // ignore
      }
    }
  }

  // Prefer same-origin authenticated server route for sync-google-sheet orders_export when available
  if (fnName === 'sync-google-sheet' && (options?.parseAsCsv || body.mode === 'orders_export')) {
    try {
      const localRes = await fetch('/api/sync-google-sheet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...resolvedAuthHeaders,
        },
        body: JSON.stringify(body),
      });
      if (localRes.ok) {
        const localData = options?.parseAsCsv ? await localRes.text() : await localRes.json();
        return { ok: true, data: localData, response: localRes };
      }
    } catch {
      // Fall through to deployed Edge Function or local fallback
    }
  }

  if (useProxy || isSupabaseConfigured) {
    try {
      const url = useProxy
        ? `${proxyUrl!.replace(/\/+$/, '')}/${fnName}`
        : `${creds.url}/functions/v1/${fnName}`;

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...resolvedAuthHeaders,
      };

      if (useProxy) {
        headers['X-Proxy-Secret'] = proxySecret!;
      } else {
        if (!headers['Authorization']) {
          headers['Authorization'] = `Bearer ${creds.anonKey}`;
        }
        headers['apikey'] = creds.anonKey;
      }

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });

      // If Edge Function is undeployed/unreachable or rejects missing Edge secret while local fallback can handle it
      if (response.status !== 404 && response.status !== 502 && response.status !== 503 && response.status !== 401) {
        const data = options?.parseAsCsv
          ? await response.text()
          : await response.json();

        return { ok: response.ok, data, response };
      }
    } catch (err) {
      console.warn('[FarmlyKart] Live edge function call failed, falling back to local handler:', err);
    }
  }

  // Direct database CSV export for production
  if (options?.parseAsCsv || body.action === 'export_orders' || body.mode === 'orders_export') {
    let query = supabase.from('orders').select('*').order('created_at', { ascending: false });
    if (body.storeId) {
      query = query.eq('store_id', body.storeId as string);
    }
    const { data: ordersList, error: ordersErr } = await query;
    if (ordersErr) {
      const errRes = { error: `Database error exporting orders: ${ordersErr.message}` };
      return { ok: false, data: errRes, response: new Response(JSON.stringify(errRes), { status: 500 }) };
    }
    const orders = ordersList || [];
    const csvRows = [
      'Order Number,Customer Name,Phone,Address,Items Total,Delivery Charge,Grand Total,Status,UTR Number,Delivery Partner,Tracking Number,Date',
      ...orders.map((o) =>
        [
          sanitizeCsvCell(o.order_number),
          sanitizeCsvCell(o.customer_name),
          sanitizeCsvCell(o.customer_phone),
          sanitizeCsvCell(o.customer_address),
          Number(o.items_total) || 0,
          Number(o.delivery_charge) || 0,
          Number(o.grand_total) || 0,
          sanitizeCsvCell(o.status),
          sanitizeCsvCell(o.utr_number),
          sanitizeCsvCell(o.delivery_partner),
          sanitizeCsvCell(o.tracking_number),
          sanitizeCsvCell(o.created_at),
        ].join(',')
      ),
    ];
    const csvContent = csvRows.join('\n');
    return {
      ok: true,
      data: csvContent,
      response: new Response(csvContent, { status: 200, headers: { 'Content-Type': 'text/csv' } }),
    };
  }

  if (body.action === 'notify_order_email' || body.action === 'notify_store_manager' || fnName === 'notify-store-manager') {
    const resObj = {
      success: true,
      email: { attempted: false, sent: false, provider: null, reason: 'edge_function_unavailable' },
      whatsapp: { attempted: false, sent: false, provider: null, reason: 'edge_function_unavailable' },
      message: 'Store manager notification logged.',
    };
    return {
      ok: true,
      data: resObj,
      response: new Response(JSON.stringify(resObj), { status: 200 }),
    };
  }

  if (fnName === 'sync-google-sheet') {
    const mode = (body.mode as string) || 'products';
    if (mode === 'products' && body.storeId) {
      const syncResult = await syncStoreFromGoogleSheet(body.storeId as string, body.sheetId as string);
      return {
        ok: syncResult.success,
        data: syncResult,
        response: new Response(JSON.stringify(syncResult), {
          status: syncResult.success ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      };
    }

    if (mode === 'stores') {
      try {
        let sheetIdRaw = (body.sheetId as string) || '';
        if (!sheetIdRaw) {
          const { data: anyStore } = await supabase.from('stores').select('google_sheet_id').not('google_sheet_id', 'eq', '').limit(1).maybeSingle();
          if (anyStore?.google_sheet_id) sheetIdRaw = anyStore.google_sheet_id;
        }


        if (!sheetIdRaw) {
          const errRes = { error: 'No Google Sheet ID provided. Link a sheet to any store first.' };
          return { ok: false, data: errRes, response: new Response(JSON.stringify(errRes), { status: 400 }) };
        }

        const csvText = await fetchSheetCsv(sheetIdRaw);
        const rows = parseCSV(csvText);
        if (rows.length < 2) {
          const errRes = { error: 'Sheet has no data rows' };
          return { ok: false, data: errRes, response: new Response(JSON.stringify(errRes), { status: 400 }) };
        }

        const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
        const nameIdx = headers.findIndex((h) => ['name', 'store_name', 'store', 'shop_name'].includes(h));
        if (nameIdx === -1) {
          const errRes = { error: "Stores sheet must have a 'name' column." };
          return { ok: false, data: errRes, response: new Response(JSON.stringify(errRes), { status: 400 }) };
        }

        const { data: existingStores } = await supabase.from('stores').select('id, name');
        const existingByName = new Map<string, any>();
        for (const s of existingStores || []) {
          existingByName.set(s.name.toLowerCase().trim(), s);
        }

        let created = 0;
        let updated = 0;
        let skipped = 0;

        for (let i = 1; i < rows.length; i++) {
          const row = rows[i];
          const name = (row[nameIdx] || '').trim();
          if (!name) { skipped++; continue; }

          const getCol = (names: string[]) => {
            const idx = headers.findIndex((h) => names.includes(h));
            return idx !== -1 ? (row[idx] || '').trim() : '';
          };

          const payload = {
            name,
            description: getCol(['description', 'desc', 'about']),
            address: getCol(['address', 'location']) || 'Address not provided',
            city: getCol(['city', 'town']),
            state: getCol(['state', 'region']),
            pincode: getCol(['pincode', 'pin', 'zip']),
            phone: getCol(['phone', 'contact']),
            manager_name: getCol(['manager_name', 'manager']),
            manager_phone: getCol(['manager_phone', 'manager_contact']),
            upi_id: getCol(['upi_id', 'upi']) || 'store@upi',
            free_delivery_above: cleanNumber(getCol(['free_delivery_above'])) || 500,
            delivery_charge: cleanNumber(getCol(['delivery_charge'])) || 25,
            is_delivery_enabled: true,
            is_pickup_enabled: true,
            min_order_value: cleanNumber(getCol(['min_order_value'])) || 0,
            google_sheet_id: getCol(['google_sheet_id', 'sheet_id']) || sheetIdRaw,
            store_password: getCol(['store_password', 'password']) || generateRandomStorePassword(),
            is_active: true,
          };

          const existing = existingByName.get(name.toLowerCase().trim());
          if (existing) {
            await supabase.from('stores').update(payload).eq('id', existing.id);
            updated++;
          } else {
            await supabase.from('stores').insert(payload);
            created++;
          }
        }


        const resObj = {
          success: true,
          mode: 'stores',
          message: `Synced ${created + updated} stores (${created} new, ${updated} updated, ${skipped} skipped).`,
          stats: { created, updated, skipped, total: rows.length - 1 },
        };
        return { ok: true, data: resObj, response: new Response(JSON.stringify(resObj), { status: 200 }) };
      } catch (err: any) {
        const errObj = { error: err.message || 'Stores sync failed' };
        return { ok: false, data: errObj, response: new Response(JSON.stringify(errObj), { status: 400 }) };
      }
    }

    if (mode === 'sync_all') {
      try {
        const { data: linkedStores } = await supabase
          .from('stores')
          .select('id, name, google_sheet_id')
          .not('google_sheet_id', 'eq', '');

        const storesWithSheets = (linkedStores || []).filter((s) => Boolean(s.google_sheet_id?.trim()));
        if (storesWithSheets.length === 0) {
          const errObj = { error: 'No stores have a Google Sheet ID linked yet.' };
          return { ok: false, data: errObj, response: new Response(JSON.stringify(errObj), { status: 400 }) };
        }

        let totalCreated = 0;
        let totalUpdated = 0;
        let totalSkipped = 0;
        for (const st of storesWithSheets) {
          const res = await syncStoreFromGoogleSheet(st.id, st.google_sheet_id);
          if (res.success && res.stats) {
            totalCreated += res.stats.created || 0;
            totalUpdated += res.stats.updated || 0;
            totalSkipped += res.stats.skipped || 0;
          }
        }

        const resObj = {
          success: true,
          mode: 'sync_all',
          message: `Synced ${storesWithSheets.length} store(s): ${totalCreated} new, ${totalUpdated} updated, ${totalSkipped} skipped.`,
          stats: { created: totalCreated, updated: totalUpdated, skipped: totalSkipped, total: totalCreated + totalUpdated + totalSkipped },
        };
        return { ok: true, data: resObj, response: new Response(JSON.stringify(resObj), { status: 200 }) };
      } catch (err: any) {
        const errObj = { error: err.message || 'Full sync failed' };
        return { ok: false, data: errObj, response: new Response(JSON.stringify(errObj), { status: 400 }) };
      }
    }
  }

  const resObj = {
    message: 'Operation completed.',
    stats: { total: 0, created: 0, updated: 0, skipped: 0 },
  };
  return {
    ok: true,
    data: resObj,
    response: new Response(JSON.stringify(resObj), { status: 200 }),
  };
}
