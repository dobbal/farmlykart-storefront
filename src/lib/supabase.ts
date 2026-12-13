import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { getAdminAuthHeaders, getAdminSessionToken } from './adminSession';

// Purge any legacy client-side database override keys from localStorage
if (typeof window !== 'undefined') {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        (key.startsWith('farmlykart_mock_db_') ||
          key.startsWith('farmlykart_mock_file_'))
      ) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

// In-memory unified credentials store (synchronized across all devices via server config)
let currentUrl = (
  (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_SUPABASE_URL : undefined) ||
  (typeof process !== 'undefined' && process.env ? process.env.VITE_SUPABASE_URL : undefined) ||
  ''
).trim();

let currentAnonKey = (
  (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_SUPABASE_ANON_KEY : undefined) ||
  (typeof process !== 'undefined' && process.env ? process.env.VITE_SUPABASE_ANON_KEY : undefined) ||
  ''
).trim();

let currentSource: 'environment' | 'shared_server_config' = 'environment';
let realSupabaseClient: SupabaseClient | null = null;
let initialSyncPromise: Promise<void> | null = null;

function decodeSupabaseJwtPayload(rawKey: string): Record<string, any> | null {
  try {
    const parts = rawKey.trim().split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const jsonStr = typeof atob === 'function' ? atob(padded) : '';
    return jsonStr ? JSON.parse(jsonStr) : null;
  } catch {
    return null;
  }
}

function normalizeSupabaseUrl(rawUrl: string, rawKey: string): string {
  const trimmedUrl = rawUrl.trim().replace(/\/+$/, '');
  const payload = decodeSupabaseJwtPayload(rawKey);
  const jwtRef =
    payload &&
    payload.iss === 'supabase' &&
    typeof payload.ref === 'string' &&
    /^[a-z0-9]{15,30}$/i.test(payload.ref)
      ? payload.ref.toLowerCase()
      : null;

  if (!trimmedUrl) {
    return jwtRef ? `https://${jwtRef}.supabase.co` : '';
  }

  try {
    const parsed = new URL(trimmedUrl);
    const host = parsed.hostname.toLowerCase();
    const supabaseMatches = host.match(/\.supabase\./g) || [];
    const hasMalformedSupabaseHost =
      supabaseMatches.length > 1 ||
      (host.includes('.supabase.') && !/^[a-z0-9-]+\.supabase\.(co|in|red)$/.test(host));

    if (hasMalformedSupabaseHost) {
      if (jwtRef && host.startsWith(jwtRef)) {
        return `https://${jwtRef}.supabase.co`;
      }
      const prefixMatch = host.match(/^([a-z0-9]{15,30})\.supabase\./);
      if (prefixMatch?.[1]) {
        return `https://${prefixMatch[1]}.supabase.co`;
      }
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return jwtRef ? `https://${jwtRef}.supabase.co` : trimmedUrl;
  }
}

export function getActiveSupabaseCredentials() {
  const rawKey = currentAnonKey.trim();
  const url = normalizeSupabaseUrl(currentUrl, rawKey);

  // Extract project ref from URL if possible
  let projectRef = '';
  try {
    const parsed = new URL(url);
    const hostParts = parsed.hostname.split('.');
    if (hostParts.length >= 3 && hostParts[1] === 'supabase') {
      projectRef = hostParts[0];
    }
  } catch {
    // ignore
  }

  // Key validation:
  const isJwt = Boolean(
    rawKey.startsWith('eyJ') &&
    rawKey.includes('.') &&
    rawKey.length > 50 &&
    !rawKey.startsWith('eyJ...your')
  );

  const jwtPayload = isJwt ? decodeSupabaseJwtPayload(rawKey) : null;
  const isServiceRole = Boolean(
    jwtPayload && String(jwtPayload.role || '').toLowerCase() === 'service_role'
  );

  const isPublishable = Boolean(
    rawKey.startsWith('sb_publishable_') || rawKey.startsWith('sb_anon_')
  );

  const isValidKey = (isJwt || isPublishable) && !isServiceRole;

  let keyIssue: string | null = null;
  if (!rawKey) {
    keyIssue = 'No Supabase Anon Key provided. Configure in environment or Admin Settings.';
  } else if (isServiceRole) {
    keyIssue = 'A Supabase service_role key cannot be used in the browser. Use the public "anon" key instead.';
  } else if (projectRef && rawKey.toLowerCase() === projectRef.toLowerCase()) {
    keyIssue = `You entered your project ref ("${projectRef}") instead of your Supabase Anon API Key. In your Supabase dashboard, go to Project Settings > API > Project API keys and copy the "anon public" key (starts with "eyJ").`;
  } else if (!isValidKey) {
    if (rawKey.length < 30) {
      keyIssue = `The key provided is too short (${rawKey.length} characters). Supabase anon keys are JWT tokens (starting with "eyJ...") or publishable keys (starting with "sb_publishable_").`;
    } else {
      keyIssue = 'Invalid Supabase key format. The anon key must be a valid JWT starting with "eyJ..." or a publishable key starting with "sb_publishable_".';
    }
  }

  const isConfigured = Boolean(
    url &&
    url.startsWith('http') &&
    !url.includes('your-project') &&
    isValidKey
  );

  return {
    url,
    anonKey: rawKey,
    projectRef,
    isValidKey,
    isConfigured,
    keyIssue,
    // LocalStorage override is completely eliminated so Desktop and Mobile stay 100% in sync
    isCustomOverride: currentSource === 'shared_server_config',
    source: currentSource,
  };
}

function rebuildSupabaseClient() {
  const creds = getActiveSupabaseCredentials();
  if (creds.isConfigured) {
    try {
      realSupabaseClient = createClient(creds.url, creds.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      });
      console.info('[FarmlyKart] Unified live Supabase client initialized:', creds.url, `(${currentSource})`);
    } catch (err) {
      console.warn('[FarmlyKart] Supabase initialization failed:', err);
      realSupabaseClient = null;
    }
  } else {
    realSupabaseClient = null;
    if (creds.keyIssue) {
      console.warn(`[FarmlyKart Supabase Diagnostic] ${creds.keyIssue}`);
    }
  }
}

