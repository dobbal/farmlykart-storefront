import { getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { formatCurrency } from './format';
import { callEdgeFunction } from './api';
import { getAdminSessionToken } from './adminSession';
import { supabase } from './supabase';
import type { Store, CartItem } from './types';
import type { OrderBookingNotificationsResult } from './checkoutPayment';

async function resolveNotificationAuthHeaders(): Promise<Record<string, string>> {
  const adminToken = getAdminSessionToken();
  if (adminToken) {
    return { Authorization: `Bearer ${adminToken}` };
  }
  try {
    if (getApps().length > 0) {
      const fbUser = getAuth(getApp()).currentUser;
      if (fbUser) {
        const idToken = await fbUser.getIdToken();
        if (idToken) {
          return {
            Authorization: `Bearer ${idToken}`,
            'X-Auth-Provider': 'firebase',
          };
        }
      }
    }
  } catch {
    // Fall through to Supabase session
  }
  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.access_token) {
      return {
        Authorization: `Bearer ${data.session.access_token}`,
        'X-Auth-Provider': 'supabase',
      };
    }
  } catch {
    // ignore
  }
  return {};
}

export type NotificationChannelDeliveryState =
  | 'sent'
  | 'logged'
  | 'disabled'
  | 'skipped_no_contact'
  | 'failed';

export interface ChannelDispatchOutcome {
  status: NotificationChannelDeliveryState;
  recipient: string;
  provider: string | null;
  reason?: string;
}

export interface ManagerOrderNotification {
  id: string;
  orderNumber: string;
  orderId: string;
  storeId: string;
  storeName: string;
  recipientEmail: string;
  recipientWhatsApp: string;
  recipientName: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  fulfillment: 'delivery' | 'pickup';
  grandTotal: number;
  utrNumber: string;
  deliveryOtp?: string;
  sentAt: string;
  status: 'sent' | 'delivered' | 'logged';
  emailStatus: NotificationChannelDeliveryState;
  whatsappStatus: NotificationChannelDeliveryState;
  emailProvider?: string | null;
  whatsappProvider?: string | null;
  subject: string;
  bodyPreview: string;
  whatsappMessage: string;
  whatsappFallbackUrl?: string;
  emailFallbackUrl?: string;
  isTest?: boolean;
}

export interface StoreNotificationPrefs {
  emailEnabled: boolean;
  whatsappEnabled: boolean;
}

export interface NotificationServerStatus {
  emailConfigured: boolean;
  emailProvider: string | null;
  whatsappConfigured: boolean;
  whatsappProvider: string | null;
}

export interface PaymentNotificationDispatchResult {
  success: boolean;
  recipient: string;
  recipientEmail: string;
  recipientWhatsApp: string;
  subject: string;
  message: string;
  email: ChannelDispatchOutcome;
  whatsapp: ChannelDispatchOutcome;
  whatsappFallbackUrl: string;
  emailFallbackUrl: string;
  whatsappMessage: string;
  record: ManagerOrderNotification;
}

export interface SendOrderEmailParams {
  order: {
    id: string;
    order_number: string;
    customer_name: string;
    customer_phone: string;
    customer_address?: string;
    customer_pincode?: string;
    items_total: number;
    delivery_charge: number;
    convenience_fee?: number;
    payment_platform_fee?: number;
    grand_total: number;
    utr_number?: string;
    payment_method?: string;
    delivery_otp?: string;
    notes?: string;
  };
  store: Store;
  items: (CartItem | { product: { name: string; price: number; unit?: string }; quantity: number })[];
  utr?: string;
  isPickup?: boolean;
  isTest?: boolean;
  overrideChannels?: Partial<StoreNotificationPrefs>;
}

const STORAGE_KEY = 'farmlykart_manager_notifications';
const STORE_PREFS_PREFIX = 'farmlykart_store_notify_prefs_';

/**
 * Normalizes a phone/WhatsApp number to digits with country code (defaults 10-digit Indian numbers to 91).
 */
export function normalizeWhatsAppPhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits.slice(0, 15);
}

/**
 * Resolves the best WhatsApp contact number for the store manager.
 */
