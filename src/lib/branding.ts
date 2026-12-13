/**
 * Website Branding & Dynamic Browser Tab Logo Manager
 * Controls website logo, browser tab favicon, and search engine preview assets.
 */

export const CUSTOM_WEBSITE_LOGO_KEY = 'farmlykart_custom_website_logo';
export const CUSTOM_WEBSITE_NAME_KEY = 'farmlykart_custom_website_name';
export const DEFAULT_WEBSITE_LOGO = '/favicon.svg';
export const DEFAULT_WEBSITE_NAME = 'FarmlyKart';

export interface BrandPreset {
  id: string;
  name: string;
  description: string;
  url: string;
}

export const PRESET_BRAND_LOGOS: BrandPreset[] = [
  {
    id: 'emerald_sprout',
    name: 'Kisan Emerald Sprout',
    description: 'Vibrant organic harvest sprout in cooperative emerald green',
    url: '/favicon.svg',
  },
  {
    id: 'golden_wheat',
    name: 'Golden Harvest Cooperative',
    description: 'Golden grain and sunburst motif for agricultural producer societies',
    url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="94" height="94" x="3" y="3" rx="24" fill="%23d97706"/><circle cx="50" cy="50" r="32" fill="%23fef3c7"/><path d="M50 24 C50 24 64 36 64 50 C64 64 50 76 50 76 C50 76 36 64 36 50 C36 36 50 24 50 24 Z" fill="%23f59e0b"/><line x1="50" y1="24" x2="50" y2="76" stroke="%23ffffff" stroke-width="3"/><circle cx="50" cy="36" r="4" fill="%23ffffff"/><circle cx="50" cy="48" r="4" fill="%23ffffff"/><circle cx="50" cy="60" r="4" fill="%23ffffff"/></svg>',
  },
  {
    id: 'eco_leaf',
    name: 'Pure Earth Agro',
    description: 'Fresh mint botanical leaf symbolizing pure pesticide-free produce',
    url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="94" height="94" x="3" y="3" rx="24" fill="%23059669"/><path d="M28 68 C28 40 46 26 72 24 C74 48 60 74 34 76 Z" fill="%23a7f3d0"/><path d="M30 68 Q52 48 72 24" stroke="%23047857" stroke-width="4" fill="none" stroke-linecap="round"/></svg>',
  },
  {
    id: 'village_market',
    name: 'Kisan Society Mandi',
    description: 'Traditional farmer market basket woven for local community distribution',
    url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="94" height="94" x="3" y="3" rx="24" fill="%230f766e"/><path d="M22 45 L78 45 L70 78 L30 78 Z" fill="%23ffffff"/><path d="M36 45 C36 30 64 30 64 45" stroke="%23ffffff" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="50" cy="62" r="8" fill="%2314b8a6"/></svg>',
  },
];

/**
 * Retrieves the currently active website logo URL
 */
export function getWebsiteLogo(): string {
  if (typeof window === 'undefined') return DEFAULT_WEBSITE_LOGO;
  try {
    const saved = localStorage.getItem(CUSTOM_WEBSITE_LOGO_KEY);
    return saved && saved.trim() ? saved.trim() : DEFAULT_WEBSITE_LOGO;
  } catch {
    return DEFAULT_WEBSITE_LOGO;
  }
}

/**
 * Retrieves the custom website brand title (or fallback)
 */
export function getWebsiteName(): string {
  if (typeof window === 'undefined') return DEFAULT_WEBSITE_NAME;
  try {
    const saved = localStorage.getItem(CUSTOM_WEBSITE_NAME_KEY);
    return saved && saved.trim() ? saved.trim() : DEFAULT_WEBSITE_NAME;
  } catch {
    return DEFAULT_WEBSITE_NAME;
  }
}

/**
 * Sets the website logo, applies it dynamically to the browser's search tab (favicon),
 * updates OpenGraph/social tags, and notifies all listening components.
 */
export function setWebsiteLogo(url: string): void {
  const trimmedUrl = url.trim() || DEFAULT_WEBSITE_LOGO;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CUSTOM_WEBSITE_LOGO_KEY, trimmedUrl);
    } catch {
      // ignore
    }
    applyFaviconToBrowserTab(trimmedUrl);
    window.dispatchEvent(
      new CustomEvent('farmlykart_website_logo_updated', {
        detail: { logoUrl: trimmedUrl },
      })
    );
  }
}

/**
 * Resets the website logo back to the original default brand logo
 */
export function resetWebsiteLogo(): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(CUSTOM_WEBSITE_LOGO_KEY);
    } catch {
      // ignore
    }
    applyFaviconToBrowserTab(DEFAULT_WEBSITE_LOGO);
    window.dispatchEvent(
      new CustomEvent('farmlykart_website_logo_updated', {
        detail: { logoUrl: DEFAULT_WEBSITE_LOGO },
      })
    );
  }
}

/**
 * Dynamically updates the browser tab's favicon link and touch icons
 */
export function applyFaviconToBrowserTab(logoUrl: string): void {
  if (typeof document === 'undefined') return;

  const resolvedUrl = logoUrl || DEFAULT_WEBSITE_LOGO;

  // 1. Update or create primary favicon
  let favicon = document.getElementById('app-favicon') as HTMLLinkElement | null;
  if (!favicon) {
    favicon = document.querySelector("link[rel*='icon']") as HTMLLinkElement | null;
  }
  if (!favicon) {
    favicon = document.createElement('link');
    favicon.id = 'app-favicon';
    favicon.rel = 'icon';
    document.head.appendChild(favicon);
  }
  
  // Set type based on URL / SVG format
  if (resolvedUrl.endsWith('.svg') || resolvedUrl.startsWith('data:image/svg+xml')) {
    favicon.type = 'image/svg+xml';
  } else if (resolvedUrl.endsWith('.png') || resolvedUrl.startsWith('data:image/png')) {
    favicon.type = 'image/png';
  } else {
    favicon.type = 'image/x-icon';
  }
  favicon.href = resolvedUrl;

  // 1b. Update shortcut icon
  let shortcutIcon = document.getElementById('app-shortcut-icon') as HTMLLinkElement | null;
  if (!shortcutIcon) {
    shortcutIcon = document.querySelector("link[rel*='shortcut']") as HTMLLinkElement | null;
  }
  if (shortcutIcon) {
    shortcutIcon.href = resolvedUrl;
  }

  // 2. Update apple touch icon for mobile home screens & bookmarks
  let appleIcon = document.getElementById('app-apple-icon') as HTMLLinkElement | null;
  if (!appleIcon) {
    appleIcon = document.querySelector("link[rel='apple-touch-icon']") as HTMLLinkElement | null;
  }
  if (appleIcon) {
    appleIcon.href = resolvedUrl;
  }

  // 3. Update social/search OpenGraph image meta tag
  const ogImage = document.querySelector("meta[property='og:image']") as HTMLMetaElement | null;
  if (ogImage) {
    ogImage.content = resolvedUrl;
  }
}

/**
 * Initializes the favicon on page bootstrap
 */
export function initBrandFavicon(): void {
  if (typeof window === 'undefined') return;
  const currentLogo = getWebsiteLogo();
  applyFaviconToBrowserTab(currentLogo);
}