// Initial synchronous client construction
rebuildSupabaseClient();

/**
 * Synchronizes the unified Supabase configuration from the server on startup.
 * If this browser had legacy credentials in localStorage (e.g. from desktop), it automatically
 * migrates them to the server config so Mobile and all other devices share the same credentials,
 * then permanently deletes the localStorage override keys.
 */
export async function syncUnifiedSupabaseConfig(): Promise<void> {
  if (typeof window === 'undefined') return;

  // 1. One-time migration: migrate legacy desktop localStorage credentials to the server config
  try {
    const legacyUrl = localStorage.getItem('farmlykart_supabase_url');
    const legacyKey = localStorage.getItem('farmlykart_supabase_anon_key');

    if (legacyUrl && legacyKey) {
      // Purge legacy browser localStorage credentials so they never override server config
      localStorage.removeItem('farmlykart_supabase_url');
      localStorage.removeItem('farmlykart_supabase_anon_key');

      if (getAdminSessionToken()) {
        await fetch('/api/supabase-config', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getAdminAuthHeaders(),
          },
          body: JSON.stringify({ url: legacyUrl.trim(), anonKey: legacyKey.trim() }),
        }).catch((e) => {
          console.warn('[FarmlyKart] Could not auto-migrate legacy credentials to server:', e);
        });
      }
    }
  } catch {
    // ignore
  }

  // 2. Fetch shared server configuration (so all devices use the exact same credentials)
  try {
    let res = await fetch('/api/supabase-config').catch(() => null);
    if (!res || !res.ok) {
      res = await fetch('/supabase-config.json').catch(() => null);
    }

    if (res && res.ok) {
      const data = await res.json();
      if (data.url && data.anonKey) {
        const normalizedUrl = normalizeSupabaseUrl(String(data.url), String(data.anonKey));
        const cleanKey = String(data.anonKey).trim();
        const changed = normalizedUrl !== currentUrl || cleanKey !== currentAnonKey;
        currentUrl = normalizedUrl;
        currentAnonKey = cleanKey;
        currentSource = data.source === 'shared_server_config' ? 'shared_server_config' : 'environment';
        rebuildSupabaseClient();

        if (changed) {
          broadcastTableUpdate('stores');
          broadcastTableUpdate('products');
          window.dispatchEvent(new CustomEvent('farmlykart_supabase_connected'));
        }
      }
    }
  } catch (err) {
    console.warn('[FarmlyKart] Supabase unified config sync failed:', err);
  }
}

export async function waitForSupabaseSync(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!initialSyncPromise) {
    initialSyncPromise = syncUnifiedSupabaseConfig();
  }
  await initialSyncPromise;
}

