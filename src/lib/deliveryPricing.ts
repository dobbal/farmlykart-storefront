import type { Store, Product, CartItem } from './types';

export interface CartDeliveryTier {
  id: string;
  min_cart_value: number; // e.g. 0
  max_cart_value: number | null; // e.g. 199 (null or 999999 for open-ended / no upper limit)
  delivery_charge: number; // e.g. 40 (0 for free delivery)
  label?: string; // e.g. 'Small Cart', 'Standard Cart', 'Free Tier'
}

export type DeliveryChargeMode = 'flat_threshold' | 'cart_tiered' | 'product_based' | 'combined';
export type ProductDeliveryFeeStrategy = 'add_to_cart' | 'max_fee' | 'per_item';

export interface StoreDeliveryConfig {
  delivery_charge_mode: DeliveryChargeMode;
  base_delivery_charge: number;
  free_delivery_above: number;
  cart_delivery_tiers: CartDeliveryTier[];
  is_product_delivery_charge_enabled: boolean;
  product_delivery_strategy: ProductDeliveryFeeStrategy;
  free_delivery_item_waives_cart_fee: boolean;
}

export interface ProductDeliveryConfig {
  productId: string;
  delivery_charge: number;
  is_free_delivery: boolean;
  delivery_charge_type: 'standard' | 'fixed' | 'free';
}

export interface DeliveryFeeBreakdown {
  totalDeliveryFee: number;
  cartTierFee: number;
  productExtraFee: number;
  isFreeDelivery: boolean;
  appliedRuleLabel: string;
  qualifiesForFreeDelivery: boolean;
  amountNeededForFreeDelivery: number;
  freeDeliveryThreshold: number;
  nextTier?: {
    threshold: number;
    fee: number;
    amountNeeded: number;
    label: string;
  };
  productBreakdown: {
    productId: string;
    productName: string;
    extraFee: number;
    quantity: number;
    totalExtra: number;
    isFreeDeliveryItem: boolean;
  }[];
}

const STORE_DELIVERY_RULES_PREFIX = 'farmlykart_store_delivery_rules_';
const PRODUCT_DELIVERY_RULES_KEY = 'farmlykart_product_delivery_overrides';

export const DEFAULT_CART_TIERS: CartDeliveryTier[] = [
  { id: 'tier-1', min_cart_value: 0, max_cart_value: 199, delivery_charge: 40, label: 'Small Order (< ₹200)' },
  { id: 'tier-2', min_cart_value: 200, max_cart_value: 499, delivery_charge: 25, label: 'Standard Cart (₹200 - ₹499)' },
  { id: 'tier-3', min_cart_value: 500, max_cart_value: 999999, delivery_charge: 0, label: 'Free Delivery (₹500+)' },
];

/**
 * Retrieves the store delivery configuration with fallbacks
 */
export function getStoreDeliveryConfig(store?: Store | null): StoreDeliveryConfig {
  const storeId = store?.id || 'default';
  let persisted: Partial<StoreDeliveryConfig> | null = null;

  try {
    const raw = localStorage.getItem(`${STORE_DELIVERY_RULES_PREFIX}${storeId}`);
    if (raw) {
      persisted = JSON.parse(raw);
    }
  } catch {
    // Ignore parse errors
  }

  const baseDeliveryCharge =
    persisted?.base_delivery_charge !== undefined
      ? persisted.base_delivery_charge
      : store?.delivery_charge !== undefined
      ? store.delivery_charge
      : 25;

  const freeDeliveryAbove =
    persisted?.free_delivery_above !== undefined
      ? persisted.free_delivery_above
      : store?.free_delivery_above !== undefined
      ? store.free_delivery_above
      : 500;

  const deliveryChargeMode: DeliveryChargeMode =
    persisted?.delivery_charge_mode ||
    (store?.delivery_charge_mode as DeliveryChargeMode) ||
    'combined';

  // Construct tiered slabs from store or defaults
  let tiers: CartDeliveryTier[] = persisted?.cart_delivery_tiers || store?.cart_delivery_tiers || [];
  if (!tiers || tiers.length === 0) {
    if (freeDeliveryAbove > 0 && baseDeliveryCharge > 0) {
      tiers = [
        {
          id: 'tier-1',
          min_cart_value: 0,
          max_cart_value: Math.max(0, freeDeliveryAbove - 1),
          delivery_charge: baseDeliveryCharge,
          label: `Orders below ₹${freeDeliveryAbove}`,
        },
        {
          id: 'tier-2',
          min_cart_value: freeDeliveryAbove,
          max_cart_value: 999999,
          delivery_charge: 0,
          label: `Orders above ₹${freeDeliveryAbove} (FREE)`,
        },
      ];
    } else {
      tiers = [...DEFAULT_CART_TIERS];
    }
  }

  return {
    delivery_charge_mode: deliveryChargeMode,
    base_delivery_charge: baseDeliveryCharge,
    free_delivery_above: freeDeliveryAbove,
    cart_delivery_tiers: tiers,
    is_product_delivery_charge_enabled:
      persisted?.is_product_delivery_charge_enabled !== undefined
        ? persisted.is_product_delivery_charge_enabled
        : store?.is_product_delivery_charge_enabled !== undefined
        ? store.is_product_delivery_charge_enabled
        : true,
    product_delivery_strategy:
      persisted?.product_delivery_strategy ||
      store?.product_delivery_strategy ||
      'add_to_cart',
    free_delivery_item_waives_cart_fee:
      persisted?.free_delivery_item_waives_cart_fee !== undefined
        ? persisted.free_delivery_item_waives_cart_fee
        : true,
  };
}

