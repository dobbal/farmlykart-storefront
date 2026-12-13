import type { Order } from '@/lib/types';
import { getAdminAuthHeaders } from '@/lib/adminSession';

export interface RazorpayGatewayConfig {
  configured: boolean;
  keyId: string | null;
  mode: 'test' | 'live' | 'custom' | null;
  webhookConfigured: boolean;
}

export interface CreateRazorpayOrderParams {
  amountPaise: number;
  receipt: string;
  notes?: Record<string, string>;
}

export interface CreateRazorpayOrderResponse {
  success: boolean;
  orderId: string;
  amountPaise: number;
  currency: string;
  receipt: string;
  keyId: string;
  mode: 'test' | 'live' | 'custom' | null;
  error?: string;
}

export interface RazorpayCheckoutSuccessPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface VerifyRazorpayPaymentResponse {
  success: boolean;
  verified: boolean;
  signatureVerified?: boolean;
  status?: string;
  orderId: string;
  paymentId: string;
  paymentMethod: string;
  amountPaise: number;
  error?: string;
}

export interface RazorpayOrderStatusResponse {
  success: boolean;
  paid: boolean;
  orderId: string;
  orderStatus: string;
  paymentId: string | null;
  paymentStatus: string | null;
  paymentMethod: string | null;
  amountPaise: number;
  error?: string;
}

export interface RazorpayPaymentFailure {
  code?: string;
  description?: string;
  source?: string;
  step?: string;
  reason?: string;
  metadata?: {
    order_id?: string;
    payment_id?: string;
  };
}

export class RazorpayCheckoutError extends Error {
  public readonly failure?: RazorpayPaymentFailure;

  constructor(message: string, failure?: RazorpayPaymentFailure) {
    super(message);
    this.name = 'RazorpayCheckoutError';
    this.failure = failure;
  }
}

interface RazorpayCheckoutInstance {
  open: () => void;
  on: (event: string, handler: (response: { error?: RazorpayPaymentFailure }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckoutInstance;
  }
}

const RAZORPAY_SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptLoadPromise: Promise<void> | null = null;

export interface RazorpayConnectionTestResult {
  success: boolean;
  configured: boolean;
  mode: 'test' | 'live' | 'custom' | null;
  keyIdPreview: string | null;
  webhookConfigured: boolean;
  latencyMs: number;
  message: string;
}

export async function fetchRazorpayConfig(): Promise<RazorpayGatewayConfig> {
  try {
    const res = await fetch('/api/razorpay/config', { cache: 'no-store' });
    if (!res.ok) {
      return { configured: false, keyId: null, mode: null, webhookConfigured: false };
    }
    const data = await res.json();
    return {
      configured: Boolean(data?.configured),
      keyId: typeof data?.keyId === 'string' ? data.keyId : null,
      mode: data?.mode || null,
      webhookConfigured: Boolean(data?.webhookConfigured),
    };
  } catch {
    return { configured: false, keyId: null, mode: null, webhookConfigured: false };
  }
}

export async function testRazorpayConnection(): Promise<RazorpayConnectionTestResult> {
  try {
    const res = await fetch('/api/razorpay/test-connection', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAdminAuthHeaders(),
      },
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(data?.success),
      configured: Boolean(data?.configured),
      mode: data?.mode || null,
      keyIdPreview: typeof data?.keyIdPreview === 'string' ? data.keyIdPreview : null,
      webhookConfigured: Boolean(data?.webhookConfigured),
      latencyMs: Number(data?.latencyMs) || 0,
      message:
        typeof data?.message === 'string'
          ? data.message
          : res.ok
            ? 'Connected to Razorpay API.'
            : 'Could not verify Razorpay connection.',
    };
  } catch {
    return {
      success: false,
      configured: false,
      mode: null,
      keyIdPreview: null,
      webhookConfigured: false,
      latencyMs: 0,
      message: 'Network error while reaching the Razorpay server route.',
    };
  }
}

export function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout requires a browser environment.'));
  }
  if (window.Razorpay) {
    return Promise.resolve();
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const injectFreshScript = () => {
      const existing = document.querySelector<HTMLScriptElement>(`script[src="${RAZORPAY_SCRIPT_SRC}"]`);
      if (existing) existing.remove();

      const script = document.createElement('script');
      script.src = RAZORPAY_SCRIPT_SRC;
      script.async = true;

      const timer = window.setTimeout(() => {
        scriptLoadPromise = null;
        reject(new Error('Razorpay Checkout script timed out while loading. Please try again.'));
      }, 15_000);

      script.onload = () => {
        window.clearTimeout(timer);
        if (window.Razorpay) {
          resolve();
        } else {
          scriptLoadPromise = null;
          reject(new Error('Razorpay Checkout SDK did not initialize.'));
        }
      };
      script.onerror = () => {
        window.clearTimeout(timer);
        scriptLoadPromise = null;
        reject(new Error('Could not load Razorpay Checkout. Check your internet connection.'));
      };
      document.head.appendChild(script);
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${RAZORPAY_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.Razorpay) {
        resolve();
        return;
      }
      // If an async script from index.html is still loading, wait briefly then re-inject if needed
      let finished = false;
      const fallbackTimer = window.setTimeout(() => {
        if (finished) return;
        finished = true;
        if (window.Razorpay) {
          resolve();
        } else {
          injectFreshScript();
        }
      }, 3_000);

      existing.addEventListener(
        'load',
        () => {
          if (finished) return;
          finished = true;
          window.clearTimeout(fallbackTimer);
          if (window.Razorpay) {
            resolve();
          } else {
            injectFreshScript();
          }
        },
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          if (finished) return;
          finished = true;
          window.clearTimeout(fallbackTimer);
          injectFreshScript();
        },
        { once: true }
      );
      return;
    }

    injectFreshScript();
  });

  return scriptLoadPromise;
}

