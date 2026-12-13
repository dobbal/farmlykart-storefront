import { supabase } from '@/lib/supabase';
import { getAdminAuthHeaders } from '@/lib/adminSession';

export type FeeCalculationType = 'fixed' | 'percentage';
export type AdminDeliveryCostMode = 'store_rules' | 'platform_flat';

export interface CheckoutFeesConfig {
  includeDeliveryCost: boolean;
  deliveryCostMode: AdminDeliveryCostMode;
  platformDeliveryFee: number;
  platformFreeDeliveryAbove: number;

  includeConvenienceCost: boolean;
  convenienceFeeType: FeeCalculationType;
  convenienceFeeValue: number;
  convenienceFeeLabel: string;
  waiveConvenienceAbove: number;

  includePaymentPlatformCost: boolean;
  paymentPlatformFeeType: FeeCalculationType;
  paymentPlatformFeeValue: number;
  paymentPlatformFeeLabel: string;

  updatedAt?: string;
}

export interface CheckoutChargesBreakdown {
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
}

export const CHECKOUT_FEES_STORAGE_KEY = 'farmlykart_checkout_fees_config';
export const CHECKOUT_FEES_EVENT = 'farmlykart_checkout_fees_updated';

export const DEFAULT_CHECKOUT_FEES_CONFIG: CheckoutFeesConfig = {
  includeDeliveryCost: true,
  deliveryCostMode: 'store_rules',
  platformDeliveryFee: 25,
  platformFreeDeliveryAbove: 500,

  includeConvenienceCost: false,
  convenienceFeeType: 'fixed',
  convenienceFeeValue: 10,
  convenienceFeeLabel: 'Convenience Fee',
  waiveConvenienceAbove: 0,

  includePaymentPlatformCost: false,
  paymentPlatformFeeType: 'percentage',
  paymentPlatformFeeValue: 2,
  paymentPlatformFeeLabel: 'Payment Platform Fee',
};

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num * 100) / 100));
}

function cleanLabel(val: unknown, fallback: string): string {
  const str = typeof val === 'string' ? val.trim().slice(0, 60) : '';
  return str || fallback;
}

