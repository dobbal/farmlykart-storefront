import { supabase } from '@/lib/supabase';
import { getAdminAuthHeaders } from '@/lib/adminSession';

export type PaymentProviderId = 'razorpay' | 'cashfree' | 'stripe' | 'phonepe' | 'payu';

export interface ProviderEnvChecklistItem {
  key: string;
  required: boolean;
  isSet: boolean;
  isSecret: boolean;
  description: string;
}

export interface ServerPaymentProviderStatus {
  id: PaymentProviderId;
  name: string;
  tagline: string;
  supportedMethods: string[];
  configured: boolean;
  mode: 'live' | 'sandbox' | 'test' | 'custom' | null;
  keyPreview: string | null;
  publicKey: string | null;
  webhookConfigured: boolean;
  webhookPath: string;
  envChecklist: ProviderEnvChecklistItem[];
}

export interface PaymentProviderAdminSetting {
  enabled: boolean;
  displayName?: string;
}

export interface PaymentProvidersAdminConfig {
  defaultProvider: PaymentProviderId;
  providers: Record<PaymentProviderId, PaymentProviderAdminSetting>;
  updatedAt?: string;
}

export interface ProviderConnectionTestResult {
  success: boolean;
  provider: PaymentProviderId;
  configured: boolean;
  mode: string | null;
  keyPreview: string | null;
  latencyMs: number;
  message: string;
}

export const ALL_PAYMENT_PROVIDERS: PaymentProviderId[] = [
  'razorpay',
  'cashfree',
  'stripe',
  'phonepe',
  'payu',
];

export const PAYMENT_PROVIDER_LABELS: Record<PaymentProviderId, string> = {
  razorpay: 'Razorpay',
  cashfree: 'Cashfree Payments',
  stripe: 'Stripe',
  phonepe: 'PhonePe PG',
  payu: 'PayU India',
};

export const PAYMENT_PROVIDERS_STORAGE_KEY = 'farmlykart_payment_providers_config';
export const PAYMENT_PROVIDERS_EVENT = 'farmlykart_payment_providers_updated';

export const DEFAULT_PAYMENT_PROVIDERS_CONFIG: PaymentProvidersAdminConfig = {
  defaultProvider: 'razorpay',
  providers: {
    razorpay: { enabled: true },
    cashfree: { enabled: false },
    stripe: { enabled: false },
    phonepe: { enabled: false },
    payu: { enabled: false },
  },
};

