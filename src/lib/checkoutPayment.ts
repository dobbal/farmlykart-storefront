import { getActiveSupabaseCredentials, waitForSupabaseSync } from '@/lib/supabase';
import type { CheckoutChargesBreakdown } from '@/lib/checkoutFees';
import type { PaymentProviderId } from '@/lib/paymentProviders';
import type { Order, OrderItem, Store } from '@/lib/types';

export type PaymentAuthProvider = 'firebase' | 'supabase';

export interface CustomerShipmentSummary {
  id: string;
  order_number: string;
  store_id: string;
  store_name?: string;
  status: string;
  grand_total: number;
  created_at: string;
  delivery_partner?: string;
  delivery_partner_status?: string;
  estimated_delivery_time?: string;
}

export interface TrackCustomerShipmentPreview {
  id: string;
  order_number: string;
  created_at: string;
  store_name?: string;
  masked_phone: string;
}

export interface TrackCustomerShipmentResult {
  success: boolean;
  verified: boolean;
  verifiedBy?: 'account' | 'phone';
  requiresPhoneVerification?: boolean;
  preview?: TrackCustomerShipmentPreview;
  order?: Order;
  items?: OrderItem[];
  store?: Store | null;
}

export interface CheckoutPaymentItemInput {
  productId: string;
  quantity: number;
}

export interface CheckoutDeliveryInput {
  name: string;
  phone: string;
  email?: string;
  address: string;
  pincode?: string;
  notes?: string;
}

export interface InitiateCheckoutPaymentParams {
  accessToken: string;
  authProvider?: PaymentAuthProvider;
  provider: PaymentProviderId;
  storeId: string;
  items: CheckoutPaymentItemInput[];
  delivery: CheckoutDeliveryInput;
  returnUrl: string;
}

export interface InitiateCheckoutPaymentResult {
  orderNumber: string;
  provider: PaymentProviderId;
  amountPaise: number;
  breakdown: CheckoutChargesBreakdown;
  checkoutToken: string;
  gatewayOrder: {
    provider: PaymentProviderId;
    orderId: string;
    keyId?: string;
    paymentSessionId?: string;
    checkoutUrl?: string;
    payuActionUrl?: string;
    payuFields?: Record<string, string>;
    mode?: string;
    amountPaise: number;
    currency: string;
    receipt?: string;
  };
}

export interface VerifyCheckoutPaymentParams {
  accessToken: string;
  authProvider?: PaymentAuthProvider;
  checkoutToken: string;
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
  orderId?: string;
  sessionId?: string;
  merchantTransactionId?: string;
}

export interface OrderNotificationChannelOutcome {
  attempted: boolean;
  sent: boolean;
  provider: string | null;
  recipient: string;
  reason?: string;
}

export interface OrderBookingNotificationsResult {
  dispatchedByServer: boolean;
  customer: {
    email: OrderNotificationChannelOutcome;
    whatsapp: OrderNotificationChannelOutcome;
  };
  storeManager: {
    email: OrderNotificationChannelOutcome;
    whatsapp: OrderNotificationChannelOutcome;
  };
}

export interface VerifyCheckoutPaymentResult {
  verified: boolean;
  order: Order;
  orderId: string;
  orderNumber: string;
  provider: PaymentProviderId;
  gatewayOrderId: string;
  paymentId: string;
  breakdown: CheckoutChargesBreakdown;
  notifications?: OrderBookingNotificationsResult;
}

function getConfiguredPaymentFunctionName(): string {
  const envName =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_PAYMENT_FUNCTION_NAME || '').trim()
      : '';
  return envName || 'checkout-payment';
}

function getConfiguredPaymentFunctionUrl(): string {
  const customUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_PAYMENT_FUNCTION_URL || '').trim()
      : '';
  if (customUrl && /^https?:\/\//i.test(customUrl)) {
    return customUrl.replace(/\/+$/, '');
  }
  return '';
}