export async function createRazorpayOrder(
  params: CreateRazorpayOrderParams
): Promise<CreateRazorpayOrderResponse> {
  const res = await fetch('/api/create-order', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAdminAuthHeaders(),
    },
    body: JSON.stringify({
      amount: params.amountPaise,
      amountPaise: params.amountPaise,
      currency: 'INR',
      receipt: params.receipt,
      notes: params.notes,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Could not create Razorpay order.');
  }
  const publicEnvKeyId =
    typeof import.meta.env?.VITE_RAZORPAY_KEY_ID === 'string'
      ? import.meta.env.VITE_RAZORPAY_KEY_ID.trim()
      : '';
  return {
    ...(data as CreateRazorpayOrderResponse),
    orderId: data.orderId || data.order_id || data.id,
    amountPaise: Number(data.amountPaise ?? data.amount),
    keyId: data.keyId || publicEnvKeyId,
  };
}

export async function verifyRazorpayPayment(params: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
  server_order_id?: string;
  expectedAmountPaise: number;
}): Promise<VerifyRazorpayPaymentResponse> {
  const res = await fetch('/api/verify-payment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAdminAuthHeaders(),
    },
    body: JSON.stringify(params),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.verified) {
    throw new Error(data?.error || 'Razorpay payment verification failed.');
  }
  return {
    ...(data as VerifyRazorpayPaymentResponse),
    orderId: data.orderId || data.order_id,
    paymentId: data.paymentId || data.payment_id,
  };
}

export async function fetchRazorpayOrderStatus(orderId: string): Promise<RazorpayOrderStatusResponse> {
  const res = await fetch(`/api/razorpay/order-status?order_id=${encodeURIComponent(orderId)}`, {
    cache: 'no-store',
    headers: {
      ...getAdminAuthHeaders(),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Could not check Razorpay order status.');
  }
  return data as RazorpayOrderStatusResponse;
}

function normalizePhoneForRazorpay(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return digits || rawPhone.trim();
}

export async function openRazorpayCheckout(options: {
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency?: string;
  businessName: string;
  description: string;
  image?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  notes?: Record<string, string>;
  onPaymentFailed?: (failure: RazorpayPaymentFailure) => void;
}): Promise<RazorpayCheckoutSuccessPayload> {
  await loadRazorpayCheckoutScript();
  if (!window.Razorpay) {
    throw new Error('Razorpay Checkout is unavailable in this browser.');
  }

  const safeImage =
    options.image && /^https?:\/\//i.test(options.image)
      ? options.image
      : `${window.location.origin}/favicon.png`;

  return new Promise<RazorpayCheckoutSuccessPayload>((resolve, reject) => {
    let settled = false;
    let lastFailure: RazorpayPaymentFailure | null = null;
    const RazorpayCtor = window.Razorpay!;

    const prefill: Record<string, string> = {
      name: options.customerName.trim(),
      contact: normalizePhoneForRazorpay(options.customerPhone),
    };
    if (options.customerEmail && options.customerEmail.trim()) {
      prefill.email = options.customerEmail.trim();
    }

    const rzp = new RazorpayCtor({
      key: options.keyId,
      amount: String(options.amountPaise),
      currency: options.currency || 'INR',
      name: options.businessName,
      description: options.description,
      image: safeImage,
      order_id: options.orderId,
      handler: (response: RazorpayCheckoutSuccessPayload) => {
        if (settled) return;
        settled = true;
        resolve(response);
      },
      prefill,
      notes: options.notes || {},
      theme: {
        color: '#059669',
      },
      retry: {
        enabled: true,
        max_count: 3,
      },
      modal: {
        ondismiss: () => {
          if (settled) return;
          settled = true;
          if (lastFailure) {
            const msg =
              lastFailure.description ||
              lastFailure.reason ||
              'Payment failed in Razorpay. Please try again.';
            reject(new RazorpayCheckoutError(msg, lastFailure));
          } else {
            reject(new Error('PAYMENT_CANCELLED'));
          }
        },
        escape: true,
        confirm_close: true,
      },
    });

    // Official Razorpay Step 1.3: capture full error payload on payment.failed without blocking in-modal retry
    rzp.on('payment.failed', (resp) => {
      const failure: RazorpayPaymentFailure = {
        code: resp?.error?.code,
        description: resp?.error?.description,
        source: resp?.error?.source,
        step: resp?.error?.step,
        reason: resp?.error?.reason,
        metadata: {
          order_id: resp?.error?.metadata?.order_id,
          payment_id: resp?.error?.metadata?.payment_id,
        },
      };
      lastFailure = failure;
      options.onPaymentFailed?.(failure);
    });

    rzp.open();
  });
}

export function isRazorpayOrder(order: Partial<Order> | null | undefined): boolean {
  if (!order) return false;
  return (
    order.payment_method === 'razorpay' ||
    Boolean(order.razorpay_payment_id) ||
    /^pay_[A-Za-z0-9]+$/.test(order.utr_number || '')
  );
}
