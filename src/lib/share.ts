import QRCode from 'qrcode';

export function getStoreUrl(storeName: string): string {
  const slug = storeName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = typeof window !== 'undefined' ? window.location.origin : 'https://farmlykart.in';
  return `${base}/store/${slug}`;
}

export function getProductUrl(productId: string): string {
  const base = typeof window !== 'undefined' ? window.location.origin : 'https://farmlykart.in';
  return `${base}/product/${productId}`;
}

export function shareOnWhatsApp(message: string, url: string): void {
  const text = encodeURIComponent(`${message}\n${url}`);
  window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
}

export function shareOnFacebook(url: string): void {
  window.open(
    `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    '_blank',
    'noopener,noreferrer'
  );
}

export function shareOnTelegram(message: string, url: string): void {
  const text = encodeURIComponent(message);
  window.open(
    `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${text}`,
    '_blank',
    'noopener,noreferrer'
  );
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function webShare(title: string, text: string, url: string): Promise<boolean> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function generateQRCodeDataURL(text: string, size = 256): Promise<string> {
  return QRCode.toDataURL(text, {
    width: size,
    margin: 2,
    color: { dark: '#0f8a3e', light: '#ffffff' },
    errorCorrectionLevel: 'M',
  });
}

export function buildStoreShareMessage(storeName: string, description: string): string {
  return `\u{1F33F} Visit our FarmlyKart store!\n${storeName}\n${description}\nFresh products directly from our farming society.`;
}

export function buildProductShareMessage(
  productName: string,
  price: number,
  unit: string,
  storeName: string
): string {
  return `${productName} (${unit}) - \u20B9${price}\nBuy from ${storeName}`;
}

export function getGoogleMapsUrl(address: string, city: string, state: string, pincode: string): string {
  const fullAddress = [address, city, state, pincode].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`;
}

export function buildCatalogShareMessage(
  storeName: string,
  productNames: string[]
): string {
  const list = productNames.slice(0, 5).join(', ');
  return `${list} now available.\nView our catalogue from ${storeName}`;
}