export function normalizePaymentProvidersConfig(raw: any): PaymentProvidersAdminConfig | null {
  if (!raw || typeof raw !== 'object') return null;

  const providers = {} as Record<PaymentProviderId, PaymentProviderAdminSetting>;
  for (const id of ALL_PAYMENT_PROVIDERS) {
    const entry = raw.providers?.[id];
    const cleanName =
      typeof entry?.displayName === 'string' ? entry.displayName.trim().slice(0, 48) : undefined;
    providers[id] = {
      enabled:
        typeof entry?.enabled === 'boolean'
          ? entry.enabled
          : DEFAULT_PAYMENT_PROVIDERS_CONFIG.providers[id].enabled,
      ...(cleanName ? { displayName: cleanName } : {}),
    };
  }

  const defaultProvider: PaymentProviderId = ALL_PAYMENT_PROVIDERS.includes(raw.defaultProvider)
    ? raw.defaultProvider
    : 'razorpay';

  return {
    defaultProvider,
    providers,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function getPaymentProvidersAdminConfig(): PaymentProvidersAdminConfig {
  if (typeof window === 'undefined') return DEFAULT_PAYMENT_PROVIDERS_CONFIG;
  try {
    const raw = localStorage.getItem(PAYMENT_PROVIDERS_STORAGE_KEY);
    if (!raw) return DEFAULT_PAYMENT_PROVIDERS_CONFIG;
    return normalizePaymentProvidersConfig(JSON.parse(raw)) || DEFAULT_PAYMENT_PROVIDERS_CONFIG;
  } catch {
    return DEFAULT_PAYMENT_PROVIDERS_CONFIG;
  }
}

export async function fetchServerPaymentProviders(): Promise<ServerPaymentProviderStatus[]> {
  try {
    const res = await fetch('/api/payments/providers', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.providers) ? (data.providers as ServerPaymentProviderStatus[]) : [];
  } catch {
    return [];
  }
}

let inFlightConfigFetch: Promise<PaymentProvidersAdminConfig> | null = null;

export async function fetchPaymentProvidersAdminConfig(): Promise<PaymentProvidersAdminConfig> {
  if (typeof window === 'undefined') return DEFAULT_PAYMENT_PROVIDERS_CONFIG;
  if (inFlightConfigFetch) return inFlightConfigFetch;

  inFlightConfigFetch = (async () => {
    const serverPromise = fetch('/api/payment-providers-config', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        return normalizePaymentProvidersConfig(await res.json());
      })
      .catch(() => null);

    const supabasePromise = (async () => {
      try {
        const { data, error } = await supabase
          .from('admin_config')
          .select('payment_providers_config, updated_at')
          .eq('id', 1)
          .maybeSingle();
        if (error || !data?.payment_providers_config) return null;
        const normalized = normalizePaymentProvidersConfig(data.payment_providers_config);
        if (normalized && !normalized.updatedAt && typeof data.updated_at === 'string') {
          normalized.updatedAt = data.updated_at;
        }
        return normalized;
      } catch {
        return null;
      }
    })();

    try {
      const [serverCfg, supaCfg] = await Promise.all([serverPromise, supabasePromise]);
      let chosen: PaymentProvidersAdminConfig | null = null;
      if (serverCfg && supaCfg) {
        const sTs = serverCfg.updatedAt ? Date.parse(serverCfg.updatedAt) : 0;
        const dbTs = supaCfg.updatedAt ? Date.parse(supaCfg.updatedAt) : 0;
        chosen = sTs > dbTs ? serverCfg : supaCfg;
      } else {
        chosen = supaCfg || serverCfg;
      }

      const finalCfg = chosen || getPaymentProvidersAdminConfig();
      try {
        localStorage.setItem(PAYMENT_PROVIDERS_STORAGE_KEY, JSON.stringify(finalCfg));
      } catch {
        // ignore quota issues
      }
      window.dispatchEvent(
        new CustomEvent(PAYMENT_PROVIDERS_EVENT, { detail: { config: finalCfg } })
      );
      return finalCfg;
    } finally {
      inFlightConfigFetch = null;
    }
  })();

  return inFlightConfigFetch;
}

export async function savePaymentProvidersAdminConfig(
  config: PaymentProvidersAdminConfig
): Promise<PaymentProvidersAdminConfig> {
  const normalized = normalizePaymentProvidersConfig(config) || DEFAULT_PAYMENT_PROVIDERS_CONFIG;
  const stamped: PaymentProvidersAdminConfig = {
    ...normalized,
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(PAYMENT_PROVIDERS_STORAGE_KEY, JSON.stringify(stamped));
    } catch {
      // ignore
    }
    window.dispatchEvent(
      new CustomEvent(PAYMENT_PROVIDERS_EVENT, { detail: { config: stamped } })
    );
  }

  await Promise.allSettled([
    fetch('/api/payment-providers-config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAdminAuthHeaders(),
      },
      body: JSON.stringify(stamped),
    }).catch(() => null),
    supabase
      .from('admin_config')
      .update({
        payment_providers_config: stamped,
        updated_at: stamped.updatedAt,
      })
      .eq('id', 1),
  ]);

  return stamped;
}

export async function testPaymentProviderConnection(
  provider: PaymentProviderId
): Promise<ProviderConnectionTestResult> {
  try {
    const res = await fetch('/api/payments/test-connection', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAdminAuthHeaders(),
      },
      body: JSON.stringify({ provider }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(data?.success),
      provider,
      configured: Boolean(data?.configured),
      mode: data?.mode || null,
      keyPreview: typeof data?.keyPreview === 'string' ? data.keyPreview : null,
      latencyMs: Number(data?.latencyMs) || 0,
      message:
        typeof data?.message === 'string'
          ? data.message
          : res.ok
            ? `Connected to ${PAYMENT_PROVIDER_LABELS[provider]} API.`
            : `Could not verify ${PAYMENT_PROVIDER_LABELS[provider]} connection.`,
    };
  } catch {
    return {
      success: false,
      provider,
      configured: false,
      mode: null,
      keyPreview: null,
      latencyMs: 0,
      message: 'Network error while reaching the payment server route.',
    };
  }
}