export function getStoreManagerWhatsApp(store?: Partial<Store> | null): string {
  if (!store) return '';
  const candidate = store.whatsapp_number?.trim() || store.manager_phone?.trim() || store.phone?.trim() || '';
  return normalizeWhatsAppPhone(candidate);
}

/**
 * Reads per-store automatic payment notification preferences (defaults to both Email & WhatsApp enabled).
 */
export function getStoreNotificationPrefs(store?: Partial<Store> | null): StoreNotificationPrefs {
  let saved: Partial<StoreNotificationPrefs> = {};
  if (typeof window !== 'undefined' && store?.id) {
    try {
      const raw = localStorage.getItem(`${STORE_PREFS_PREFIX}${store.id}`);
      if (raw) saved = JSON.parse(raw);
    } catch {
      // ignore
    }
  }

  return {
    emailEnabled:
      saved.emailEnabled !== undefined
        ? Boolean(saved.emailEnabled)
        : store?.notify_email_on_payment !== undefined
          ? Boolean(store.notify_email_on_payment)
          : true,
    whatsappEnabled:
      saved.whatsappEnabled !== undefined
        ? Boolean(saved.whatsappEnabled)
        : store?.notify_whatsapp_on_payment !== undefined
          ? Boolean(store.notify_whatsapp_on_payment)
          : true,
  };
}

/**
 * Persists per-store automatic notification preferences.
 */
export function saveStoreNotificationPrefs(storeId: string, prefs: StoreNotificationPrefs): void {
  if (typeof window === 'undefined' || !storeId) return;
  try {
    localStorage.setItem(`${STORE_PREFS_PREFIX}${storeId}`, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent('farmlykart_notify_prefs_updated', { detail: { storeId, prefs } }));
  } catch {
    // ignore
  }
}

/**
 * Queries server-side provider readiness (booleans + provider name only, never secrets).
 */
export async function fetchNotificationChannelStatus(): Promise<NotificationServerStatus> {
  try {
    const res = await fetch('/api/notification-status', { method: 'GET' });
    if (res.ok) {
      const data = await res.json();
      return {
        emailConfigured: Boolean(data.emailConfigured),
        emailProvider: data.emailProvider || null,
        whatsappConfigured: Boolean(data.whatsappConfigured),
        whatsappProvider: data.whatsappProvider || null,
      };
    }
  } catch {
    // ignore when offline or static host
  }
  return {
    emailConfigured: false,
    emailProvider: null,
    whatsappConfigured: false,
    whatsappProvider: null,
  };
}

export function getManagerNotifications(storeId?: string | null): ManagerOrderNotification[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list: ManagerOrderNotification[] = raw ? JSON.parse(raw) : [];
    if (storeId) {
      return list.filter((n) => n.storeId === storeId);
    }
    return list;
  } catch {
    return [];
  }
}

export function saveManagerNotification(notif: ManagerOrderNotification): void {
  if (typeof window === 'undefined') return;
  try {
    const list = getManagerNotifications();
    list.unshift(notif);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 60)));
    window.dispatchEvent(new CustomEvent('farmlykart_notifications_updated'));
  } catch {
    // ignore
  }
}

