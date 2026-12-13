/**
 * Order verification helpers
 * Matches mobile phone numbers with order identifiers for privacy and secure tracking.
 */

/**
 * Normalizes an Indian or international phone number to standard 10 digits
 */
export function normalizePhone(phone: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  // If 12 digits starting with 91 (e.g. 919876543210)
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  // If 11 digits starting with 0 (e.g. 09876543210)
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  // If more than 10 digits, take the trailing 10 digits
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

/**
 * Checks whether an input phone matches an order's customer phone
 */
export function matchesPhone(inputPhone: string, orderPhone: string): boolean {
  const cleanInput = normalizePhone(inputPhone);
  const cleanOrder = normalizePhone(orderPhone);
  return cleanInput.length === 10 && cleanInput === cleanOrder;
}

/**
 * Formats 10-digit mobile number for display: "+91 98765 43210"
 */
export function formatDisplayPhone(phone: string): string {
  const clean = normalizePhone(phone);
  if (clean.length !== 10) return phone;
  return `+91 ${clean.slice(0, 5)} ${clean.slice(5)}`;
}

/**
 * Masks phone for privacy while allowing legitimate owner to recognize it
 * e.g. "+91 ••••• ••210"
 */
export function maskPhone(phone: string): string {
  const clean = normalizePhone(phone);
  if (clean.length < 4) return '••••';
  const last3 = clean.slice(-3);
  return `+91 ••••• ••${last3}`;
}

/**
 * Cleans order ID / order number input
 * Removes hash (#), extra whitespace, and standardizes casing
 */
export function cleanOrderIdentifier(input: string): string {
  return input.trim().replace(/^#+/, '').trim();
}

const VERIFIED_STORAGE_KEY = 'farmlykart_verified_orders';

export function getVerifiedOrderPhones(): Record<string, string> {
  try {
    const raw = sessionStorage.getItem(VERIFIED_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function isOrderVerified(orderId: string, orderPhone: string): boolean {
  if (!orderId || !orderPhone) return false;
  const verifiedMap = getVerifiedOrderPhones();
  const cleanOrderPhone = normalizePhone(orderPhone);

  // 1. Session verification check
  if (verifiedMap[orderId] && verifiedMap[orderId] === cleanOrderPhone) {
    return true;
  }

  // 2. User recent orders placed on this device
  try {
    const myOrdersRaw = localStorage.getItem('farmlykart_my_order_ids');
    if (myOrdersRaw) {
      const myOrders: string[] = JSON.parse(myOrdersRaw);
      if (myOrders.includes(orderId)) {
        markOrderVerified(orderId, cleanOrderPhone);
        return true;
      }
    }
  } catch {
    // ignore
  }

  return false;
}

export function markOrderVerified(orderId: string, phone: string): void {
  try {
    const verifiedMap = getVerifiedOrderPhones();
    verifiedMap[orderId] = normalizePhone(phone);
    sessionStorage.setItem(VERIFIED_STORAGE_KEY, JSON.stringify(verifiedMap));
  } catch {
    // ignore
  }
}

export function clearOrderVerification(orderId: string): void {
  try {
    const verifiedMap = getVerifiedOrderPhones();
    delete verifiedMap[orderId];
    sessionStorage.setItem(VERIFIED_STORAGE_KEY, JSON.stringify(verifiedMap));
  } catch {
    // ignore
  }
}