export function normalizeCheckoutFeesConfig(raw: any): CheckoutFeesConfig | null {
  if (!raw || typeof raw !== 'object') return null;

  const convenienceFeeType: FeeCalculationType =
    raw.convenienceFeeType === 'percentage' ? 'percentage' : 'fixed';
  const paymentPlatformFeeType: FeeCalculationType =
    raw.paymentPlatformFeeType === 'fixed' ? 'fixed' : 'percentage';
  const deliveryCostMode: AdminDeliveryCostMode =
    raw.deliveryCostMode === 'platform_flat' ? 'platform_flat' : 'store_rules';

  return {
    includeDeliveryCost: raw.includeDeliveryCost !== false,
    deliveryCostMode,
    platformDeliveryFee: clampNumber(raw.platformDeliveryFee, 0, 10000, DEFAULT_CHECKOUT_FEES_CONFIG.platformDeliveryFee),
    platformFreeDeliveryAbove: clampNumber(raw.platformFreeDeliveryAbove, 0, 100000, DEFAULT_CHECKOUT_FEES_CONFIG.platformFreeDeliveryAbove),

    includeConvenienceCost: Boolean(raw.includeConvenienceCost),
    convenienceFeeType,
    convenienceFeeValue: clampNumber(
      raw.convenienceFeeValue,
      0,
      convenienceFeeType === 'percentage' ? 25 : 10000,
      DEFAULT_CHECKOUT_FEES_CONFIG.convenienceFeeValue
    ),
    convenienceFeeLabel: cleanLabel(raw.convenienceFeeLabel, DEFAULT_CHECKOUT_FEES_CONFIG.convenienceFeeLabel),
    waiveConvenienceAbove: clampNumber(raw.waiveConvenienceAbove, 0, 100000, 0),

    includePaymentPlatformCost: Boolean(raw.includePaymentPlatformCost),
    paymentPlatformFeeType,
    paymentPlatformFeeValue: clampNumber(
      raw.paymentPlatformFeeValue,
      0,
      paymentPlatformFeeType === 'percentage' ? 15 : 10000,
      DEFAULT_CHECKOUT_FEES_CONFIG.paymentPlatformFeeValue
    ),
    paymentPlatformFeeLabel: cleanLabel(raw.paymentPlatformFeeLabel, DEFAULT_CHECKOUT_FEES_CONFIG.paymentPlatformFeeLabel),

    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function getCheckoutFeesConfig(): CheckoutFeesConfig {
  if (typeof window === 'undefined') return DEFAULT_CHECKOUT_FEES_CONFIG;
  try {
    const raw = localStorage.getItem(CHECKOUT_FEES_STORAGE_KEY);
    if (!raw) return DEFAULT_CHECKOUT_FEES_CONFIG;
    return normalizeCheckoutFeesConfig(JSON.parse(raw)) || DEFAULT_CHECKOUT_FEES_CONFIG;
  } catch {
    return DEFAULT_CHECKOUT_FEES_CONFIG;
  }
}

let inFlightFeesFetch: Promise<CheckoutFeesConfig> | null = null;

/**
 * Fetches admin-decided checkout fees globally from both server endpoint and Supabase admin_config.
 */
export async function fetchCheckoutFeesConfigFromServer(): Promise<CheckoutFeesConfig> {
  if (typeof window === 'undefined') return DEFAULT_CHECKOUT_FEES_CONFIG;
  if (inFlightFeesFetch) return inFlightFeesFetch;

  inFlightFeesFetch = (async () => {
    const serverPromise = fetch('/api/checkout-fees-config', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        return normalizeCheckoutFeesConfig(data);
      })
      .catch(() => null);

    const supabasePromise = (async () => {
      try {
        const { data, error } = await supabase
          .from('admin_config')
          .select('checkout_fees_config, updated_at')
          .eq('id', 1)
          .maybeSingle();
        if (error || !data?.checkout_fees_config) return null;
        const normalized = normalizeCheckoutFeesConfig(data.checkout_fees_config);
        if (normalized && !normalized.updatedAt && typeof data.updated_at === 'string') {
          normalized.updatedAt = data.updated_at;
        }
        return normalized;
      } catch {
        return null;
      }
    })();

    try {
      const [serverCfg, supabaseCfg] = await Promise.all([serverPromise, supabasePromise]);

      let chosen: CheckoutFeesConfig | null = null;
      if (serverCfg && supabaseCfg) {
        const serverTs = serverCfg.updatedAt ? Date.parse(serverCfg.updatedAt) : 0;
        const supaTs = supabaseCfg.updatedAt ? Date.parse(supabaseCfg.updatedAt) : 0;
        chosen = serverTs > supaTs ? serverCfg : supabaseCfg;
      } else {
        chosen = supabaseCfg || serverCfg;
      }

      const finalConfig = chosen || getCheckoutFeesConfig();

      try {
        localStorage.setItem(CHECKOUT_FEES_STORAGE_KEY, JSON.stringify(finalConfig));
      } catch {
        // ignore quota issues
      }

      window.dispatchEvent(
        new CustomEvent(CHECKOUT_FEES_EVENT, {
          detail: { config: finalConfig },
        })
      );

      return finalConfig;
    } catch {
      return getCheckoutFeesConfig();
    } finally {
      inFlightFeesFetch = null;
    }
  })();

  return inFlightFeesFetch;
}

/**
 * Persists admin checkout fee settings globally (localStorage + server + Supabase admin_config).
 */
export async function saveCheckoutFeesConfig(config: CheckoutFeesConfig): Promise<CheckoutFeesConfig> {
  const normalized = normalizeCheckoutFeesConfig(config) || DEFAULT_CHECKOUT_FEES_CONFIG;
  const stamped: CheckoutFeesConfig = {
    ...normalized,
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CHECKOUT_FEES_STORAGE_KEY, JSON.stringify(stamped));
    } catch {
      // ignore
    }

    window.dispatchEvent(
      new CustomEvent(CHECKOUT_FEES_EVENT, {
        detail: { config: stamped },
      })
    );
  }

  await Promise.allSettled([
    fetch('/api/checkout-fees-config', {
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
        checkout_fees_config: stamped,
        updated_at: stamped.updatedAt,
      })
      .eq('id', 1),
  ]);

  return stamped;
}