// Start synchronization in background immediately
if (typeof window !== 'undefined') {
  initialSyncPromise = syncUnifiedSupabaseConfig();
}

export function broadcastTableUpdate(table: string) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(`farmlykart_${table}_updated`));
    window.dispatchEvent(new CustomEvent('farmlykart_data_changed', { detail: { table } }));
  } catch {
    // ignore
  }
}

/**
 * Creates a disconnected fallback query builder that returns empty data with a clean descriptive error
 * when database credentials have not been configured yet.
 */
function createDisconnectedClient() {
  const disconnectedResponse = {
    data: [],
    error: { message: 'Database not connected. Please configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.' },
    count: 0,
    status: 503,
    statusText: 'Database Unconfigured',
  };

  const chainable: any = {
    select: () => chainable,
    insert: () => chainable,
    update: () => chainable,
    delete: () => chainable,
    upsert: () => chainable,
    eq: () => chainable,
    neq: () => chainable,
    gt: () => chainable,
    gte: () => chainable,
    lt: () => chainable,
    lte: () => chainable,
    like: () => chainable,
    ilike: () => chainable,
    is: () => chainable,
    in: () => chainable,
    contains: () => chainable,
    containedBy: () => chainable,
    range: () => chainable,
    order: () => chainable,
    limit: () => chainable,
    single: () => Promise.resolve({ data: null, error: disconnectedResponse.error }),
    maybeSingle: () => Promise.resolve({ data: null, error: null }),
    then: (onfulfilled?: any) => Promise.resolve(disconnectedResponse).then(onfulfilled),
  };

  return {
    from: () => chainable,
    storage: {
      from: () => ({
        upload: () => Promise.resolve({ data: null, error: disconnectedResponse.error }),
        getPublicUrl: () => ({ data: { publicUrl: '' } }),
      }),
    },
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  } as unknown as SupabaseClient;
}

/**
 * Dynamic Proxy client: Always routes queries to the currently active live Supabase client.
 * When server credentials sync, any query to supabase.from(...) immediately routes to the live client
 * without requiring full browser reload or breaking component references.
 */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = realSupabaseClient || createDisconnectedClient();
    const value = (client as any)[prop];
    if (typeof value === 'function') {
      return value.bind(client);
    }
    return value;
  },
});

/**
 * Diagnostic helpers
 */
export async function testSupabaseConnection(overrideUrl?: string, overrideKey?: string): Promise<{
  success: boolean;
  message: string;
  details: {
    storesCount?: number;
    productsCount?: number;
    ordersCount?: number;
    error?: string;
  };
}> {
  const creds = getActiveSupabaseCredentials();
  const testUrl = (overrideUrl || creds.url).trim();
  const testKey = (overrideKey || creds.anonKey).trim();

  if (!testUrl || !testKey) {
    return {
      success: false,
      message: 'Missing URL or Anon Key',
      details: { error: 'Please provide both Supabase URL and Anon Key.' },
    };
  }

  try {
    const testClient = createClient(testUrl, testKey);
    const { data: stores, error: storesError } = await testClient.from('stores').select('id, name').limit(5);

    if (storesError) {
      return {
        success: false,
        message: `Connection failed: ${storesError.message}`,
        details: { error: storesError.message },
      };
    }

    const { data: products } = await testClient.from('products').select('id, name').limit(5);
    const { data: orders } = await testClient.from('orders').select('id, order_number').limit(5);

    return {
      success: true,
      message: 'Supabase connection successful!',
      details: {
        storesCount: stores?.length ?? 0,
        productsCount: products?.length ?? 0,
        ordersCount: orders?.length ?? 0,
      },
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'Connection test threw an unexpected error',
      details: { error: err.message },
    };
  }
}

/**
 * Saves Supabase credentials globally to the server so that all devices (Desktop, Mobile, etc.)
 * connect to the exact same database. LocalStorage overrides are eliminated.
 */
