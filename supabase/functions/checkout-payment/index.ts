// FarmlyKart — Authenticated Server-Side Checkout & Payment Edge Function
// Verifies customer Supabase Auth JWT, computes authoritative order totals from DB,
// initiates payment gateway orders, cryptographically verifies payments, and persists
// customers/orders/order_items strictly on the server (zero direct browser order writes).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

type PaymentProviderId = 'razorpay' | 'cashfree' | 'stripe' | 'phonepe' | 'payu';

interface RequestedItem {
  productId: string;
  quantity: number;
}

interface DeliveryDetails {
  name: string;
  phone: string;
  email?: string;
  address: string;
  pincode?: string;
  notes?: string;
}

interface CheckoutTokenPayload {
  v: 1;
  userId: string;
  userEmail: string;
  orderNumber: string;
  provider: PaymentProviderId;
  gatewayOrderId: string;
  storeId: string;
  storeName: string;
  defaultDeliveryPartner: string;
  amountPaise: number;
  breakdown: {
    itemsTotal: number;
    deliveryFee: number;
    deliveryLabel: string;
    isDeliveryIncluded: boolean;
    amountNeededForFreeDelivery: number;
    convenienceFee: number;
    convenienceLabel: string;
    isConvenienceIncluded: boolean;
    convenienceWaived: boolean;
    paymentPlatformFee: number;
    paymentPlatformLabel: string;
    isPaymentPlatformIncluded: boolean;
    grandTotal: number;
  };
  items: Array<{
    productId: string;
    productName: string;
    unit: string;
    price: number;
    quantity: number;
    lineTotal: number;
  }>;
  delivery: DeliveryDetails;
  exp: number;
}

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = (req.headers.get('origin') || '').trim();
  const configured = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  let allowedOrigin = '';
  if (configured.length > 0) {
    if (origin && configured.includes(origin)) {
      allowedOrigin = origin;
    }
  } else if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        allowedOrigin = parsed.origin;
      }
    } catch {
      allowedOrigin = '';
    }
  }

  return {
    ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-auth-provider, x-proxy-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

function jsonResponse(req: Request, body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      'Content-Type': 'application/json',
    },
  });
}