// ============================================================================
// CASHFREE JS SDK v3 LOADER & MODAL CHECKOUT
// ============================================================================
interface CashfreeCheckoutResult {
  error?: { message?: string };
  redirect?: boolean;
  paymentDetails?: { paymentMessage?: string };
}

interface CashfreeSDKInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: '_modal' | '_self' | '_blank';
  }) => Promise<CashfreeCheckoutResult>;
}

declare global {
  interface Window {
    Cashfree?: (options: { mode: 'sandbox' | 'production' }) => CashfreeSDKInstance;
  }
}

const CASHFREE_SDK_SRC = 'https://sdk.cashfree.com/js/v3/cashfree.js';
let cashfreeScriptPromise: Promise<void> | null = null;

export function loadCashfreeCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Cashfree Checkout requires a browser environment.'));
  }
  if (window.Cashfree) return Promise.resolve();
  if (cashfreeScriptPromise) return cashfreeScriptPromise;

  cashfreeScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CASHFREE_SDK_SRC}"]`);
    if (existing) {
      if (window.Cashfree) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          cashfreeScriptPromise = null;
          reject(new Error('Failed to load Cashfree Checkout SDK.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = CASHFREE_SDK_SRC;
    script.async = true;
    script.onload = () => {
      if (window.Cashfree) resolve();
      else {
        cashfreeScriptPromise = null;
        reject(new Error('Cashfree Checkout SDK did not initialize.'));
      }
    };
    script.onerror = () => {
      cashfreeScriptPromise = null;
      reject(new Error('Could not load Cashfree Checkout SDK. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return cashfreeScriptPromise;
}

export async function openCashfreeModalCheckout(params: {
  paymentSessionId: string;
  mode: 'sandbox' | 'production';
}): Promise<void> {
  await loadCashfreeCheckoutScript();
  if (!window.Cashfree) {
    throw new Error('Cashfree Checkout SDK is unavailable in this browser.');
  }
  const cashfree = window.Cashfree({ mode: params.mode });
  const result = await cashfree.checkout({
    paymentSessionId: params.paymentSessionId,
    redirectTarget: '_modal',
  });
  if (result?.error) {
    throw new Error(result.error.message || 'Cashfree payment was cancelled or failed.');
  }
}

// ============================================================================
// UNIFIED MULTI-PROVIDER CREATE ORDER & VERIFY HELPERS
// ============================================================================
export interface UnifiedCreateOrderResponse {
  success: boolean;
  provider: PaymentProviderId;
  orderId: string;
  amountPaise: number;
  currency: string;
  mode: string | null;
  // Provider-specific fields
  keyId?: string;
  paymentSessionId?: string;
  checkoutUrl?: string;
  payuActionUrl?: string;
  payuFields?: Record<string, string>;
  error?: string;
}

export async function createProviderPaymentOrder(params: {
  provider: PaymentProviderId;
  amountPaise: number;
  receipt: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  returnUrl?: string;
  notes?: Record<string, string>;
}): Promise<UnifiedCreateOrderResponse> {
  const res = await fetch('/api/payments/create-order', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAdminAuthHeaders(),
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Could not create ${PAYMENT_PROVIDER_LABELS[params.provider]} order.`);
  }
  return data as UnifiedCreateOrderResponse;
}

export interface UnifiedVerifyPaymentResponse {
  success: boolean;
  verified: boolean;
  provider: PaymentProviderId;
  orderId: string;
  paymentId: string;
  paymentMethod: string;
  amountPaise: number;
  error?: string;
}

export async function verifyProviderPayment(params: {
  provider: PaymentProviderId;
  orderId?: string;
  sessionId?: string;
  merchantTransactionId?: string;
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
  expectedAmountPaise?: number;
}): Promise<UnifiedVerifyPaymentResponse> {
  const res = await fetch('/api/payments/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAdminAuthHeaders(),
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.verified) {
    throw new Error(data?.error || `${PAYMENT_PROVIDER_LABELS[params.provider]} payment verification failed.`);
  }
  return data as UnifiedVerifyPaymentResponse;
}