export async function saveServerSupabaseCredentials(url: string, anonKey: string): Promise<boolean> {
  const cleanUrl = url.trim();
  const cleanKey = anonKey.trim();

  // Purge any residual local storage keys
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem('farmlykart_supabase_url');
      localStorage.removeItem('farmlykart_supabase_anon_key');
    } catch {
      // ignore
    }
  }

  currentUrl = cleanUrl;
  currentAnonKey = cleanKey;
  currentSource = 'shared_server_config';
  rebuildSupabaseClient();

  try {
    const res = await fetch('/api/supabase-config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAdminAuthHeaders(),
      },
      body: JSON.stringify({ url: cleanUrl, anonKey: cleanKey }),
    });

    broadcastTableUpdate('stores');
    broadcastTableUpdate('products');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('farmlykart_supabase_connected'));
    }

    return res.ok;
  } catch (err) {
    console.warn('[FarmlyKart] Failed to save credentials to server endpoint:', err);
    return false;
  }
}

/**
 * Resets the unified Supabase credentials back to default environment variables.
 */
export async function resetServerSupabaseCredentials(): Promise<boolean> {
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem('farmlykart_supabase_url');
      localStorage.removeItem('farmlykart_supabase_anon_key');
    } catch {
      // ignore
    }
  }

  currentUrl = (
    (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_SUPABASE_URL : undefined) ||
    (typeof process !== 'undefined' && process.env ? process.env.VITE_SUPABASE_URL : undefined) ||
    ''
  ).trim();

  currentAnonKey = (
    (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_SUPABASE_ANON_KEY : undefined) ||
    (typeof process !== 'undefined' && process.env ? process.env.VITE_SUPABASE_ANON_KEY : undefined) ||
    ''
  ).trim();

  currentSource = 'environment';
  rebuildSupabaseClient();

  try {
    await fetch('/api/supabase-config', {
      method: 'DELETE',
      headers: { ...getAdminAuthHeaders() },
    });
    broadcastTableUpdate('stores');
    broadcastTableUpdate('products');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('farmlykart_supabase_connected'));
    }
    return true;
  } catch {
    return false;
  }
}

// Backwards-compatible aliases
export const saveCustomSupabaseCredentials = saveServerSupabaseCredentials;
export const resetCustomSupabaseCredentials = resetServerSupabaseCredentials;

/**
 * Executes an insert query against Supabase with automatic schema adaptation.
 * If the database schema cache is missing newer columns (PostgREST error PGRST204:
 * "Could not find the 'xyz' column of 'stores' in the schema cache"), this helper
 * automatically strips the missing column and retries, ensuring operations succeed
 * on any Supabase database version without failing.
 */
export async function resilientInsert<T = any>(
  table: string,
  payload: Record<string, any>
): Promise<{ data: T | null; error: any }> {
  const workingPayload = { ...payload };
  const maxRetries = 10;
  let attempts = 0;

  while (attempts < maxRetries) {
    attempts++;
    const { data, error } = await supabase.from(table).insert(workingPayload).select().single();
    if (!error) {
      return { data: data as T, error: null };
    }

    if (error.code === 'PGRST204' || (error.message && error.message.includes('schema cache'))) {
      const match = error.message.match(/Could not find the '([^']+)' column/i);
      if (match && match[1] && match[1] in workingPayload) {
        const missingCol = match[1];
        console.warn(`[FarmlyKart ResilientDB] Missing column '${missingCol}' on table '${table}'. Retrying insert without it.`);
        delete workingPayload[missingCol];
        continue;
      }
    }

    return { data: null, error };
  }

  return { data: null, error: { message: 'Max schema adaptation retries exceeded' } };
}

/**
 * Executes an update query against Supabase with automatic schema adaptation for missing columns.
 */
export async function resilientUpdate<T = any>(
  table: string,
  matchColumn: string,
  matchValue: any,
  payload: Record<string, any>
): Promise<{ data: T | null; error: any }> {
  const workingPayload = { ...payload };
  const maxRetries = 10;
  let attempts = 0;

  while (attempts < maxRetries) {
    attempts++;
    const { data, error } = await supabase
      .from(table)
      .update(workingPayload)
      .eq(matchColumn, matchValue)
      .select()
      .maybeSingle();

    if (!error) {
      return { data: data as T, error: null };
    }

    if (error.code === 'PGRST204' || (error.message && error.message.includes('schema cache'))) {
      const match = error.message.match(/Could not find the '([^']+)' column/i);
      if (match && match[1] && match[1] in workingPayload) {
        const missingCol = match[1];
        console.warn(`[FarmlyKart ResilientDB] Missing column '${missingCol}' on table '${table}'. Retrying update without it.`);
        delete workingPayload[missingCol];
        continue;
      }
    }

    return { data: null, error };
  }

  return { data: null, error: { message: 'Max schema adaptation retries exceeded' } };
}