function roundMoney(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function generateOrderNumber(): string {
  const now = new Date();
  const datePart = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  const rand = ((bytes[0] << 16) | (bytes[1] << 8) | bytes[2]) % 10000;
  return `FK-${datePart}-${String(rand).padStart(4, '0')}`;
}

function generateDeliveryOtp(): string {
  const bytes = new Uint8Array(2);
  crypto.getRandomValues(bytes);
  const code = 1000 + (((bytes[0] << 8) | bytes[1]) % 9000);
  return String(code);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(message: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(message));
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha512Hex(message: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(message));
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function signCheckoutToken(payload: CheckoutTokenPayload, secret: string): Promise<string> {
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSha256Hex(secret, encoded);
  return `${encoded}.${sig}`;
}

async function verifyCheckoutToken(token: string, secret: string): Promise<CheckoutTokenPayload | null> {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig || !/^[a-f0-9]{64}$/i.test(sig)) return null;
  const expected = await hmacSha256Hex(secret, encoded);
  if (!constantTimeEqual(expected.toLowerCase(), sig.toLowerCase())) return null;
  try {
    const json = new TextDecoder().decode(fromBase64Url(encoded));
    const parsed = JSON.parse(json) as CheckoutTokenPayload;
    if (!parsed || parsed.v !== 1 || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function validateSafeReturnUrl(rawUrl: unknown): string {
  const fallback = 'https://farmlykart.app/checkout';
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return fallback;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) {
      return fallback;
    }
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return fallback;
  }
}

function computeAuthoritativeBreakdown(params: {
  itemsTotal: number;
  store: Record<string, any>;
  feesConfig: Record<string, any> | null;
}) {
  const itemsTotal = Math.max(0, roundMoney(params.itemsTotal));
  const storeDeliveryCharge = Number(params.store.delivery_charge ?? 25);
  const storeFreeAbove = Number(params.store.free_delivery_above ?? 500);

  let storeDeliveryFee = storeFreeAbove > 0 && itemsTotal >= storeFreeAbove ? 0 : roundMoney(storeDeliveryCharge);
  let storeDeliveryLabel =
    storeDeliveryFee === 0
      ? `Free Delivery (Orders ₹${storeFreeAbove}+)`
      : `Store Delivery (₹${storeDeliveryFee})`;
  let storeAmountNeeded =
    storeFreeAbove > 0 && itemsTotal < storeFreeAbove ? Math.max(0, roundMoney(storeFreeAbove - itemsTotal)) : 0;

  if (Array.isArray(params.store.cart_delivery_tiers) && params.store.cart_delivery_tiers.length > 0) {
    const sorted = [...params.store.cart_delivery_tiers].sort(
      (a: any, b: any) => Number(a.min_cart_value || 0) - Number(b.min_cart_value || 0)
    );
    const matched = sorted.find(
      (t: any) => itemsTotal >= Number(t.min_cart_value || 0) && itemsTotal <= Number(t.max_cart_value || 999999)
    );
    if (matched) {
      storeDeliveryFee = Math.max(0, roundMoney(Number(matched.delivery_charge || 0)));
      storeDeliveryLabel =
        matched.label || (storeDeliveryFee === 0 ? 'Free Delivery' : `Delivery (₹${storeDeliveryFee})`);
    }
    const freeTier = sorted.find((t: any) => Number(t.delivery_charge || 0) === 0);
    if (freeTier) {
      const thresh = Number(freeTier.min_cart_value || 0);
      storeAmountNeeded = Math.max(0, roundMoney(thresh - itemsTotal));
    }
  }

  const cfg = params.feesConfig || {};
  const includeDeliveryCost = cfg.includeDeliveryCost !== false;
  const deliveryCostMode = cfg.deliveryCostMode === 'platform_flat' ? 'platform_flat' : 'store_rules';
  const platformDeliveryFee = Math.max(0, roundMoney(Number(cfg.platformDeliveryFee ?? 25)));
  const platformFreeAbove = Math.max(0, roundMoney(Number(cfg.platformFreeDeliveryAbove ?? 500)));

  let deliveryFee = 0;
  let deliveryLabel = storeDeliveryLabel;
  let amountNeededForFreeDelivery = storeAmountNeeded;

  if (includeDeliveryCost) {
    if (deliveryCostMode === 'platform_flat') {
      const qualifies = platformFreeAbove > 0 && itemsTotal >= platformFreeAbove;
      deliveryFee = qualifies ? 0 : platformDeliveryFee;
      deliveryLabel = qualifies
        ? `Free delivery on orders ₹${platformFreeAbove}+`
        : platformFreeAbove > 0
          ? `Platform delivery (Free above ₹${platformFreeAbove})`
          : 'Platform flat delivery';
      amountNeededForFreeDelivery =
        !qualifies && platformFreeAbove > 0 ? Math.max(0, roundMoney(platformFreeAbove - itemsTotal)) : 0;
    } else {
      deliveryFee = storeDeliveryFee;
    }
  } else {
    deliveryFee = 0;
    deliveryLabel = 'Waived by Admin';
    amountNeededForFreeDelivery = 0;
  }

  const includeConvenienceCost = Boolean(cfg.includeConvenienceCost);
  const convenienceFeeType = cfg.convenienceFeeType === 'percentage' ? 'percentage' : 'fixed';
  const convenienceFeeValue = Math.max(0, Number(cfg.convenienceFeeValue ?? 10));
  const waiveConvenienceAbove = Math.max(0, Number(cfg.waiveConvenienceAbove ?? 0));
  const convenienceLabel = String(cfg.convenienceFeeLabel || 'Convenience Fee').trim().slice(0, 60);

  let convenienceFee = 0;
  let convenienceWaived = false;
  if (includeConvenienceCost && itemsTotal > 0) {
    if (waiveConvenienceAbove > 0 && itemsTotal >= waiveConvenienceAbove) {
      convenienceFee = 0;
      convenienceWaived = true;
    } else if (convenienceFeeType === 'percentage') {
      convenienceFee = roundMoney((itemsTotal * convenienceFeeValue) / 100);
    } else {
      convenienceFee = roundMoney(convenienceFeeValue);
    }
  }

  const includePaymentPlatformCost = Boolean(cfg.includePaymentPlatformCost);
  const paymentPlatformFeeType = cfg.paymentPlatformFeeType === 'fixed' ? 'fixed' : 'percentage';
  const paymentPlatformFeeValue = Math.max(0, Number(cfg.paymentPlatformFeeValue ?? 2));
  const paymentPlatformLabel = String(cfg.paymentPlatformFeeLabel || 'Payment Platform Fee').trim().slice(0, 60);

  let paymentPlatformFee = 0;
  if (includePaymentPlatformCost && itemsTotal > 0) {
    if (paymentPlatformFeeType === 'percentage') {
      paymentPlatformFee = roundMoney(((itemsTotal + deliveryFee + convenienceFee) * paymentPlatformFeeValue) / 100);
    } else {
      paymentPlatformFee = roundMoney(paymentPlatformFeeValue);
    }
  }

  const grandTotal = roundMoney(itemsTotal + deliveryFee + convenienceFee + paymentPlatformFee);

  return {
    itemsTotal,
    deliveryFee,
    deliveryLabel,
    isDeliveryIncluded: includeDeliveryCost,
    amountNeededForFreeDelivery,
    convenienceFee,
    convenienceLabel,
    isConvenienceIncluded: includeConvenienceCost,
    convenienceWaived,
    paymentPlatformFee,
    paymentPlatformLabel,
    isPaymentPlatformIncluded: includePaymentPlatformCost,
    grandTotal,
  };
}

async function resilientServerInsert(
  supabaseAdmin: ReturnType<typeof createClient>,
  table: string,
  payload: Record<string, unknown>
): Promise<{ data: Record<string, any> | null; error: any }> {
  const working = { ...payload };
  for (let attempt = 0; attempt < 12; attempt++) {
    const { data, error } = await supabaseAdmin.from(table).insert(working).select().single();
    if (!error) return { data, error: null };
    if (error.code === 'PGRST204' || String(error.message || '').includes('schema cache')) {
      const match = String(error.message || '').match(/Could not find the '([^']+)' column/i);
      if (match?.[1] && match[1] in working) {
        delete working[match[1]];
        continue;
      }
    }
    return { data: null, error };
  }
  return { data: null, error: { message: 'Max schema adaptation retries exceeded' } };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: getCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, { success: false, error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const anonKey = (Deno.env.get('SUPABASE_ANON_KEY') || '').trim();
  const tokenSecret = (Deno.env.get('PAYMENT_SESSION_SECRET') || serviceRoleKey).trim();

  if (!supabaseUrl || !serviceRoleKey || !tokenSecret) {
    return jsonResponse(req, { success: false, error: 'Server Supabase configuration is incomplete.' }, 500);
  }

  // 1. Authenticate Customer via Supabase Auth JWT OR Google (Firebase ID token)
  const authHeader = req.headers.get('authorization') || '';
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken = bearerMatch?.[1]?.trim() || '';
  if (!accessToken || accessToken === anonKey) {
    return jsonResponse(req, { success: false, error: 'Please sign in to complete checkout.' }, 401);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const requestedAuthProvider = (req.headers.get('x-auth-provider') || '').trim().toLowerCase();
  const firebaseApiKey = (Deno.env.get('FIREBASE_WEB_API_KEY') || '').trim();
  const firebaseProjectId = (Deno.env.get('FIREBASE_PROJECT_ID') || '').trim();

  let authIdentity = '';
  let supabaseUserId: string | null = null;
  let externalUserId: string | null = null;
  let authUserEmail = '';
  let verifiedAuthProvider: 'google' | 'supabase' = 'supabase';

  const tryVerifyFirebaseGoogleToken = async (): Promise<boolean> => {
    if (!firebaseApiKey || !firebaseProjectId) return false;
    try {
      const parts = accessToken.split('.');
      if (parts.length !== 3) return false;
      const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[1])));
      if (
        !decoded ||
        decoded.aud !== firebaseProjectId ||
        decoded.iss !== `https://securetoken.google.com/${firebaseProjectId}`
      ) {
        return false;
      }
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: accessToken }),
        }
      );
      if (!lookupRes.ok) return false;
      const lookupData: any = await lookupRes.json().catch(() => null);
      const fbAccount = Array.isArray(lookupData?.users) ? lookupData.users[0] : null;
      if (!fbAccount?.localId || !fbAccount?.email) return false;

      authIdentity = `firebase:${String(fbAccount.localId)}`;
      supabaseUserId = null;
      externalUserId = String(fbAccount.localId);
      authUserEmail = String(fbAccount.email).trim().toLowerCase();
      verifiedAuthProvider = 'google';
      return true;
    } catch {
      return false;
    }
  };

  const tryVerifySupabaseJwt = async (): Promise<boolean> => {
    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(accessToken);
    if (userErr || !userData?.user?.id) return false;
    authIdentity = `supabase:${String(userData.user.id)}`;
    supabaseUserId = String(userData.user.id);
    externalUserId = null;
    authUserEmail = String(userData.user.email || '').trim().toLowerCase();
    verifiedAuthProvider = 'supabase';
    return true;
  };

  const authenticated =
    requestedAuthProvider === 'firebase'
      ? (await tryVerifyFirebaseGoogleToken()) || (await tryVerifySupabaseJwt())
      : (await tryVerifySupabaseJwt()) || (await tryVerifyFirebaseGoogleToken());

  if (!authenticated || !authIdentity) {
    return jsonResponse(req, { success: false, error: 'Your sign-in session has expired. Please sign in again.' }, 401);
  }

  const authUser = { id: authIdentity, email: authUserEmail };

  let body: Record<string, any>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { success: false, error: 'Invalid JSON request body.' }, 400);
  }

  const action = String(body.action || '').trim().toLowerCase();

  // Payment gateway env credentials
  const rzpKeyId = (Deno.env.get('RAZORPAY_KEY_ID') || '').trim();
  const rzpKeySecret = (Deno.env.get('RAZORPAY_KEY_SECRET') || '').trim();

  const cfAppId = (Deno.env.get('CASHFREE_APP_ID') || '').trim();
  const cfSecretKey = (Deno.env.get('CASHFREE_SECRET_KEY') || '').trim();
  const cfEnv = (Deno.env.get('CASHFREE_ENV') || 'sandbox').trim().toLowerCase();
  const cfBaseUrl =
    cfEnv === 'production' || cfEnv === 'live'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg';

  const stripeSecretKey = (Deno.env.get('STRIPE_SECRET_KEY') || '').trim();

  const phonepeMerchantId = (Deno.env.get('PHONEPE_MERCHANT_ID') || '').trim();
  const phonepeSaltKey = (Deno.env.get('PHONEPE_SALT_KEY') || '').trim();
  const phonepeSaltIndex = (Deno.env.get('PHONEPE_SALT_INDEX') || '1').trim();
  const phonepeEnv = (Deno.env.get('PHONEPE_ENV') || 'sandbox').trim().toLowerCase();
  const phonepeBaseUrl =
    phonepeEnv === 'production' || phonepeEnv === 'live'
      ? 'https://api.phonepe.com/apis/hermes'
      : 'https://api-preprod.phonepe.com/apis/pg-sandbox';

  const payuKey = (Deno.env.get('PAYU_MERCHANT_KEY') || '').trim();
  const payuSalt = (Deno.env.get('PAYU_MERCHANT_SALT') || '').trim();
  const payuEnv = (Deno.env.get('PAYU_ENV') || 'test').trim().toLowerCase();
  const payuActionUrl =
    payuEnv === 'production' || payuEnv === 'live'
      ? 'https://secure.payu.in/_payment'
      : 'https://test.payu.in/_payment';
  const payuInfoUrl =
    payuEnv === 'production' || payuEnv === 'live'
      ? 'https://info.payu.in/merchant/postservice?form=2'
      : 'https://test.payu.in/merchant/postservice?form=2';

  // =========================================================================
  // ACTION 1: INITIATE CHECKOUT PAYMENT (Authoritative Pricing + Gateway Order)
  // =========================================================================
  if (action === 'initiate') {
    const provider = String(body.provider || 'razorpay').trim().toLowerCase() as PaymentProviderId;
    if (!['razorpay', 'cashfree', 'stripe', 'phonepe', 'payu'].includes(provider)) {
      return jsonResponse(req, { success: false, error: `Unsupported payment provider: ${provider}` }, 400);
    }

    const storeId = String(body.storeId || '').trim();
    const rawItems = Array.isArray(body.items) ? (body.items as RequestedItem[]) : [];
    const rawDelivery = (body.delivery && typeof body.delivery === 'object' ? body.delivery : {}) as DeliveryDetails;

    const delivery: DeliveryDetails = {
      name: String(rawDelivery.name || '').trim().slice(0, 120),
      phone: String(rawDelivery.phone || '').replace(/[^\d+\s-]/g, '').trim().slice(0, 20),
      email: String(rawDelivery.email || authUserEmail).trim().slice(0, 160),
      address: String(rawDelivery.address || '').trim().slice(0, 400),
      pincode: String(rawDelivery.pincode || '').replace(/[^\d]/g, '').slice(0, 10),
      notes: String(rawDelivery.notes || '').trim().slice(0, 300),
    };

    if (!storeId) {
      return jsonResponse(req, { success: false, error: 'A valid store must be selected.' }, 400);
    }
    if (!delivery.name || !delivery.phone || !delivery.address) {
      return jsonResponse(req, { success: false, error: 'Name, phone number, and delivery address are required.' }, 400);
    }
    if (rawItems.length === 0 || rawItems.length > 50) {
      return jsonResponse(req, { success: false, error: 'Cart must contain between 1 and 50 items.' }, 400);
    }

    const normalizedReqItems: RequestedItem[] = [];
    for (const item of rawItems) {
      const productId = String(item?.productId || '').trim();
      const qty = Math.floor(Number(item?.quantity || 0));
      if (!productId || !Number.isFinite(qty) || qty < 1 || qty > 100) {
        return jsonResponse(req, { success: false, error: 'Invalid cart item or quantity.' }, 400);
      }
      normalizedReqItems.push({ productId, quantity: qty });
    }

    // Fetch authoritative store, products, and checkout fee configuration from DB
    const [storeRes, productsRes, adminCfgRes] = await Promise.all([
      supabaseAdmin.from('stores').select('*').eq('id', storeId).maybeSingle(),
      supabaseAdmin
        .from('products')
        .select('id, store_id, name, unit, price, is_active, stock')
        .eq('store_id', storeId)
        .in('id', normalizedReqItems.map((i) => i.productId)),
      supabaseAdmin.from('admin_config').select('checkout_fees_config').eq('id', 1).maybeSingle(),
    ]);

    if (storeRes.error || !storeRes.data) {
      return jsonResponse(req, { success: false, error: 'Selected store could not be found.' }, 404);
    }
    const store = storeRes.data;
    const dbProducts = new Map<string, any>();
    for (const p of productsRes.data || []) {
      dbProducts.set(String(p.id), p);
    }

    const resolvedItems: CheckoutTokenPayload['items'] = [];
    let itemsTotal = 0;

    for (const reqItem of normalizedReqItems) {
      const prod = dbProducts.get(reqItem.productId);
      if (!prod || prod.is_active === false) {
        return jsonResponse(
          req,
          { success: false, error: 'One or more items in your cart are no longer available.' },
          400
        );
      }
      const unitPrice = roundMoney(Number(prod.price || 0));
      const lineTotal = roundMoney(unitPrice * reqItem.quantity);
      itemsTotal = roundMoney(itemsTotal + lineTotal);
      resolvedItems.push({
        productId: String(prod.id),
        productName: String(prod.name || 'Item'),
        unit: String(prod.unit || 'unit'),
        price: unitPrice,
        quantity: reqItem.quantity,
        lineTotal,
      });
    }

    const minOrder = Number(store.min_order_value || 0);
    if (minOrder > 0 && itemsTotal < minOrder) {
      return jsonResponse(
        req,
        { success: false, error: `Minimum order value for this store is ₹${minOrder}.` },
        400
      );
    }

    const breakdown = computeAuthoritativeBreakdown({
      itemsTotal,
      store,
      feesConfig: adminCfgRes.data?.checkout_fees_config || null,
    });

    const amountPaise = Math.round(breakdown.grandTotal * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      return jsonResponse(req, { success: false, error: 'Minimum online payment amount is ₹1.' }, 400);
    }

    const orderNumber = generateOrderNumber();
    const safeReturnBase = validateSafeReturnUrl(body.returnUrl);
    const digitsPhone = delivery.phone.replace(/\D/g, '').slice(-10) || '9999999999';

    let gatewayOrder: Record<string, unknown> = {};
    let gatewayOrderId = orderNumber;

    if (provider === 'razorpay') {
      if (!rzpKeyId || !rzpKeySecret) {
        return jsonResponse(req, { success: false, error: 'Razorpay is not configured on the server.' }, 503);
      }
      const auth = btoa(`${rzpKeyId}:${rzpKeySecret}`);
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: orderNumber,
          notes: {
            order_number: orderNumber,
            store_id: storeId,
            store_name: String(store.name || '').slice(0, 120),
            user_id: authUser.id,
            customer_name: delivery.name.slice(0, 120),
          },
        }),
      });
      const rzpData: any = await rzpRes.json().catch(() => ({}));
      if (!rzpRes.ok || !rzpData?.id) {
        return jsonResponse(
          req,
          { success: false, error: rzpData?.error?.description || 'Failed to create Razorpay order.' },
          502
        );
      }
      gatewayOrderId = String(rzpData.id);
      gatewayOrder = {
        provider: 'razorpay',
        orderId: gatewayOrderId,
        keyId: rzpKeyId,
        amountPaise: Number(rzpData.amount ?? amountPaise),
        currency: String(rzpData.currency || 'INR'),
        receipt: orderNumber,
      };
    } else if (provider === 'cashfree') {
      if (!cfAppId || !cfSecretKey) {
        return jsonResponse(req, { success: false, error: 'Cashfree is not configured on the server.' }, 503);
      }
      const cfOrderId = `FKCF_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const cfRes = await fetch(`${cfBaseUrl}/orders`, {
        method: 'POST',
        headers: {
          'x-client-id': cfAppId,
          'x-client-secret': cfSecretKey,
          'x-api-version': '2023-08-01',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          order_id: cfOrderId,
          order_amount: Number((amountPaise / 100).toFixed(2)),
          order_currency: 'INR',
          customer_details: {
            customer_id: `u_${authUser.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32)}`,
            customer_name: delivery.name,
            customer_email: delivery.email || authUserEmail || 'customer@farmlykart.app',
            customer_phone: digitsPhone,
          },
          order_meta: {
            return_url: `${safeReturnBase}?payment_provider=cashfree&order_id={order_id}`,
          },
          order_note: `Order ${orderNumber}`,
        }),
      });
      const cfData: any = await cfRes.json().catch(() => ({}));
      if (!cfRes.ok || !cfData?.payment_session_id) {
        return jsonResponse(
          req,
          { success: false, error: cfData?.message || 'Failed to create Cashfree order.' },
          502
        );
      }
      gatewayOrderId = String(cfData.order_id || cfOrderId);
      gatewayOrder = {
        provider: 'cashfree',
        orderId: gatewayOrderId,
        paymentSessionId: String(cfData.payment_session_id),
        mode: cfEnv === 'production' || cfEnv === 'live' ? 'production' : 'sandbox',
        amountPaise,
        currency: 'INR',
      };
    } else if (provider === 'stripe') {
      if (!stripeSecretKey) {
        return jsonResponse(req, { success: false, error: 'Stripe is not configured on the server.' }, 503);
      }
      const formParams = new URLSearchParams();
      formParams.append('mode', 'payment');
      formParams.append('success_url', `${safeReturnBase}?payment_provider=stripe&session_id={CHECKOUT_SESSION_ID}`);
      formParams.append('cancel_url', `${safeReturnBase}?payment_cancelled=1`);
      formParams.append('line_items[0][price_data][currency]', 'inr');
      formParams.append('line_items[0][price_data][unit_amount]', String(amountPaise));
      formParams.append('line_items[0][price_data][product_data][name]', `FarmlyKart Order #${orderNumber}`);
      formParams.append('line_items[0][quantity]', '1');
      formParams.append('metadata[order_number]', orderNumber);
      formParams.append('metadata[user_id]', authUser.id);

      const stRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formParams.toString(),
      });
      const stData: any = await stRes.json().catch(() => ({}));
      if (!stRes.ok || !stData?.id || !stData?.url) {
        return jsonResponse(
          req,
          { success: false, error: stData?.error?.message || 'Failed to create Stripe Checkout session.' },
          502
        );
      }
      gatewayOrderId = String(stData.id);
      gatewayOrder = {
        provider: 'stripe',
        orderId: gatewayOrderId,
        checkoutUrl: String(stData.url),
        amountPaise,
        currency: 'INR',
      };
    } else if (provider === 'phonepe') {
      if (!phonepeMerchantId || !phonepeSaltKey) {
        return jsonResponse(req, { success: false, error: 'PhonePe is not configured on the server.' }, 503);
      }
      const txId = `FKPP${Date.now()}${Math.floor(Math.random() * 1000)}`;
      const ppPayload = {
        merchantId: phonepeMerchantId,
        merchantTransactionId: txId,
        merchantUserId: `MUID_${authUser.id.slice(0, 12)}`,
        amount: amountPaise,
        redirectUrl: `${safeReturnBase}?payment_provider=phonepe&merchant_tx_id=${encodeURIComponent(txId)}`,
        redirectMode: 'REDIRECT',
        callbackUrl: `${safeReturnBase}?payment_provider=phonepe&merchant_tx_id=${encodeURIComponent(txId)}`,
        mobileNumber: digitsPhone,
        paymentInstrument: { type: 'PAY_PAGE' },
      };
      const payloadBase64 = btoa(JSON.stringify(ppPayload));
      const xVerify = `${await sha256Hex(`${payloadBase64}/pg/v1/pay${phonepeSaltKey}`)}###${phonepeSaltIndex}`;
      const ppRes = await fetch(`${phonepeBaseUrl}/pg/v1/pay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-VERIFY': xVerify,
          Accept: 'application/json',
        },
        body: JSON.stringify({ request: payloadBase64 }),
      });
      const ppData: any = await ppRes.json().catch(() => ({}));
      const redirectUrl = ppData?.data?.instrumentResponse?.redirectInfo?.url;
      if (!ppRes.ok || !ppData?.success || !redirectUrl) {
        return jsonResponse(
          req,
          { success: false, error: ppData?.message || 'Failed to initiate PhonePe payment.' },
          502
        );
      }
      gatewayOrderId = txId;
      gatewayOrder = {
        provider: 'phonepe',
        orderId: txId,
        checkoutUrl: String(redirectUrl),
        amountPaise,
        currency: 'INR',
      };
    } else if (provider === 'payu') {
      if (!payuKey || !payuSalt) {
        return jsonResponse(req, { success: false, error: 'PayU is not configured on the server.' }, 503);
      }
      const txnid = `FKPU${Date.now()}`;
      const amountStr = (amountPaise / 100).toFixed(2);
      const productinfo = `FarmlyKart Order ${orderNumber}`;
      const firstname = delivery.name.slice(0, 60);
      const email = delivery.email || authUserEmail || 'customer@farmlykart.app';
      const hashInput = `${payuKey}|${txnid}|${amountStr}|${productinfo}|${firstname}|${email}|||||||||||${payuSalt}`;
      const hash = await sha512Hex(hashInput);
      gatewayOrderId = txnid;
      gatewayOrder = {
        provider: 'payu',
        orderId: txnid,
        payuActionUrl,
        payuFields: {
          key: payuKey,
          txnid,
          amount: amountStr,
          productinfo,
          firstname,
          email,
          phone: digitsPhone,
          surl: `${safeReturnBase}?payment_provider=payu&txnid=${encodeURIComponent(txnid)}`,
          furl: `${safeReturnBase}?payment_cancelled=1`,
          hash,
        },
        amountPaise,
        currency: 'INR',
      };
    }

    const tokenPayload: CheckoutTokenPayload = {
      v: 1,
      userId: authUser.id,
      userEmail: authUserEmail,
      orderNumber,
      provider,
      gatewayOrderId,
      storeId: String(store.id),
      storeName: String(store.name || ''),
      defaultDeliveryPartner: String(store.default_delivery_partner || 'cooperative_fleet'),
      amountPaise,
      breakdown,
      items: resolvedItems,
      delivery,
      exp: Date.now() + 45 * 60 * 1000, // 45 minute checkout validity
    };

    const checkoutToken = await signCheckoutToken(tokenPayload, tokenSecret);

    return jsonResponse(req, {
      success: true,
      orderNumber,
      provider,
      amountPaise,
      breakdown,
      gatewayOrder,
      checkoutToken,
    });
  }

  // =========================================================================
  // ACTION 2: VERIFY PAYMENT & CREATE ORDER ON SERVER
  // =========================================================================
  if (action === 'verify') {
    const checkoutToken = String(body.checkoutToken || '').trim();
    const pending = await verifyCheckoutToken(checkoutToken, tokenSecret);
    if (!pending) {
      return jsonResponse(
        req,
        { success: false, verified: false, error: 'Checkout session expired or invalid. Please retry checkout.' },
        400
      );
    }

    if (pending.userId !== authUser.id) {
      return jsonResponse(
        req,
        { success: false, verified: false, error: 'Authenticated customer does not match this checkout session.' },
        403
      );
    }

    // Idempotency check: return existing verified order if already persisted
    const { data: existingOrder } = await supabaseAdmin
      .from('orders')
      .select('*')
      .eq('order_number', pending.orderNumber)
      .maybeSingle();

    if (existingOrder) {
      return jsonResponse(req, {
        success: true,
        verified: true,
        order: existingOrder,
        orderId: existingOrder.id,
        orderNumber: existingOrder.order_number,
        provider: pending.provider,
        gatewayOrderId: pending.gatewayOrderId,
        paymentId: existingOrder.razorpay_payment_id || existingOrder.utr_number || '',
        breakdown: pending.breakdown,
      });
    }

    let verifiedPaymentId = '';
    const verifiedGatewayOrderId = pending.gatewayOrderId;
    let verifiedSignature = '';

    if (pending.provider === 'razorpay') {
      if (!rzpKeyId || !rzpKeySecret) {
        return jsonResponse(req, { success: false, verified: false, error: 'Razorpay is not configured on the server.' }, 503);
      }
      const rzpOrderId = String(body.razorpay_order_id || '').trim();
      const rzpPaymentId = String(body.razorpay_payment_id || '').trim();
      const rzpSignature = String(body.razorpay_signature || '').trim();

      if (
        !/^order_[A-Za-z0-9]+$/.test(rzpOrderId) ||
        !/^pay_[A-Za-z0-9]+$/.test(rzpPaymentId) ||
        !/^[a-f0-9]{64}$/i.test(rzpSignature)
      ) {
        return jsonResponse(req, { success: false, verified: false, error: 'Invalid Razorpay payment fields.' }, 400);
      }

      if (rzpOrderId !== pending.gatewayOrderId) {
        return jsonResponse(req, { success: false, verified: false, error: 'Razorpay order ID mismatch.' }, 400);
      }

      const expectedSig = await hmacSha256Hex(rzpKeySecret, `${pending.gatewayOrderId}|${rzpPaymentId}`);
      if (!constantTimeEqual(expectedSig.toLowerCase(), rzpSignature.toLowerCase())) {
        return jsonResponse(req, { success: false, verified: false, error: 'Razorpay payment signature verification failed.' }, 400);
      }

      // Cross-check payment status and amount directly with Razorpay API
      const auth = btoa(`${rzpKeyId}:${rzpKeySecret}`);
      const payRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(rzpPaymentId)}`, {
        headers: { Authorization: `Basic ${auth}` },
      });
      if (payRes.ok) {
        const payData: any = await payRes.json().catch(() => null);
        if (payData) {
          if (payData.order_id && payData.order_id !== pending.gatewayOrderId) {
            return jsonResponse(req, { success: false, verified: false, error: 'Payment does not match order.' }, 400);
          }
          const st = String(payData.status || '').toLowerCase();
          if (st && !['captured', 'authorized'].includes(st)) {
            return jsonResponse(req, { success: false, verified: false, error: `Payment status is ${payData.status}.` }, 400);
          }
          if (Number(payData.amount) && Number(payData.amount) !== pending.amountPaise) {
            return jsonResponse(req, { success: false, verified: false, error: 'Paid amount mismatch.' }, 400);
          }
        }
      }

      verifiedPaymentId = rzpPaymentId;
      verifiedSignature = rzpSignature;
    } else if (pending.provider === 'cashfree') {
      if (!cfAppId || !cfSecretKey) {
        return jsonResponse(req, { success: false, verified: false, error: 'Cashfree is not configured on the server.' }, 503);
      }
      const orderId = String(body.orderId || pending.gatewayOrderId).trim();
      if (orderId !== pending.gatewayOrderId) {
        return jsonResponse(req, { success: false, verified: false, error: 'Cashfree order ID mismatch.' }, 400);
      }
      const cfRes = await fetch(`${cfBaseUrl}/orders/${encodeURIComponent(orderId)}`, {
        headers: {
          'x-client-id': cfAppId,
          'x-client-secret': cfSecretKey,
          'x-api-version': '2023-08-01',
        },
      });
      const cfData: any = await cfRes.json().catch(() => ({}));
      if (!cfRes.ok || String(cfData?.order_status || '').toUpperCase() !== 'PAID') {
        return jsonResponse(req, { success: false, verified: false, error: 'Cashfree payment is not marked as PAID.' }, 400);
      }
      const paidPaise = Math.round(Number(cfData.order_amount || 0) * 100);
      if (paidPaise !== pending.amountPaise) {
        return jsonResponse(req, { success: false, verified: false, error: 'Cashfree paid amount mismatch.' }, 400);
      }
      verifiedPaymentId = String(cfData.cf_order_id || orderId);
    } else if (pending.provider === 'stripe') {
      if (!stripeSecretKey) {
        return jsonResponse(req, { success: false, verified: false, error: 'Stripe is not configured on the server.' }, 503);
      }
      const sessionId = String(body.sessionId || pending.gatewayOrderId).trim();
      if (sessionId !== pending.gatewayOrderId) {
        return jsonResponse(req, { success: false, verified: false, error: 'Stripe session ID mismatch.' }, 400);
      }
      const stRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
        headers: { Authorization: `Bearer ${stripeSecretKey}` },
      });
      const stData: any = await stRes.json().catch(() => ({}));
      if (!stRes.ok || stData?.payment_status !== 'paid') {
        return jsonResponse(req, { success: false, verified: false, error: 'Stripe payment is not marked as paid.' }, 400);
      }
      if (Number(stData.amount_total || 0) !== pending.amountPaise) {
        return jsonResponse(req, { success: false, verified: false, error: 'Stripe paid amount mismatch.' }, 400);
      }
      verifiedPaymentId = String(stData.payment_intent || sessionId);
    } else if (pending.provider === 'phonepe') {
      if (!phonepeMerchantId || !phonepeSaltKey) {
        return jsonResponse(req, { success: false, verified: false, error: 'PhonePe is not configured on the server.' }, 503);
      }
      const txId = String(body.merchantTransactionId || body.orderId || pending.gatewayOrderId).trim();
      if (txId !== pending.gatewayOrderId) {
        return jsonResponse(req, { success: false, verified: false, error: 'PhonePe transaction ID mismatch.' }, 400);
      }
      const statusPath = `/pg/v1/status/${encodeURIComponent(phonepeMerchantId)}/${encodeURIComponent(txId)}`;
      const xVerify = `${await sha256Hex(`${statusPath}${phonepeSaltKey}`)}###${phonepeSaltIndex}`;
      const ppRes = await fetch(`${phonepeBaseUrl}${statusPath}`, {
        headers: {
          'X-VERIFY': xVerify,
          'X-MERCHANT-ID': phonepeMerchantId,
          Accept: 'application/json',
        },
      });
      const ppData: any = await ppRes.json().catch(() => ({}));
      if (!ppRes.ok || !ppData?.success || ppData?.code !== 'PAYMENT_SUCCESS') {
        return jsonResponse(req, { success: false, verified: false, error: 'PhonePe payment is not completed.' }, 400);
      }
      if (Number(ppData?.data?.amount || 0) !== pending.amountPaise) {
        return jsonResponse(req, { success: false, verified: false, error: 'PhonePe paid amount mismatch.' }, 400);
      }
      verifiedPaymentId = String(ppData?.data?.transactionId || txId);
    } else if (pending.provider === 'payu') {
      if (!payuKey || !payuSalt) {
        return jsonResponse(req, { success: false, verified: false, error: 'PayU is not configured on the server.' }, 503);
      }
      const txnid = String(body.orderId || pending.gatewayOrderId).trim();
      if (txnid !== pending.gatewayOrderId) {
        return jsonResponse(req, { success: false, verified: false, error: 'PayU transaction ID mismatch.' }, 400);
      }
      const cmd = 'verify_payment';
      const hash = await sha512Hex(`${payuKey}|${cmd}|${txnid}|${payuSalt}`);
      const formBody = new URLSearchParams({ key: payuKey, command: cmd, var1: txnid, hash });
      const puRes = await fetch(payuInfoUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString(),
      });
      const puData: any = await puRes.json().catch(() => ({}));
      const txDetails = puData?.transaction_details?.[txnid];
      if (!puRes.ok || String(txDetails?.status || '').toLowerCase() !== 'success') {
        return jsonResponse(req, { success: false, verified: false, error: 'PayU payment could not be verified.' }, 400);
      }
      if (Math.round(Number(txDetails?.amt || 0) * 100) !== pending.amountPaise) {
        return jsonResponse(req, { success: false, verified: false, error: 'PayU paid amount mismatch.' }, 400);
      }
      verifiedPaymentId = String(txDetails?.mihpayid || txnid);
    }

    // Persist customer, order, and order_items strictly on the server
    const { data: customer } = await resilientServerInsert(supabaseAdmin, 'customers', {
      ...(supabaseUserId ? { user_id: supabaseUserId } : {}),
      ...(externalUserId ? { external_user_id: externalUserId } : {}),
      customer_email: pending.delivery.email || authUserEmail,
      auth_provider: verifiedAuthProvider,
      name: pending.delivery.name,
      phone: pending.delivery.phone,
      address: pending.delivery.address,
      pincode: pending.delivery.pincode || '',
    });

    const deliveryPaymentMode = pending.breakdown.deliveryFee === 0 ? 'free' : 'standard';

    const { data: createdOrder, error: orderErr } = await resilientServerInsert(supabaseAdmin, 'orders', {
      order_number: pending.orderNumber,
      store_id: pending.storeId,
      ...(supabaseUserId ? { user_id: supabaseUserId } : {}),
      ...(externalUserId ? { external_user_id: externalUserId } : {}),
      customer_email: pending.delivery.email || authUserEmail,
      auth_provider: verifiedAuthProvider,
      customer_id: customer?.id || null,
      customer_name: pending.delivery.name,
      customer_phone: pending.delivery.phone,
      customer_address: pending.delivery.address,
      customer_pincode: pending.delivery.pincode || '',
      items_total: pending.breakdown.itemsTotal,
      delivery_charge: pending.breakdown.deliveryFee,
      convenience_fee: pending.breakdown.convenienceFee,
      payment_platform_fee: pending.breakdown.paymentPlatformFee,
      grand_total: pending.breakdown.grandTotal,
      utr_number: verifiedPaymentId,
      payment_method: pending.provider,
      payment_status: 'verified',
      razorpay_order_id: verifiedGatewayOrderId,
      razorpay_payment_id: verifiedPaymentId,
      ...(verifiedSignature ? { razorpay_signature: verifiedSignature } : {}),
      status: 'accepted',
      delivery_otp: generateDeliveryOtp(),
      delivery_partner: pending.defaultDeliveryPartner || 'Cooperative Kisan Fleet',
      delivery_partner_status: 'rider_assigned',
      estimated_delivery_time: '30 mins',
      delivery_payment_mode: deliveryPaymentMode,
      notes: pending.delivery.notes || '',
    });

    if (orderErr || !createdOrder) {
      return jsonResponse(
        req,
        { success: false, verified: true, error: orderErr?.message || 'Payment verified, but failed to save order.' },
        500
      );
    }

    const orderItemsPayload = pending.items.map((item) => ({
      order_id: createdOrder.id,
      product_id: item.productId,
      product_name: item.productName,
      unit: item.unit,
      price: item.price,
      quantity: item.quantity,
      line_total: item.lineTotal,
      total: item.lineTotal,
    }));

    const { error: itemsErr } = await supabaseAdmin.from('order_items').insert(orderItemsPayload);
    if (itemsErr) {
      console.error('[checkout-payment] Failed to insert order_items:', itemsErr);
    }

    // Automatic Server-Side Email & WhatsApp Notifications (Customer + Store Manager)
    const dispatchOrderBookingNotifications = async () => {
      const escapeHtml = (val: unknown) =>
        String(val ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');

      const cleanHeaderText = (val: unknown, maxLen = 200) =>
        String(val ?? '')
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, maxLen);

      const normalizeWaPhone = (raw: unknown): string => {
        const digits = String(raw || '').replace(/\D/g, '');
        if (!digits) return '';
        if (digits.length === 10) return `91${digits}`;
        if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
        return digits.slice(0, 15);
      };

      const isValidEmail = (email: string) =>
        Boolean(email) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !email.endsWith('.internal');

      const isSafeWebhookUrl = (rawUrl: string) => {
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol !== 'https:') return false;
          const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
          if (
            host === 'localhost' ||
            host === '0.0.0.0' ||
            host === '::1' ||
            host.startsWith('127.') ||
            host.startsWith('10.') ||
            host.startsWith('192.168.') ||
            host.startsWith('169.254.') ||
            host.startsWith('fc') ||
            host.startsWith('fd') ||
            host.startsWith('fe80:') ||
            /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
          ) {
            return false;
          }
          return true;
        } catch {
          return false;
        }
      };

      const formatInr = (n: unknown) => `₹${(Number(n) || 0).toFixed(2)}`;
      const providerDisplayMap: Record<string, string> = {
        razorpay: 'Razorpay',
        cashfree: 'Cashfree',
        stripe: 'Stripe',
        phonepe: 'PhonePe',
        payu: 'PayU',
      };
      const providerLabel = providerDisplayMap[String(pending.provider || '').toLowerCase()] || 'Online Payment';

      let appOrigin = 'https://farmlykart.app';
      const rawOrigin = (req.headers.get('origin') || '').trim();
      if (rawOrigin) {
        try {
          const parsed = new URL(rawOrigin);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            appOrigin = parsed.origin;
          }
        } catch {
          // fallback
        }
      }

      const { data: storeRecord } = await supabaseAdmin
        .from('stores')
        .select('id, name, address, city, phone, whatsapp_number, manager_name, manager_phone, store_email, notify_email_on_payment, notify_whatsapp_on_payment')
        .eq('id', pending.storeId)
        .maybeSingle();

      const storeName = String(storeRecord?.name || pending.storeName || 'FarmlyKart Store');
      const storeCity = String(storeRecord?.city || '');
      const storeContactPhone = String(storeRecord?.whatsapp_number || storeRecord?.manager_phone || storeRecord?.phone || '').trim();
      const managerName = String(storeRecord?.manager_name || `${storeName} Manager`).trim();
      const managerEmail = String(storeRecord?.store_email || '').trim();
      const managerWhatsApp = normalizeWaPhone(
        storeRecord?.whatsapp_number || storeRecord?.manager_phone || storeRecord?.phone || ''
      );
      const sendManagerEmail = storeRecord?.notify_email_on_payment !== false;
      const sendManagerWhatsApp = storeRecord?.notify_whatsapp_on_payment !== false;

      const customerEmail = String(createdOrder.customer_email || pending.delivery.email || authUserEmail || '').trim();
      const customerWhatsApp = normalizeWaPhone(createdOrder.customer_phone || pending.delivery.phone || '');
      const customerName = String(pending.delivery.name || 'Customer').trim();
      const orderNumber = String(pending.orderNumber || createdOrder.order_number || '');
      const deliveryOtp = String(createdOrder.delivery_otp || '');
      const orderItems = Array.isArray(pending.items) ? pending.items : [];
      const trackOrderUrl = `${appOrigin}/track/${encodeURIComponent(String(createdOrder.id))}`;
      const adminOrderUrl = `${appOrigin}/admin/orders?search=${encodeURIComponent(orderNumber)}`;
      const orderTimeIst = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

      const itemsTextList = orderItems
        .map(
          (item, idx) =>
            `${idx + 1}. ${item.productName} (${item.quantity} ${item.unit || 'unit'}) — ${formatInr(item.lineTotal)}`
        )
        .join('\n');

      const itemsHtmlRows = orderItems
        .map(
          (item) =>
            `<tr>
              <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;color:#111827;font-size:13px;">${escapeHtml(item.productName)} <span style="color:#6b7280;">(${escapeHtml(item.quantity)} ${escapeHtml(item.unit || 'unit')})</span></td>
              <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;text-align:right;font-weight:600;color:#111827;font-size:13px;">${escapeHtml(formatInr(item.lineTotal))}</td>
            </tr>`
        )
        .join('');

      const sendEmailViaProvider = async (params: {
        enabled: boolean;
        to: string;
        subject: string;
        textBody: string;
        htmlBody: string;
        audience: 'customer' | 'store_manager';
      }) => {
        if (!params.enabled) {
          return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'disabled' };
        }
        if (!isValidEmail(params.to)) {
          return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'invalid_or_missing_email' };
        }
        const emailFrom = (Deno.env.get('EMAIL_FROM') || 'FarmlyKart Orders <onboarding@resend.dev>').trim();
        const resendKey = (Deno.env.get('RESEND_API_KEY') || '').trim();
        const brevoKey = (Deno.env.get('BREVO_API_KEY') || '').trim();
        const emailWebhookUrl = (Deno.env.get('EMAIL_WEBHOOK_URL') || '').trim();
        const safeSubject = cleanHeaderText(params.subject, 200);
        const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(8000) : undefined;

        try {
          if (resendKey) {
            const r = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                from: emailFrom,
                to: [params.to],
                subject: safeSubject,
                text: params.textBody,
                html: params.htmlBody,
              }),
              signal,
            });
            return { attempted: true, sent: r.ok, provider: 'resend', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
          }
          if (brevoKey) {
            const senderEmail = emailFrom.replace(/^.*<([^>]+)>.*$/, '$1');
            const r = await fetch('https://api.brevo.com/v3/smtp/email', {
              method: 'POST',
              headers: { 'api-key': brevoKey, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                sender: { name: 'FarmlyKart Orders', email: senderEmail },
                to: [{ email: params.to }],
                subject: safeSubject,
                textContent: params.textBody,
                htmlContent: params.htmlBody,
              }),
              signal,
            });
            return { attempted: true, sent: r.ok, provider: 'brevo', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
          }
          if (emailWebhookUrl && isSafeWebhookUrl(emailWebhookUrl)) {
            const r = await fetch(emailWebhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                to: params.to,
                subject: safeSubject,
                text: params.textBody,
                html: params.htmlBody,
                orderNumber,
                storeName,
                audience: params.audience,
              }),
              signal,
            });
            return { attempted: true, sent: r.ok, provider: 'webhook', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
          }
          return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'provider_not_configured' };
        } catch {
          return { attempted: true, sent: false, provider: 'error', recipient: params.to, reason: 'network_error' };
        }
      };

      const sendWhatsAppViaProvider = async (params: {
        enabled: boolean;
        to: string;
        message: string;
        audience: 'customer' | 'store_manager';
      }) => {
        if (!params.enabled) {
          return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'disabled' };
        }
        if (!params.to || params.to.length < 10) {
          return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'missing_whatsapp_number' };
        }
        const waCloudToken = (Deno.env.get('WHATSAPP_CLOUD_TOKEN') || '').trim();
        const waPhoneId = (Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '').trim();
        const twilioSid = (Deno.env.get('TWILIO_ACCOUNT_SID') || '').trim();
        const twilioToken = (Deno.env.get('TWILIO_AUTH_TOKEN') || '').trim();
        const twilioFrom = (Deno.env.get('TWILIO_WHATSAPP_FROM') || '').trim();
        const waWebhookUrl = (Deno.env.get('WHATSAPP_WEBHOOK_URL') || '').trim();
        const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(8000) : undefined;

        try {
          if (waCloudToken && waPhoneId) {
            const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${waCloudToken}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: params.to,
                type: 'text',
                text: { preview_url: false, body: params.message },
              }),
              signal,
            });
            return { attempted: true, sent: r.ok, provider: 'meta_cloud', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
          }
          if (twilioSid && twilioToken && twilioFrom) {
            const auth = btoa(`${twilioSid}:${twilioToken}`);
            const formParams = new URLSearchParams();
            formParams.set('From', twilioFrom.startsWith('whatsapp:') ? twilioFrom : `whatsapp:+${twilioFrom.replace(/\D/g, '')}`);
            formParams.set('To', `whatsapp:+${params.to}`);
            formParams.set('Body', params.message);

            const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`, {
              method: 'POST',
              headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
              body: formParams.toString(),
              signal,
            });
            return { attempted: true, sent: r.ok, provider: 'twilio', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
          }
          if (waWebhookUrl && isSafeWebhookUrl(waWebhookUrl)) {
            const r = await fetch(waWebhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                to: params.to,
                phone: params.to,
                message: params.message,
                orderNumber,
                storeName,
                audience: params.audience,
              }),
              signal,
            });
            return { attempted: true, sent: r.ok, provider: 'webhook', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
          }
          return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'provider_not_configured' };
        } catch {
          return { attempted: true, sent: false, provider: 'error', recipient: params.to, reason: 'network_error' };
        }
      };

      const customerSubject = `Order Confirmed #${orderNumber} — ${storeName} (FarmlyKart)`;
      const customerTextBody = [
        `Hi ${customerName},`,
        '',
        `Thank you for your order with FarmlyKart! Your payment has been verified and your order #${orderNumber} is confirmed.`,
        '',
        `Store: ${storeName}${storeCity ? ` (${storeCity})` : ''}`,
        `Order Time: ${orderTimeIst}`,
        `Payment Method: ${providerLabel} (Verified)`,
        `Payment Ref: ${verifiedPaymentId}`,
        deliveryOtp ? `Delivery OTP: ${deliveryOtp} (Share only with your delivery rider)` : '',
        '',
        `Delivery Address: ${pending.delivery.address}${pending.delivery.pincode ? ` - ${pending.delivery.pincode}` : ''}`,
        '',
        `Items Ordered (${orderItems.length}):`,
        itemsTextList,
        '',
        `Items Subtotal: ${formatInr(pending.breakdown.itemsTotal)}`,
        `Delivery Fee: ${pending.breakdown.deliveryFee === 0 ? 'FREE' : formatInr(pending.breakdown.deliveryFee)}`,
        pending.breakdown.convenienceFee > 0 ? `Convenience Fee: ${formatInr(pending.breakdown.convenienceFee)}` : '',
        pending.breakdown.paymentPlatformFee > 0 ? `Payment Gateway Fee: ${formatInr(pending.breakdown.paymentPlatformFee)}` : '',
        `Total Paid: ${formatInr(pending.breakdown.grandTotal)}`,
        '',
        `Track your live shipment: ${trackOrderUrl}`,
        storeContactPhone ? `Store Support: ${storeContactPhone}` : '',
      ]
        .filter((line) => line !== '')
        .join('\n');

      const customerHtmlBody = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:14px;background:#ffffff;">
        <div style="background:#059669;color:#ffffff;padding:18px 20px;border-radius:10px;margin-bottom:18px;">
          <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;opacity:0.9;">FarmlyKart Order Confirmed</div>
          <h2 style="margin:6px 0 0;font-size:20px;">Order #${escapeHtml(orderNumber)}</h2>
        </div>
        <p style="color:#374151;font-size:14px;margin:0 0 12px;">Hi <strong>${escapeHtml(customerName)}</strong>, your payment of <strong>${escapeHtml(formatInr(pending.breakdown.grandTotal))}</strong> via <strong>${escapeHtml(providerLabel)}</strong> is verified and your order is being packed by <strong>${escapeHtml(storeName)}</strong>.</p>
        ${deliveryOtp ? `<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:12px 16px;margin:14px 0;">
          <div style="font-size:12px;color:#047857;font-weight:700;text-transform:uppercase;">Delivery Verification OTP</div>
          <div style="font-size:24px;font-weight:800;letter-spacing:0.2em;color:#065f46;margin-top:4px;">${escapeHtml(deliveryOtp)}</div>
          <div style="font-size:12px;color:#065f46;margin-top:2px;">Payment Ref: ${escapeHtml(verifiedPaymentId)}</div>
        </div>` : ''}
        <table style="width:100%;border-collapse:collapse;margin:14px 0;">
          <tbody>${itemsHtmlRows}</tbody>
        </table>
        <div style="font-size:13px;color:#374151;border-top:1px solid #e5e7eb;padding-top:10px;">
          <div>Items Subtotal: <strong>${escapeHtml(formatInr(pending.breakdown.itemsTotal))}</strong></div>
          <div>Delivery Fee: <strong>${pending.breakdown.deliveryFee === 0 ? 'FREE' : escapeHtml(formatInr(pending.breakdown.deliveryFee))}</strong></div>
          ${pending.breakdown.convenienceFee > 0 ? `<div>Convenience Fee: <strong>${escapeHtml(formatInr(pending.breakdown.convenienceFee))}</strong></div>` : ''}
          ${pending.breakdown.paymentPlatformFee > 0 ? `<div>Payment Gateway Fee: <strong>${escapeHtml(formatInr(pending.breakdown.paymentPlatformFee))}</strong></div>` : ''}
          <div style="font-size:15px;margin-top:6px;color:#111827;">Total Paid: <strong>${escapeHtml(formatInr(pending.breakdown.grandTotal))}</strong></div>
        </div>
        <p style="font-size:13px;color:#4b5563;margin:14px 0;"><strong>Deliver To:</strong> ${escapeHtml(pending.delivery.address)}${pending.delivery.pincode ? ` - ${escapeHtml(pending.delivery.pincode)}` : ''}</p>
        <div style="margin-top:18px;">
          <a href="${escapeHtml(trackOrderUrl)}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:8px;">Track Live Shipment</a>
        </div>
        ${storeContactPhone ? `<p style="font-size:12px;color:#6b7280;margin-top:16px;">Need help? Contact ${escapeHtml(storeName)}: ${escapeHtml(storeContactPhone)}</p>` : ''}
      </div>`;

      const customerWhatsAppMsg = [
        `✅ *Order Confirmed — FarmlyKart*`,
        `Order: *#${orderNumber}*`,
        `Store: *${storeName}*`,
        `Paid: *${formatInr(pending.breakdown.grandTotal)}* (${providerLabel})`,
        `Payment Ref: *${verifiedPaymentId}*`,
        deliveryOtp ? `🔐 Delivery OTP: *${deliveryOtp}*` : '',
        '',
        `🛒 *Items (${orderItems.length}):*`,
        itemsTextList,
        '',
        `📍 *Delivering to:* ${pending.delivery.address}${pending.delivery.pincode ? ` - ${pending.delivery.pincode}` : ''}`,
        `📦 *Track live:* ${trackOrderUrl}`,
      ]
        .filter((line) => line !== '')
        .join('\n');

      const managerSubject = `🔔 [New Paid Order #${orderNumber}] ${formatInr(pending.breakdown.grandTotal)} received for ${storeName}`;
      const managerTextBody = [
        `Attention: ${managerName} (${storeName})`,
        '',
        `A new verified paid order #${orderNumber} has been booked on FarmlyKart and is ready for packing.`,
        '',
        `Order Number: #${orderNumber}`,
        `Order Time: ${orderTimeIst}`,
        `Payment Gateway: ${providerLabel} (Verified)`,
        `Payment Ref: ${verifiedPaymentId}`,
        `Amount Paid: ${formatInr(pending.breakdown.grandTotal)}`,
        deliveryOtp ? `Delivery OTP: ${deliveryOtp}` : '',
        '',
        `Customer: ${customerName}`,
        `Phone: ${pending.delivery.phone}`,
        customerEmail ? `Email: ${customerEmail}` : '',
        `Address: ${pending.delivery.address}${pending.delivery.pincode ? ` - ${pending.delivery.pincode}` : ''}`,
        pending.delivery.notes ? `Notes: ${pending.delivery.notes}` : '',
        '',
        `Items (${orderItems.length}):`,
        itemsTextList,
        '',
        `Manage & pack order: ${adminOrderUrl}`,
      ]
        .filter((line) => line !== '')
        .join('\n');

      const managerHtmlBody = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;border:1px solid #e5e7eb;border-radius:12px;">
        <h2 style="color:#059669;margin-top:0;">${escapeHtml(managerSubject)}</h2>
        <p style="color:#374151;font-size:14px;">Store: <strong>${escapeHtml(storeName)}</strong> • Payment: <strong>${escapeHtml(providerLabel)} (Verified)</strong></p>
        <pre style="background:#f9fafb;padding:14px;border-radius:8px;white-space:pre-wrap;font-family:monospace;font-size:13px;color:#111827;">${escapeHtml(managerTextBody)}</pre>
        <div style="margin-top:14px;">
          <a href="${escapeHtml(adminOrderUrl)}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;padding:10px 16px;border-radius:8px;">Open Order in Admin</a>
        </div>
      </div>`;

      const managerWhatsAppMsg = [
        `🔔 *NEW PAID ORDER — ${storeName}*`,
        `Order: *#${orderNumber}*`,
        `Amount Paid: *${formatInr(pending.breakdown.grandTotal)}* (${providerLabel} Verified)`,
        `Payment Ref: *${verifiedPaymentId}*`,
        '',
        `👤 *Customer:* ${customerName}`,
        `📞 *Phone:* ${pending.delivery.phone}`,
        `📍 *Address:* ${pending.delivery.address}${pending.delivery.pincode ? ` - ${pending.delivery.pincode}` : ''}`,
        pending.delivery.notes ? `📝 *Notes:* ${pending.delivery.notes}` : '',
        '',
        `🛒 *Items (${orderItems.length}):*`,
        itemsTextList,
        '',
        deliveryOtp ? `🔐 Delivery OTP: *${deliveryOtp}*` : '',
        `✅ Pack & manage: ${adminOrderUrl}`,
      ]
        .filter((line) => line !== '')
        .join('\n');

      const [custEmailRes, custWaRes, mgrEmailRes, mgrWaRes] = await Promise.allSettled([
        sendEmailViaProvider({
          enabled: true,
          to: customerEmail,
          subject: customerSubject,
          textBody: customerTextBody,
          htmlBody: customerHtmlBody,
          audience: 'customer',
        }),
        sendWhatsAppViaProvider({
          enabled: true,
          to: customerWhatsApp,
          message: customerWhatsAppMsg,
          audience: 'customer',
        }),
        sendEmailViaProvider({
          enabled: sendManagerEmail,
          to: managerEmail,
          subject: managerSubject,
          textBody: managerTextBody,
          htmlBody: managerHtmlBody,
          audience: 'store_manager',
        }),
        sendWhatsAppViaProvider({
          enabled: sendManagerWhatsApp,
          to: managerWhatsApp,
          message: managerWhatsAppMsg,
          audience: 'store_manager',
        }),
      ]);

      const fallbackOutcome = (recipient: string) => ({
        attempted: true,
        sent: false,
        provider: 'error',
        recipient,
        reason: 'dispatch_error',
      });

      return {
        dispatchedByServer: true,
        customer: {
          email: custEmailRes.status === 'fulfilled' ? custEmailRes.value : fallbackOutcome(customerEmail),
          whatsapp: custWaRes.status === 'fulfilled' ? custWaRes.value : fallbackOutcome(customerWhatsApp),
        },
        storeManager: {
          email: mgrEmailRes.status === 'fulfilled' ? mgrEmailRes.value : fallbackOutcome(managerEmail),
          whatsapp: mgrWaRes.status === 'fulfilled' ? mgrWaRes.value : fallbackOutcome(managerWhatsApp),
        },
      };
    };

    const notifications = await dispatchOrderBookingNotifications().catch(() => ({
      dispatchedByServer: true,
      customer: {
        email: { attempted: false, sent: false, provider: null, recipient: '', reason: 'dispatch_error' },
        whatsapp: { attempted: false, sent: false, provider: null, recipient: '', reason: 'dispatch_error' },
      },
      storeManager: {
        email: { attempted: false, sent: false, provider: null, recipient: '', reason: 'dispatch_error' },
        whatsapp: { attempted: false, sent: false, provider: null, recipient: '', reason: 'dispatch_error' },
      },
    }));

    return jsonResponse(req, {
      success: true,
      verified: true,
      order: createdOrder,
      orderId: createdOrder.id,
      orderNumber: pending.orderNumber,
      provider: pending.provider,
      gatewayOrderId: verifiedGatewayOrderId,
      paymentId: verifiedPaymentId,
      breakdown: pending.breakdown,
      notifications,
    });
  }

  // Helper utilities for authenticated shipment tracking
  const normalizeTrackingPhone = (raw: string): string => {
    const digits = String(raw || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
  };

  const maskTrackingPhone = (raw: string): string => {
    const d = normalizeTrackingPhone(raw);
    if (d.length < 4) return '••••••••••';
    return `+91 •••••••${d.slice(-3)}`;
  };

  const isCallerOrderOwner = (row: Record<string, any> | null): boolean => {
    if (!row) return false;
    if (supabaseUserId && row.user_id && String(row.user_id) === supabaseUserId) {
      return true;
    }
    if (externalUserId && row.external_user_id && String(row.external_user_id) === externalUserId) {
      return true;
    }
    if (
      authUserEmail &&
      row.customer_email &&
      String(row.customer_email).trim().toLowerCase() === authUserEmail
    ) {
      return true;
    }
    return false;
  };

  // ============================================================================
  // ACTION 3: LIST SIGNED-IN CUSTOMER'S OWN SHIPMENTS
  // ============================================================================
  if (action === 'list_orders') {
    const orderMap = new Map<string, Record<string, any>>();
    const selectCols =
      'id, order_number, store_id, status, grand_total, created_at, delivery_partner, delivery_partner_status, estimated_delivery_time, user_id, external_user_id, customer_email';

    const collectOwned = async (column: string, value: string) => {
      try {
        const { data: rows } = await supabaseAdmin
          .from('orders')
          .select(selectCols)
          .eq(column, value)
          .order('created_at', { ascending: false })
          .limit(25);
        for (const row of rows || []) {
          if (row?.id && isCallerOrderOwner(row) && !orderMap.has(String(row.id))) {
            orderMap.set(String(row.id), row);
          }
        }
      } catch {
        // Gracefully ignore missing optional columns on pre-migration schemas
      }
    };

    if (supabaseUserId) {
      await collectOwned('user_id', supabaseUserId);
    }
    if (externalUserId) {
      await collectOwned('external_user_id', externalUserId);
    }
    if (authUserEmail) {
      await collectOwned('customer_email', authUserEmail);
    }

    const ownedOrders = Array.from(orderMap.values())
      .sort((a, b) => Date.parse(String(b.created_at || 0)) - Date.parse(String(a.created_at || 0)))
      .slice(0, 25);

    const storeNameMap = new Map<string, string>();
    const uniqueStoreIds = Array.from(
      new Set(ownedOrders.map((o) => String(o.store_id || '')).filter(Boolean))
    );
    if (uniqueStoreIds.length > 0) {
      const { data: storeRows } = await supabaseAdmin
        .from('stores')
        .select('id, name')
        .in('id', uniqueStoreIds);
      for (const s of storeRows || []) {
        if (s?.id) storeNameMap.set(String(s.id), String(s.name || ''));
      }
    }

    const summaries = ownedOrders.map((o) => ({
      id: String(o.id),
      order_number: String(o.order_number || ''),
      store_id: String(o.store_id || ''),
      store_name: storeNameMap.get(String(o.store_id || '')) || '',
      status: String(o.status || 'pending'),
      grand_total: Number(o.grand_total || 0),
      created_at: String(o.created_at || ''),
      delivery_partner: o.delivery_partner ? String(o.delivery_partner) : undefined,
      delivery_partner_status: o.delivery_partner_status ? String(o.delivery_partner_status) : undefined,
      estimated_delivery_time: o.estimated_delivery_time ? String(o.estimated_delivery_time) : undefined,
    }));

    return jsonResponse(req, { success: true, orders: summaries });
  }

  // ============================================================================
  // ACTION 4: TRACK SPECIFIC SHIPMENT (ACCOUNT OWNERSHIP OR PHONE VERIFICATION)
  // ============================================================================
  if (action === 'track_order') {
    const rawIdentifier = String(body.orderIdentifier || '').trim();
    if (!rawIdentifier || rawIdentifier.length > 80) {
      return jsonResponse(req, { success: false, error: 'Please enter a valid Order ID or Order Number.' }, 400);
    }

    const cleanOrderNumber = rawIdentifier.replace(/^#/, '').trim().toUpperCase();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawIdentifier);

    let matchedOrder: Record<string, any> | null = null;
    const { data: byOrderNum } = await supabaseAdmin
      .from('orders')
      .select('*')
      .eq('order_number', cleanOrderNumber)
      .maybeSingle();

    if (byOrderNum) {
      matchedOrder = byOrderNum;
    } else if (isUuid) {
      const { data: byId } = await supabaseAdmin
        .from('orders')
        .select('*')
        .eq('id', rawIdentifier)
        .maybeSingle();
      matchedOrder = byId || null;
    }

    if (!matchedOrder) {
      return jsonResponse(
        req,
        {
          success: false,
          error: `No shipment found matching "${rawIdentifier}". Please check your order confirmation.`,
        },
        404
      );
    }

    let storeRecord: Record<string, any> | null = null;
    if (matchedOrder.store_id) {
      const { data: sData } = await supabaseAdmin
        .from('stores')
        .select('*')
        .eq('id', matchedOrder.store_id)
        .maybeSingle();
      storeRecord = sData || null;
    }

    const ownedByAccount = isCallerOrderOwner(matchedOrder);
    let verifiedBy: 'account' | 'phone' | null = ownedByAccount ? 'account' : null;

    if (!verifiedBy) {
      const suppliedPhone = normalizeTrackingPhone(String(body.phone || ''));
      const orderPhone = normalizeTrackingPhone(String(matchedOrder.customer_phone || ''));

      if (!suppliedPhone) {
        return jsonResponse(req, {
          success: true,
          verified: false,
          requiresPhoneVerification: true,
          preview: {
            id: String(matchedOrder.id),
            order_number: String(matchedOrder.order_number || ''),
            created_at: String(matchedOrder.created_at || ''),
            store_name: storeRecord?.name ? String(storeRecord.name) : '',
            masked_phone: maskTrackingPhone(String(matchedOrder.customer_phone || '')),
          },
        });
      }

      if (suppliedPhone.length < 10 || suppliedPhone !== orderPhone) {
        return jsonResponse(
          req,
          {
            success: false,
            error: `Mobile number does not match Order #${matchedOrder.order_number}. Registered mobile ends with ••${orderPhone.slice(-3)}.`,
          },
          403
        );
      }

      verifiedBy = 'phone';
    }

    const { data: orderItems } = await supabaseAdmin
      .from('order_items')
      .select('*')
      .eq('order_id', matchedOrder.id);

    return jsonResponse(req, {
      success: true,
      verified: true,
      verifiedBy,
      order: matchedOrder,
      items: orderItems || [],
      store: storeRecord,
    });
  }

  return jsonResponse(req, { success: false, error: `Unsupported action: ${action}` }, 400);
});