/**
 * Saves store delivery configuration to local persistence and broadcasts updates
 */
export function saveStoreDeliveryConfig(storeId: string, config: Partial<StoreDeliveryConfig>): StoreDeliveryConfig {
  const current = getStoreDeliveryConfig({ id: storeId } as Store);
  const updated: StoreDeliveryConfig = {
    ...current,
    ...config,
  };

  try {
    localStorage.setItem(`${STORE_DELIVERY_RULES_PREFIX}${storeId}`, JSON.stringify(updated));
    window.dispatchEvent(
      new CustomEvent('farmlykart_delivery_config_updated', {
        detail: { storeId, config: updated },
      })
    );
  } catch (err) {
    console.error('[DeliveryPricing] Failed to save config to localStorage:', err);
  }

  return updated;
}

/**
 * Product-wise delivery override management
 */
export function getProductDeliveryOverrides(): Record<string, ProductDeliveryConfig> {
  try {
    const raw = localStorage.getItem(PRODUCT_DELIVERY_RULES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveProductDeliveryConfig(
  productId: string,
  config: { delivery_charge?: number; is_free_delivery?: boolean; delivery_charge_type?: 'standard' | 'fixed' | 'free' }
): ProductDeliveryConfig {
  const all = getProductDeliveryOverrides();
  const current = all[productId] || {
    productId,
    delivery_charge: 0,
    is_free_delivery: false,
    delivery_charge_type: 'standard',
  };

  const updated: ProductDeliveryConfig = {
    ...current,
    productId,
    delivery_charge: config.delivery_charge !== undefined ? config.delivery_charge : current.delivery_charge,
    is_free_delivery: config.is_free_delivery !== undefined ? config.is_free_delivery : current.is_free_delivery,
    delivery_charge_type: config.delivery_charge_type || (config.is_free_delivery ? 'free' : (config.delivery_charge || 0) > 0 ? 'fixed' : 'standard'),
  };

  all[productId] = updated;

  try {
    localStorage.setItem(PRODUCT_DELIVERY_RULES_KEY, JSON.stringify(all));
    window.dispatchEvent(
      new CustomEvent('farmlykart_product_delivery_updated', {
        detail: { productId, config: updated },
      })
    );
  } catch (err) {
    console.error('[DeliveryPricing] Failed to save product delivery config:', err);
  }

  return updated;
}

export function batchSaveProductDeliveryConfigs(
  productIds: string[],
  config: { delivery_charge?: number; is_free_delivery?: boolean; delivery_charge_type?: 'standard' | 'fixed' | 'free' }
) {
  const all = getProductDeliveryOverrides();
  for (const pid of productIds) {
    all[pid] = {
      productId: pid,
      delivery_charge: config.delivery_charge !== undefined ? config.delivery_charge : 0,
      is_free_delivery: Boolean(config.is_free_delivery),
      delivery_charge_type: config.delivery_charge_type || (config.is_free_delivery ? 'free' : (config.delivery_charge || 0) > 0 ? 'fixed' : 'standard'),
    };
  }

  try {
    localStorage.setItem(PRODUCT_DELIVERY_RULES_KEY, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('farmlykart_products_updated'));
  } catch (err) {
    console.error('[DeliveryPricing] Failed to batch save product delivery configs:', err);
  }
}

/**
 * Hydrates a product with its delivery charge configurations from DB or local overrides
 */
export function getProductDeliveryInfo(product: Product): {
  delivery_charge: number;
  is_free_delivery: boolean;
  delivery_charge_type: 'standard' | 'fixed' | 'free';
} {
  const overrides = getProductDeliveryOverrides();
  const override = overrides[product.id];

  if (override) {
    return {
      delivery_charge: override.delivery_charge || 0,
      is_free_delivery: Boolean(override.is_free_delivery),
      delivery_charge_type: override.delivery_charge_type || 'standard',
    };
  }

  const charge = (product as any).delivery_charge || 0;
  const isFree = Boolean((product as any).is_free_delivery);
  const chargeType = (product as any).delivery_charge_type || (isFree ? 'free' : charge > 0 ? 'fixed' : 'standard');

  return {
    delivery_charge: charge,
    is_free_delivery: isFree,
    delivery_charge_type: chargeType,
  };
}

/**
 * Core unified calculation engine for delivery pricing:
 * Handles:
 * 1. Product-wise delivery fees (fixed surcharge, free delivery items)
 * 2. Cart price-wise tiers / slabs (e.g. <₹200 = ₹40, ₹200-499 = ₹25, ₹500+ = FREE)
 * 3. Combined rules and free delivery item waivers
 */
export function calculateDeliveryFee(
  arg1: (CartItem | { product: Product; quantity: number })[] | Store | null | undefined,
  arg2?: (CartItem | { product: Product; quantity: number })[] | Store | null | undefined,
  fulfillmentMode: 'delivery' | 'pickup' = 'delivery'
): DeliveryFeeBreakdown {
  // Normalize arguments: support both (items, store) and (store, items) signatures safely
  let store: Store | null = null;
  let rawItems: (CartItem | { product: Product; quantity: number })[] = [];

  if (Array.isArray(arg1)) {
    rawItems = arg1;
    store = (arg2 && !Array.isArray(arg2)) ? (arg2 as Store) : null;
  } else if (Array.isArray(arg2)) {
    rawItems = arg2;
    store = (arg1 && !Array.isArray(arg1)) ? (arg1 as Store) : null;
  } else {
    store = ((arg1 && typeof arg1 === 'object') ? arg1 : (arg2 && typeof arg2 === 'object') ? arg2 : null) as Store | null;
    rawItems = [];
  }

  if (fulfillmentMode === 'pickup') {
    return {
      totalDeliveryFee: 0,
      cartTierFee: 0,
      productExtraFee: 0,
      isFreeDelivery: true,
      appliedRuleLabel: 'Self Store Pickup (Free)',
      qualifiesForFreeDelivery: true,
      amountNeededForFreeDelivery: 0,
      freeDeliveryThreshold: 0,
      productBreakdown: [],
    };
  }

  const items = Array.isArray(rawItems) ? rawItems.filter(Boolean) : [];
  const config = getStoreDeliveryConfig(store);
  const itemsTotal = items.reduce((sum, i) => {
    const price = Number(i?.product?.price) || 0;
    const qty = Number(i?.quantity) || 1;
    return sum + (price * qty);
  }, 0);

  // 1. Inspect product-wise delivery rules
  const productBreakdown = items
    .filter((item) => Boolean(item && item.product))
    .map((item) => {
      const info = getProductDeliveryInfo(item.product);
      const qty = Number(item.quantity) || 1;
      return {
        productId: item.product.id,
        productName: item.product.name,
        extraFee: info.delivery_charge,
        quantity: qty,
        totalExtra:
          config.product_delivery_strategy === 'per_item'
            ? info.delivery_charge * qty
            : info.delivery_charge,
        isFreeDeliveryItem: info.is_free_delivery || info.delivery_charge_type === 'free',
      };
    })
    .filter((p) => p.extraFee > 0 || p.isFreeDeliveryItem);

  const hasFreeDeliveryItem = productBreakdown.some((p) => p.isFreeDeliveryItem);

  // Calculate product extra fee based on strategy
  let productExtraFee = 0;
  if (config.is_product_delivery_charge_enabled && productBreakdown.length > 0) {
    if (config.product_delivery_strategy === 'max_fee') {
      productExtraFee = Math.max(0, ...productBreakdown.map((p) => p.extraFee));
    } else {
      productExtraFee = productBreakdown.reduce((sum, p) => sum + p.totalExtra, 0);
    }
  }

  // 2. Calculate Cart Price-wise Delivery Fee
  let cartTierFee = config.base_delivery_charge;
  let appliedRuleLabel = `Standard Delivery (₹${config.base_delivery_charge})`;
  let freeDeliveryThreshold = config.free_delivery_above || 500;

  if (config.delivery_charge_mode === 'cart_tiered' || config.delivery_charge_mode === 'combined') {
    const sortedTiers = [...config.cart_delivery_tiers].sort((a, b) => a.min_cart_value - b.min_cart_value);

    // Find the matching slab
    const matchedTier = sortedTiers.find(
      (t) => itemsTotal >= t.min_cart_value && itemsTotal <= (t.max_cart_value || 999999)
    );

    if (matchedTier) {
      cartTierFee = matchedTier.delivery_charge;
      appliedRuleLabel =
        matchedTier.delivery_charge === 0
          ? matchedTier.label || `Free Delivery on Cart (₹${matchedTier.min_cart_value}+)`
          : matchedTier.label || `Cart Tier ₹${matchedTier.min_cart_value} - ₹${matchedTier.max_cart_value}: ₹${matchedTier.delivery_charge}`;
    } else if (freeDeliveryThreshold > 0 && itemsTotal >= freeDeliveryThreshold) {
      cartTierFee = 0;
      appliedRuleLabel = `Free Delivery on orders above ₹${freeDeliveryThreshold}`;
    }

    // Identify free delivery threshold from tiers if applicable
    const freeTier = sortedTiers.find((t) => t.delivery_charge === 0);
    if (freeTier) {
      freeDeliveryThreshold = freeTier.min_cart_value;
    }
  } else if (config.delivery_charge_mode === 'flat_threshold') {
    if (freeDeliveryThreshold > 0 && itemsTotal >= freeDeliveryThreshold) {
      cartTierFee = 0;
      appliedRuleLabel = `Free Delivery (Orders above ₹${freeDeliveryThreshold})`;
    } else {
      cartTierFee = config.base_delivery_charge;
      appliedRuleLabel = `Flat Delivery Charge (₹${config.base_delivery_charge})`;
    }
  } else if (config.delivery_charge_mode === 'product_based') {
    cartTierFee = 0;
    appliedRuleLabel = 'Product-based Delivery Pricing';
  }

  // 3. Free delivery item waiver
  if (hasFreeDeliveryItem && config.free_delivery_item_waives_cart_fee) {
    cartTierFee = 0;
    appliedRuleLabel = 'Free Delivery (Special Free Delivery Item in Cart)';
  }

  // 4. Combine Fees
  let totalDeliveryFee = cartTierFee;
  if (config.delivery_charge_mode === 'product_based') {
    totalDeliveryFee = productExtraFee;
  } else if (config.delivery_charge_mode === 'combined') {
    if (config.product_delivery_strategy === 'max_fee') {
      totalDeliveryFee = Math.max(cartTierFee, productExtraFee);
    } else {
      totalDeliveryFee = cartTierFee + productExtraFee;
    }
  }

  const isFreeDelivery = totalDeliveryFee === 0;
  const qualifiesForFreeDelivery = isFreeDelivery || (freeDeliveryThreshold > 0 && itemsTotal >= freeDeliveryThreshold);
  const amountNeededForFreeDelivery = Math.max(0, freeDeliveryThreshold - itemsTotal);

  // 5. Next Tier Detection for customer upsell prompt
  let nextTier: DeliveryFeeBreakdown['nextTier'] = undefined;
  if (config.delivery_charge_mode === 'cart_tiered' || config.delivery_charge_mode === 'combined') {
    const sortedTiers = [...config.cart_delivery_tiers].sort((a, b) => a.min_cart_value - b.min_cart_value);
    const candidateTier = sortedTiers.find(
      (t) => t.min_cart_value > itemsTotal && t.delivery_charge < cartTierFee
    );

    if (candidateTier) {
      nextTier = {
        threshold: candidateTier.min_cart_value,
        fee: candidateTier.delivery_charge,
        amountNeeded: Math.max(0, candidateTier.min_cart_value - itemsTotal),
        label: candidateTier.label || (candidateTier.delivery_charge === 0 ? 'FREE Delivery' : `₹${candidateTier.delivery_charge} Delivery`),
      };
    }
  }

  return {
    totalDeliveryFee,
    cartTierFee,
    productExtraFee,
    isFreeDelivery,
    appliedRuleLabel,
    qualifiesForFreeDelivery,
    amountNeededForFreeDelivery,
    freeDeliveryThreshold,
    nextTier,
    productBreakdown,
  };
}