function roundMoney(amount: number): number {
  return Math.round((Number(amount) || 0) * 100) / 100;
}

/**
 * Calculates itemized checkout payment charges based on store delivery breakdown and Platform Admin fee rules.
 */
export function calculateCheckoutCharges(params: {
  itemsTotal: number;
  storeDeliveryFee: number;
  storeDeliveryLabel?: string;
  storeAmountNeededForFreeDelivery?: number;
  config?: CheckoutFeesConfig | null;
}): CheckoutChargesBreakdown {
  const cfg = params.config || getCheckoutFeesConfig();
  const itemsTotal = Math.max(0, roundMoney(params.itemsTotal));

  // 1. Delivery cost
  let deliveryFee = 0;
  let deliveryLabel = params.storeDeliveryLabel || 'Delivery';
  let amountNeededForFreeDelivery = 0;

  if (cfg.includeDeliveryCost) {
    if (cfg.deliveryCostMode === 'platform_flat') {
      const qualifiesFree =
        cfg.platformFreeDeliveryAbove > 0 && itemsTotal >= cfg.platformFreeDeliveryAbove;
      deliveryFee = qualifiesFree ? 0 : roundMoney(cfg.platformDeliveryFee);
      deliveryLabel = qualifiesFree
        ? `Free delivery on orders ₹${cfg.platformFreeDeliveryAbove}+`
        : cfg.platformFreeDeliveryAbove > 0
          ? `Platform delivery (Free above ₹${cfg.platformFreeDeliveryAbove})`
          : 'Platform flat delivery';
      amountNeededForFreeDelivery =
        !qualifiesFree && cfg.platformFreeDeliveryAbove > 0
          ? Math.max(0, roundMoney(cfg.platformFreeDeliveryAbove - itemsTotal))
          : 0;
    } else {
      deliveryFee = Math.max(0, roundMoney(params.storeDeliveryFee));
      deliveryLabel = params.storeDeliveryLabel || (deliveryFee === 0 ? 'Free Delivery' : 'Store Delivery');
      amountNeededForFreeDelivery = Math.max(0, roundMoney(params.storeAmountNeededForFreeDelivery || 0));
    }
  } else {
    deliveryFee = 0;
    deliveryLabel = 'Waived by Admin';
    amountNeededForFreeDelivery = 0;
  }

  // 2. Convenience cost
  let convenienceFee = 0;
  let convenienceWaived = false;
  if (cfg.includeConvenienceCost && itemsTotal > 0) {
    if (cfg.waiveConvenienceAbove > 0 && itemsTotal >= cfg.waiveConvenienceAbove) {
      convenienceFee = 0;
      convenienceWaived = true;
    } else if (cfg.convenienceFeeType === 'percentage') {
      convenienceFee = roundMoney((itemsTotal * cfg.convenienceFeeValue) / 100);
    } else {
      convenienceFee = roundMoney(cfg.convenienceFeeValue);
    }
  }

  // 3. Payment platform cost (e.g., Razorpay gateway fee)
  let paymentPlatformFee = 0;
  if (cfg.includePaymentPlatformCost && itemsTotal > 0) {
    if (cfg.paymentPlatformFeeType === 'percentage') {
      const taxableBase = itemsTotal + deliveryFee + convenienceFee;
      paymentPlatformFee = roundMoney((taxableBase * cfg.paymentPlatformFeeValue) / 100);
    } else {
      paymentPlatformFee = roundMoney(cfg.paymentPlatformFeeValue);
    }
  }

  const grandTotal = roundMoney(itemsTotal + deliveryFee + convenienceFee + paymentPlatformFee);

  return {
    itemsTotal,
    deliveryFee,
    deliveryLabel,
    isDeliveryIncluded: cfg.includeDeliveryCost,
    amountNeededForFreeDelivery,
    convenienceFee,
    convenienceLabel: cfg.convenienceFeeLabel || 'Convenience Fee',
    isConvenienceIncluded: cfg.includeConvenienceCost,
    convenienceWaived,
    paymentPlatformFee,
    paymentPlatformLabel: cfg.paymentPlatformFeeLabel || 'Payment Platform Fee',
    isPaymentPlatformIncluded: cfg.includePaymentPlatformCost,
    grandTotal,
  };
}