export function buildManagerWhatsAppMessage(params: SendOrderEmailParams): string {
  const { order, store, items, utr } = params;
  const utrRef = utr || order.utr_number || 'Pending Entry';
  const itemsLines = items
    .map((item, idx) => {
      const lineTotal = item.product.price * item.quantity;
      return `${idx + 1}. ${item.product.name} (${item.quantity} ${item.product.unit || 'unit'}) - ${formatCurrency(lineTotal)}`;
    })
    .join('\n');

  const adminOrderUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/admin/orders?search=${encodeURIComponent(order.order_number)}`
      : `/admin/orders?search=${encodeURIComponent(order.order_number)}`;

  const paymentMethodMap: Record<string, string> = {
    razorpay: 'Razorpay (Verified)',
    cashfree: 'Cashfree (Verified)',
    stripe: 'Stripe (Verified)',
    phonepe: 'PhonePe (Verified)',
    payu: 'PayU (Verified)',
  };
  const paymentMethodLabel = order.payment_method
    ? paymentMethodMap[order.payment_method.toLowerCase()] || order.payment_method
    : 'UPI Direct';

  return [
    `🔔 *NEW PAID ORDER — ${store.name}*`,
    `Order: *#${order.order_number}*`,
    `Amount Paid: *${formatCurrency(order.grand_total)}* (${paymentMethodLabel})`,
    `Payment Ref: *${utrRef}*`,
    '',
    `👤 *Customer:* ${order.customer_name}`,
    `📞 *Phone:* ${order.customer_phone}`,
    `📍 *Address:* ${order.customer_address || 'N/A'}${order.customer_pincode ? ` - ${order.customer_pincode}` : ''}`,
    order.notes ? `📝 *Notes:* ${order.notes}` : '',
    '',
    `🛒 *Items (${items.length}):*`,
    itemsLines,
    '',
    `Items: ${formatCurrency(order.items_total)} | Delivery: ${order.delivery_charge === 0 ? 'FREE' : formatCurrency(order.delivery_charge)}`,
    order.delivery_otp ? `🔐 Delivery OTP: *${order.delivery_otp}*` : '',
    '',
    `✅ Verify & manage order: ${adminOrderUrl}`,
  ]
    .filter((line) => line !== undefined && line !== null)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildManagerWhatsAppAlertUrl(phone: string, message: string): string {
  const digits = normalizeWhatsAppPhone(phone);
  if (!digits) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function buildManagerMailtoUrl(email: string, subject: string, body: string): string {
  const cleanEmail = (email || '').trim();
  if (!cleanEmail || cleanEmail.endsWith('.internal')) return '';
  return `mailto:${encodeURIComponent(cleanEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Triggers automatic WhatsApp and Email notifications to the store manager upon customer payment.
 * Dispatches via server-side `/api/notify-store-manager` (or Supabase Edge Function fallback),
 * records per-channel status in the Admin Notification Center, and builds safe fallback links.
 */
export async function notifyStoreManagerOnPayment(
  params: SendOrderEmailParams
): Promise<PaymentNotificationDispatchResult> {
  const { order, store, items, utr, isPickup, isTest, overrideChannels } = params;

  const storePrefs = getStoreNotificationPrefs(store);
  const sendEmail = overrideChannels?.emailEnabled ?? storePrefs.emailEnabled;
  const sendWhatsApp = overrideChannels?.whatsappEnabled ?? storePrefs.whatsappEnabled;

  const rawEmail = store.store_email?.trim() || '';
  const recipientEmail = rawEmail;
  const recipientWhatsApp = getStoreManagerWhatsApp(store);
  const recipientName = store.manager_name?.trim() || `${store.name} Manager`;
  const utrRef = utr || order.utr_number || 'Pending Entry';
  const fulfillmentLabel = isPickup ? 'Store Self-Pickup' : 'Home Delivery';

  const subject = `${isTest ? '[TEST] ' : ''}🔔 [New Paid Order #${order.order_number}] ${formatCurrency(order.grand_total)} received for ${store.name}`;

  const itemsListFormatted = items
    .map((item, index) => {
      const lineTotal = item.product.price * item.quantity;
      return `${index + 1}. ${item.product.name} — ${item.quantity} ${item.product.unit || 'unit'} @ ${formatCurrency(item.product.price)} = ${formatCurrency(lineTotal)}`;
    })
    .join('\n');

  const adminOrderUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/admin/orders?search=${encodeURIComponent(order.order_number)}`
      : `/admin/orders?search=${encodeURIComponent(order.order_number)}`;

  const paymentMethodMap: Record<string, string> = {
    razorpay: 'Razorpay (Verified)',
    cashfree: 'Cashfree (Verified)',
    stripe: 'Stripe (Verified)',
    phonepe: 'PhonePe (Verified)',
    payu: 'PayU (Verified)',
  };
  const paymentModeText = order.payment_method
    ? paymentMethodMap[order.payment_method.toLowerCase()] || order.payment_method
    : `UPI Direct to Store (${store.upi_id})`;

  const textBody = `
Attention: ${recipientName} (${store.name})

A new paid customer order #${order.order_number} has been submitted on FarmlyKart and requires your packing & dispatch.

=======================================================
ORDER DETAILS:
=======================================================
• Order Number: #${order.order_number}
• Order Time: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
• Store: ${store.name} (${store.city || 'Hub'})
• Fulfillment: ${fulfillmentLabel}

CUSTOMER INFORMATION:
• Customer Name: ${order.customer_name}
• Phone: ${order.customer_phone}
• Delivery Address: ${isPickup ? `Pickup at ${store.address}` : `${order.customer_address || ''} - PIN: ${order.customer_pincode || 'N/A'}`}
${order.notes ? `• Customer Notes: ${order.notes}` : ''}

PAYMENT & VERIFICATION:
• Payment Mode: ${paymentModeText}
• Payment Reference: ${utrRef}
• Amount Paid: ${formatCurrency(order.grand_total)}
• Delivery Security OTP: ${order.delivery_otp || 'N/A'}

ITEMS ORDERED (${items.length} items):
-------------------------------------------------------
${itemsListFormatted}
-------------------------------------------------------
• Items Subtotal: ${formatCurrency(order.items_total)}
• Delivery Fee: ${isPickup || order.delivery_charge === 0 ? 'FREE' : formatCurrency(order.delivery_charge)}
• GRAND TOTAL: ${formatCurrency(order.grand_total)}

=======================================================
ACTION REQUIRED:
1. Open Admin Orders to confirm & pack the order:
   ${adminOrderUrl}
=======================================================

FarmlyKart Automated Order Notification Dispatcher
`.trim();

  const whatsappMessage = buildManagerWhatsAppMessage(params);
  const whatsappFallbackUrl = buildManagerWhatsAppAlertUrl(recipientWhatsApp, whatsappMessage);
  const emailFallbackUrl = buildManagerMailtoUrl(recipientEmail, subject, textBody);

  const payload = {
    orderNumber: order.order_number,
    orderId: order.id,
    storeId: store.id,
    storeName: store.name,
    recipientEmail,
    recipientWhatsApp,
    recipientName,
    customerName: order.customer_name,
    customerPhone: order.customer_phone,
    grandTotal: order.grand_total,
    utrNumber: utrRef,
    subject,
    textBody,
    whatsappMessage,
    sendEmail,
    sendWhatsApp,
    isTest: Boolean(isTest),
  };

  type ServerNotificationPayload = {
    email?: { attempted?: boolean; sent?: boolean; provider?: string | null; reason?: string };
    whatsapp?: { attempted?: boolean; sent?: boolean; provider?: string | null; reason?: string };
  };

  let serverResponse: ServerNotificationPayload | null = null;

  const authHeaders = await resolveNotificationAuthHeaders();

  // 1. Primary: Dispatch via server-side API route (/api/notify-store-manager)
  try {
    const res = await fetch('/api/notify-store-manager', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      serverResponse = (await res.json()) as ServerNotificationPayload;
    }
  } catch (err) {
    console.warn('[FarmlyKart] Local server notification endpoint unreachable, trying Edge Function:', err);
  }

  // 2. Fallback: Dispatch via Supabase Edge Function (`notify-store-manager`) if local API did not respond
  if (!serverResponse) {
    try {
      const edgeRes = await callEdgeFunction(
        'notify-store-manager',
        {
          action: 'notify_store_manager',
          ...payload,
        },
        { extraHeaders: authHeaders }
      );
      if (edgeRes.ok && edgeRes.data && typeof edgeRes.data === 'object') {
        serverResponse = edgeRes.data as ServerNotificationPayload;
      }
    } catch (err) {
      console.warn('[FarmlyKart] Supabase Edge notification fallback notice:', err);
    }
  }

  const resolveChannelOutcome = (
    enabled: boolean,
    recipient: string,
    raw?: { attempted?: boolean; sent?: boolean; provider?: string | null; reason?: string }
  ): ChannelDispatchOutcome => {
    if (!enabled) {
      return { status: 'disabled', recipient, provider: null, reason: 'disabled_in_store_settings' };
    }
    if (!recipient) {
      return { status: 'skipped_no_contact', recipient: '', provider: null, reason: 'missing_contact' };
    }
    if (raw?.sent) {
      return { status: 'sent', recipient, provider: raw.provider || 'api', reason: 'sent' };
    }
    if (raw?.attempted && !raw.sent) {
      return { status: 'failed', recipient, provider: raw.provider || null, reason: raw.reason || 'delivery_failed' };
    }
    return {
      status: 'logged',
      recipient,
      provider: raw?.provider || null,
      reason: raw?.reason || 'provider_not_configured',
    };
  };

  const emailOutcome = resolveChannelOutcome(sendEmail, recipientEmail, serverResponse?.email);
  const whatsappOutcome = resolveChannelOutcome(sendWhatsApp, recipientWhatsApp, serverResponse?.whatsapp);

  const anyAutoSent = emailOutcome.status === 'sent' || whatsappOutcome.status === 'sent';

  const record: ManagerOrderNotification = {
    id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    orderNumber: order.order_number,
    orderId: order.id,
    storeId: store.id,
    storeName: store.name,
    recipientEmail: recipientEmail || 'Not configured',
    recipientWhatsApp: recipientWhatsApp || 'Not configured',
    recipientName,
    customerName: order.customer_name,
    customerPhone: order.customer_phone,
    customerAddress: isPickup ? 'Store Self-Pickup' : order.customer_address || '',
    fulfillment: isPickup ? 'pickup' : 'delivery',
    grandTotal: order.grand_total,
    utrNumber: utrRef,
    deliveryOtp: order.delivery_otp,
    sentAt: new Date().toISOString(),
    status: anyAutoSent ? 'delivered' : 'logged',
    emailStatus: emailOutcome.status,
    whatsappStatus: whatsappOutcome.status,
    emailProvider: emailOutcome.provider,
    whatsappProvider: whatsappOutcome.provider,
    subject,
    bodyPreview: textBody.substring(0, 180) + '...',
    whatsappMessage,
    whatsappFallbackUrl,
    emailFallbackUrl,
    isTest: Boolean(isTest),
  };

  saveManagerNotification(record);

  const summaryParts: string[] = [];
  if (whatsappOutcome.status === 'sent') summaryParts.push(`WhatsApp sent to +${recipientWhatsApp}`);
  if (emailOutcome.status === 'sent') summaryParts.push(`Email sent to ${recipientEmail}`);
  const summaryMessage =
    summaryParts.length > 0
      ? `Automatic notification sent: ${summaryParts.join(' & ')}`
      : 'Payment alert logged for store manager (configure WhatsApp/Email API keys in server Secrets for automated delivery)';

  return {
    success: true,
    recipient: recipientEmail || (recipientWhatsApp ? `+${recipientWhatsApp}` : recipientName),
    recipientEmail,
    recipientWhatsApp,
    subject,
    message: summaryMessage,
    email: emailOutcome,
    whatsapp: whatsappOutcome,
    whatsappFallbackUrl,
    emailFallbackUrl,
    whatsappMessage,
    record,
  };
}

/**
 * Records automatic Email & WhatsApp notification outcomes that were already dispatched
 * on the server during payment verification, avoiding duplicate requests while keeping
 * the Admin Notification Center and fallback links in sync.
 */
export function recordServerOrderNotifications(
  params: SendOrderEmailParams,
  serverNotifications: OrderBookingNotificationsResult
): {
  storeManager: PaymentNotificationDispatchResult;
  customer: {
    email: ChannelDispatchOutcome;
    whatsapp: ChannelDispatchOutcome;
  };
} {
  const { order, store, utr, isPickup } = params;

  const mapServerOutcome = (
    raw?: { attempted?: boolean; sent?: boolean; provider?: string | null; recipient?: string; reason?: string },
    fallbackRecipient = ''
  ): ChannelDispatchOutcome => {
    const recipient = raw?.recipient || fallbackRecipient;
    if (raw?.reason === 'disabled') {
      return { status: 'disabled', recipient, provider: null, reason: 'disabled_in_store_settings' };
    }
    if (raw?.reason === 'invalid_or_missing_email' || raw?.reason === 'missing_whatsapp_number' || !recipient) {
      return { status: 'skipped_no_contact', recipient: '', provider: null, reason: raw?.reason || 'missing_contact' };
    }
    if (raw?.sent) {
      return { status: 'sent', recipient, provider: raw.provider || 'api', reason: 'sent' };
    }
    if (raw?.attempted && !raw.sent) {
      return { status: 'failed', recipient, provider: raw.provider || null, reason: raw.reason || 'delivery_failed' };
    }
    return {
      status: 'logged',
      recipient,
      provider: raw?.provider || null,
      reason: raw?.reason || 'provider_not_configured',
    };
  };

  const recipientEmail = serverNotifications.storeManager?.email?.recipient || store.store_email?.trim() || '';
  const recipientWhatsApp =
    serverNotifications.storeManager?.whatsapp?.recipient || getStoreManagerWhatsApp(store);
  const recipientName = store.manager_name?.trim() || `${store.name} Manager`;
  const utrRef = utr || order.utr_number || 'Verified';

  const subject = `🔔 [New Paid Order #${order.order_number}] ${formatCurrency(order.grand_total)} received for ${store.name}`;
  const whatsappMessage = buildManagerWhatsAppMessage(params);
  const whatsappFallbackUrl = buildManagerWhatsAppAlertUrl(recipientWhatsApp, whatsappMessage);
  const emailFallbackUrl = buildManagerMailtoUrl(recipientEmail, subject, whatsappMessage);

  const mgrEmailOutcome = mapServerOutcome(serverNotifications.storeManager?.email, recipientEmail);
  const mgrWaOutcome = mapServerOutcome(serverNotifications.storeManager?.whatsapp, recipientWhatsApp);
  const custEmailOutcome = mapServerOutcome(serverNotifications.customer?.email);
  const custWaOutcome = mapServerOutcome(serverNotifications.customer?.whatsapp, normalizeWhatsAppPhone(order.customer_phone));

  const anyAutoSent = mgrEmailOutcome.status === 'sent' || mgrWaOutcome.status === 'sent';

  const record: ManagerOrderNotification = {
    id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    orderNumber: order.order_number,
    orderId: order.id,
    storeId: store.id,
    storeName: store.name,
    recipientEmail: recipientEmail || 'Not configured',
    recipientWhatsApp: recipientWhatsApp || 'Not configured',
    recipientName,
    customerName: order.customer_name,
    customerPhone: order.customer_phone,
    customerAddress: isPickup ? 'Store Self-Pickup' : order.customer_address || '',
    fulfillment: isPickup ? 'pickup' : 'delivery',
    grandTotal: order.grand_total,
    utrNumber: utrRef,
    deliveryOtp: order.delivery_otp,
    sentAt: new Date().toISOString(),
    status: anyAutoSent ? 'delivered' : 'logged',
    emailStatus: mgrEmailOutcome.status,
    whatsappStatus: mgrWaOutcome.status,
    emailProvider: mgrEmailOutcome.provider,
    whatsappProvider: mgrWaOutcome.provider,
    subject,
    bodyPreview: whatsappMessage.substring(0, 180) + '...',
    whatsappMessage,
    whatsappFallbackUrl,
    emailFallbackUrl,
    isTest: false,
  };

  saveManagerNotification(record);

  const summaryParts: string[] = [];
  if (mgrWaOutcome.status === 'sent') summaryParts.push(`WhatsApp sent to +${recipientWhatsApp}`);
  if (mgrEmailOutcome.status === 'sent') summaryParts.push(`Email sent to ${recipientEmail}`);
  const summaryMessage =
    summaryParts.length > 0
      ? `Automatic notification sent: ${summaryParts.join(' & ')}`
      : 'Payment alert logged for store manager (configure WhatsApp/Email API keys in server Secrets for automated delivery)';

  return {
    storeManager: {
      success: true,
      recipient: recipientEmail || (recipientWhatsApp ? `+${recipientWhatsApp}` : recipientName),
      recipientEmail,
      recipientWhatsApp,
      subject,
      message: summaryMessage,
      email: mgrEmailOutcome,
      whatsapp: mgrWaOutcome,
      whatsappFallbackUrl,
      emailFallbackUrl,
      whatsappMessage,
      record,
    },
    customer: {
      email: custEmailOutcome,
      whatsapp: custWaOutcome,
    },
  };
}

/**
 * Backwards-compatible wrapper that triggers automatic WhatsApp & Email notifications to the store manager.
 */
export async function sendStoreManagerOrderEmail(
  params: SendOrderEmailParams
): Promise<PaymentNotificationDispatchResult> {
  return notifyStoreManagerOnPayment(params);
}