async function callCheckoutPaymentFunction<T>(
  accessToken: string,
  authProvider: PaymentAuthProvider,
  payload: Record<string, unknown>
): Promise<T> {
  if (!accessToken) {
    throw new Error('Please sign in to continue.');
  }

  await waitForSupabaseSync();
  const creds = getActiveSupabaseCredentials();
  const customFnUrl = getConfiguredPaymentFunctionUrl();
  const fnName = getConfiguredPaymentFunctionName();

  // 1. Try deployed Supabase Edge Function (or custom VITE_PAYMENT_FUNCTION_URL) when configured
  if (customFnUrl || creds.isConfigured) {
    const edgeUrl = customFnUrl || `${creds.url}/functions/v1/${encodeURIComponent(fnName)}`;
    try {
      const edgeHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Auth-Provider': authProvider,
      };
      if (creds.anonKey) {
        edgeHeaders.apikey = creds.anonKey;
      }

      const edgeRes = await fetch(edgeUrl, {
        method: 'POST',
        headers: edgeHeaders,
        body: JSON.stringify(payload),
      });

      // If the remote Edge Function is deployed (not 404/502/503 unavailable), use its response directly
      if (edgeRes.status !== 404 && edgeRes.status !== 502 && edgeRes.status !== 503) {
        const edgeData = await edgeRes.json().catch(() => ({}));
        if (!edgeRes.ok || !edgeData?.success) {
          throw new Error(edgeData?.error || `Server request failed (${edgeRes.status}).`);
        }
        return edgeData as T;
      }
    } catch (err) {
      // Only fall back to same-origin /api/checkout-payment on network errors or undeployed 404
      if (err instanceof Error && !/Failed to fetch|NetworkError|Load failed/i.test(err.message)) {
        throw err;
      }
    }
  }

  // 2. Fallback to same-origin server function (/api/checkout-payment)
  const localRes = await fetch('/api/checkout-payment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      'X-Auth-Provider': authProvider,
    },
    body: JSON.stringify(payload),
  });

  const localData = await localRes.json().catch(() => ({}));
  if (!localRes.ok || !localData?.success) {
    throw new Error(localData?.error || `Server request failed (${localRes.status}).`);
  }
  return localData as T;
}

export async function initiateCheckoutPayment(
  params: InitiateCheckoutPaymentParams
): Promise<InitiateCheckoutPaymentResult> {
  return callCheckoutPaymentFunction<InitiateCheckoutPaymentResult>(
    params.accessToken,
    params.authProvider || 'supabase',
    {
      action: 'initiate',
      provider: params.provider,
      storeId: params.storeId,
      items: params.items,
      delivery: params.delivery,
      returnUrl: params.returnUrl,
    }
  );
}

export async function verifyCheckoutPayment(
  params: VerifyCheckoutPaymentParams
): Promise<VerifyCheckoutPaymentResult> {
  return callCheckoutPaymentFunction<VerifyCheckoutPaymentResult>(
    params.accessToken,
    params.authProvider || 'supabase',
    {
      action: 'verify',
      checkoutToken: params.checkoutToken,
      razorpay_order_id: params.razorpay_order_id,
      razorpay_payment_id: params.razorpay_payment_id,
      razorpay_signature: params.razorpay_signature,
      orderId: params.orderId,
      sessionId: params.sessionId,
      merchantTransactionId: params.merchantTransactionId,
    }
  );
}

export async function fetchCustomerShipments(params: {
  accessToken: string;
  authProvider?: PaymentAuthProvider;
}): Promise<CustomerShipmentSummary[]> {
  const res = await callCheckoutPaymentFunction<{
    success: boolean;
    orders?: CustomerShipmentSummary[];
  }>(params.accessToken, params.authProvider || 'supabase', {
    action: 'list_orders',
  });
  return Array.isArray(res.orders) ? res.orders : [];
}

export async function trackCustomerShipment(params: {
  accessToken: string;
  authProvider?: PaymentAuthProvider;
  orderIdentifier: string;
  phone?: string;
}): Promise<TrackCustomerShipmentResult> {
  return callCheckoutPaymentFunction<TrackCustomerShipmentResult>(
    params.accessToken,
    params.authProvider || 'supabase',
    {
      action: 'track_order',
      orderIdentifier: params.orderIdentifier,
      ...(params.phone ? { phone: params.phone } : {}),
    }
  );
}
