/**
 * Hero Banner Slides Manager (Amazon-Style Hero Carousel)
 * Allows administrators to customize promotional slides, deal tags, coupon codes,
 * and toggle hero slides ON or OFF (making it fully optional for the storefront).
 */

import { supabase } from '@/lib/supabase';
import { getAdminAuthHeaders } from '@/lib/adminSession';

export interface HeroSlide {
  id: string;
  badge: string;
  badgeType?: 'deal' | 'festive' | 'harvest' | 'special';
  discountText: string;
  title: string;
  subtitle: string;
  couponCode?: string;
  imageUrl: string;
  targetUrl: string;
  gradient?: string;
  bgColor?: string;
  isActive: boolean;
  order: number;
}

export interface HeroSlidesConfig {
  enabled: boolean; // Master toggle to make hero carousel optional
  slides: HeroSlide[];
  updatedAt?: string;
}

export const HERO_SLIDES_STORAGE_KEY = 'farmlykart_hero_slides_config';
export const HERO_SLIDES_EVENT = 'farmlykart_hero_slides_updated';

export const HERO_GRADIENT_PRESETS = [
  {
    id: 'amber_rose',
    name: 'Festival Amber & Crimson',
    gradient: 'from-amber-600 via-amber-700 to-rose-800',
    sampleHex: '#b45309',
  },
  {
    id: 'emerald_teal',
    name: 'Harvest Emerald & Deep Teal',
    gradient: 'from-emerald-700 via-teal-800 to-emerald-950',
    sampleHex: '#047857',
  },
  {
    id: 'orange_gold',
    name: 'Dhamaka Orange & Golden',
    gradient: 'from-orange-600 via-amber-700 to-yellow-800',
    sampleHex: '#ea580c',
  },
  {
    id: 'indigo_teal',
    name: 'Royal Indigo & Ocean Blue',
    gradient: 'from-blue-700 via-indigo-800 to-teal-900',
    sampleHex: '#3730a3',
  },
  {
    id: 'crimson_purple',
    name: 'Diwali Crimson & Purple Hamper',
    gradient: 'from-rose-700 via-pink-800 to-purple-950',
    sampleHex: '#be123c',
  },
  {
    id: 'forest_gold',
    name: 'Village Mandi Forest Green',
    gradient: 'from-green-700 via-emerald-800 to-stone-900',
    sampleHex: '#15803d',
  },
];

export const HERO_IMAGE_PRESETS = [
  {
    title: 'Cold-Pressed Oils & Grains',
    url: 'https://images.unsplash.com/photo-1471193945509-9ad0617afabf?auto=format&fit=crop&w=700&q=80',
  },
  {
    title: 'Farmgate Fresh Vegetables',
    url: 'https://images.unsplash.com/photo-1610348725531-843dff563e2c?auto=format&fit=crop&w=700&q=80',
  },
  {
    title: 'Wild Honey & Spices Jar',
    url: 'https://images.unsplash.com/photo-1587049352846-4a222e784d38?auto=format&fit=crop&w=700&q=80',
  },
  {
    title: 'Heirloom Rice & Millets Bowl',
    url: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=700&q=80',
  },
  {
    title: 'Fresh Dairy & Pure Desi Ghee',
    url: 'https://images.unsplash.com/photo-1550583724-b2692b85b150?auto=format&fit=crop&w=700&q=80',
  },
  {
    title: 'Organic Fruits & Seasonal Melas',
    url: 'https://images.unsplash.com/photo-1619566636858-adf3ef46400b?auto=format&fit=crop&w=700&q=80',
  },
];

export const DEFAULT_HERO_SLIDES: HeroSlide[] = [
  {
    id: 'slide-1',
    badge: '⚡ FESTIVAL SPECIAL DEAL',
    badgeType: 'festive',
    discountText: 'FLAT 25% OFF',
    title: 'Fresh Harvest Grains & Cold-Pressed Oils',
    subtitle: 'Direct from Andhra & Telangana farming societies · 100% unadulterated purity',
    couponCode: 'FESTIVE25',
    imageUrl: 'https://images.unsplash.com/photo-1471193945509-9ad0617afabf?auto=format&fit=crop&w=700&q=80',
    targetUrl: '/products',
    gradient: 'from-amber-600 via-amber-700 to-rose-800',
    isActive: true,
    order: 0,
  },
  {
    id: 'slide-2',
    badge: '🌾 HARVEST DHAMAKA',
    badgeType: 'harvest',
    discountText: 'UP TO 30% OFF',
    title: 'Farmgate Organic Vegetables & Greens',
    subtitle: 'Harvested at dawn by local farmer cooperatives · Zero middleman markups',
    couponCode: 'HARVEST30',
    imageUrl: 'https://images.unsplash.com/photo-1610348725531-843dff563e2c?auto=format&fit=crop&w=700&q=80',
    targetUrl: '/products',
    gradient: 'from-emerald-700 via-teal-800 to-emerald-950',
    isActive: true,
    order: 1,
  },
  {
    id: 'slide-3',
    badge: '🔥 DEAL OF THE DAY',
    badgeType: 'deal',
    discountText: 'SAVE ₹50 INSTANT',
    title: 'Pure Society Wild Honey & Spices',
    subtitle: 'Wood-churned traditional processing with lab-tested cooperative quality',
    couponCode: 'FARMPURE',
    imageUrl: 'https://images.unsplash.com/photo-1587049352846-4a222e784d38?auto=format&fit=crop&w=700&q=80',
    targetUrl: '/products',
    gradient: 'from-orange-600 via-amber-700 to-yellow-800',
    isActive: true,
    order: 2,
  },
  {
    id: 'slide-4',
    badge: '✨ FREE DELIVERY SPECIAL',
    badgeType: 'special',
    discountText: 'FREE SHIPPING ON ₹299+',
    title: 'Heirloom Rice, Millets & Pulses Mela',
    subtitle: 'Support farming families directly with instant Razorpay checkout',
    couponCode: 'FREEDEL',
    imageUrl: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=700&q=80',
    targetUrl: '/products',
    gradient: 'from-blue-700 via-indigo-800 to-teal-900',
    isActive: true,
    order: 3,
  },
];

// Safe default: hidden until admin explicitly enables offer banners
export const DEFAULT_HERO_SLIDES_CONFIG: HeroSlidesConfig = {
  enabled: false,
  slides: [],
};

function normalizeSlide(s: any, idx: number): HeroSlide {
  return {
    id: s?.id || `slide-${Date.now()}-${idx}`,
    badge: s?.badge || 'PROMOTIONAL DEAL',
    badgeType: s?.badgeType || 'deal',
    discountText: s?.discountText || 'SPECIAL OFFER',
    title: s?.title || 'Cooperative Farm Fresh',
    subtitle: s?.subtitle || '',
    couponCode: s?.couponCode || '',
    imageUrl: s?.imageUrl || DEFAULT_HERO_SLIDES[0].imageUrl,
    targetUrl: s?.targetUrl || '/products',
    gradient: s?.gradient || 'from-emerald-700 via-teal-800 to-emerald-950',
    bgColor: s?.bgColor,
    isActive: s?.isActive !== false,
    order: typeof s?.order === 'number' ? s.order : idx,
  };
}

function normalizeConfig(raw: any): HeroSlidesConfig | null {
  if (!raw || typeof raw !== 'object' || typeof raw.enabled !== 'boolean') {
    return null;
  }
  return {
    enabled: raw.enabled,
    slides: Array.isArray(raw.slides) ? raw.slides.map((s: any, idx: number) => normalizeSlide(s, idx)) : [],
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

/**
 * Retrieves the current hero slides config from local storage or safe hidden default.
 */
export function getHeroSlidesConfig(): HeroSlidesConfig {
  if (typeof window === 'undefined') return DEFAULT_HERO_SLIDES_CONFIG;
  try {
    const raw = localStorage.getItem(HERO_SLIDES_STORAGE_KEY);
    if (!raw) return DEFAULT_HERO_SLIDES_CONFIG;
    const parsed = JSON.parse(raw);
    return normalizeConfig(parsed) || DEFAULT_HERO_SLIDES_CONFIG;
  } catch (err) {
    console.error('Error reading hero slides config:', err);
    return DEFAULT_HERO_SLIDES_CONFIG;
  }
}

let hydratedFromServer = false;
let inFlightFetchPromise: Promise<HeroSlidesConfig> | null = null;

/**
 * Returns whether the global server/Supabase config has been hydrated at least once.
 */
export function isHeroSlidesHydrated(): boolean {
  return hydratedFromServer;
}

/**
 * Fetches the global hero slides config from both server API and Supabase admin_config
 * so every user and device strictly respects the admin's show/hide toggle.
 */
export async function fetchHeroSlidesConfigFromServer(): Promise<HeroSlidesConfig> {
  if (typeof window === 'undefined') return DEFAULT_HERO_SLIDES_CONFIG;
  if (inFlightFetchPromise) return inFlightFetchPromise;

  inFlightFetchPromise = (async () => {
    const serverPromise = fetch('/api/hero-slides-config', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        return normalizeConfig(data);
      })
      .catch(() => null);

    const supabasePromise = (async () => {
      try {
        const { data, error } = await supabase
          .from('admin_config')
          .select('hero_slides_config, updated_at')
          .eq('id', 1)
          .maybeSingle();
        if (error || !data?.hero_slides_config) return null;
        const normalized = normalizeConfig(data.hero_slides_config);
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

      let chosen: HeroSlidesConfig | null = null;
      if (serverCfg && supabaseCfg) {
        const serverTs = serverCfg.updatedAt ? Date.parse(serverCfg.updatedAt) : 0;
        const supaTs = supabaseCfg.updatedAt ? Date.parse(supabaseCfg.updatedAt) : 0;
        if (supaTs > serverTs) {
          chosen = supabaseCfg;
        } else if (serverTs > supaTs) {
          chosen = serverCfg;
        } else {
          // If timestamps tie or are absent, prefer Supabase (shared cloud truth across all users)
          chosen = supabaseCfg;
        }
      } else {
        chosen = supabaseCfg || serverCfg;
      }

      const finalConfig = chosen || DEFAULT_HERO_SLIDES_CONFIG;
      hydratedFromServer = true;

      try {
        localStorage.setItem(HERO_SLIDES_STORAGE_KEY, JSON.stringify(finalConfig));
      } catch {
        // ignore storage quota issues
      }

      window.dispatchEvent(
        new CustomEvent(HERO_SLIDES_EVENT, {
          detail: { config: finalConfig },
        })
      );

      return finalConfig;
    } catch (err) {
      console.warn('[HeroSlides] Global sync failed, keeping hidden default:', err);
      hydratedFromServer = true;
      return getHeroSlidesConfig();
    } finally {
      inFlightFetchPromise = null;
    }
  })();

  return inFlightFetchPromise;
}

// Auto-sync immediately on client initialization
if (typeof window !== 'undefined') {
  fetchHeroSlidesConfigFromServer();
}

/**
 * Checks whether the hero slides carousel is enabled by the admin.
 */
export function isHeroSlidesEnabled(): boolean {
  return getHeroSlidesConfig().enabled;
}

/**
 * Returns only active hero slides, ordered by their sequence.
 */
export function getActiveHeroSlides(): HeroSlide[] {
  const config = getHeroSlidesConfig();
  if (!config.enabled) return [];
  return config.slides
    .filter((s) => s.isActive)
    .sort((a, b) => a.order - b.order);
}

/**
 * Persists updated hero slides configuration globally (localStorage + Server + Supabase) and notifies listeners.
 */
export async function saveHeroSlidesConfig(config: HeroSlidesConfig): Promise<void> {
  if (typeof window === 'undefined') return;

  const stampedConfig: HeroSlidesConfig = {
    enabled: Boolean(config.enabled),
    slides: Array.isArray(config.slides) ? config.slides : [],
    updatedAt: new Date().toISOString(),
  };

  hydratedFromServer = true;

  try {
    localStorage.setItem(HERO_SLIDES_STORAGE_KEY, JSON.stringify(stampedConfig));
  } catch (err) {
    console.warn('Failed to save hero slides in localStorage:', err);
  }

  // Broadcast custom event for immediate UI reaction without reload
  window.dispatchEvent(
    new CustomEvent(HERO_SLIDES_EVENT, {
      detail: { config: stampedConfig },
    })
  );

  // Sync to both server file and shared Supabase admin_config in parallel
  await Promise.allSettled([
    fetch('/api/hero-slides-config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAdminAuthHeaders(),
      },
      body: JSON.stringify(stampedConfig),
    }).catch((err) => {
      console.warn('[HeroSlides] Failed to push to server:', err);
    }),
    supabase
      .from('admin_config')
      .update({
        hero_slides_config: stampedConfig,
        updated_at: stampedConfig.updatedAt,
      })
      .eq('id', 1),
  ]);
}

/**
 * Toggles the master enabled/disabled state of the storefront hero carousel.
 */
export async function setHeroSlidesEnabled(enabled: boolean): Promise<void> {
  const current = getHeroSlidesConfig();
  await saveHeroSlidesConfig({ ...current, enabled });
}

/**
 * Adds a new hero slide to the configuration.
 */
export async function createHeroSlide(slideData: Omit<HeroSlide, 'id' | 'order'>): Promise<HeroSlide> {
  const current = getHeroSlidesConfig();
  const newSlide: HeroSlide = {
    ...slideData,
    id: `slide-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    order: current.slides.length,
    isActive: slideData.isActive ?? true,
  };
  await saveHeroSlidesConfig({
    ...current,
    slides: [...current.slides, newSlide],
  });
  return newSlide;
}

/**
 * Updates an existing hero slide.
 */
export async function updateHeroSlide(id: string, updates: Partial<HeroSlide>): Promise<void> {
  const current = getHeroSlidesConfig();
  const slides = current.slides.map((s) => (s.id === id ? { ...s, ...updates } : s));
  await saveHeroSlidesConfig({ ...current, slides });
}

/**
 * Toggles a single slide's active status.
 */
export async function toggleHeroSlideActive(id: string): Promise<boolean> {
  const current = getHeroSlidesConfig();
  let nextActive = false;
  const slides = current.slides.map((s) => {
    if (s.id === id) {
      nextActive = !s.isActive;
      return { ...s, isActive: nextActive };
    }
    return s;
  });
  await saveHeroSlidesConfig({ ...current, slides });
  return nextActive;
}

/**
 * Deletes a hero slide.
 */
export async function deleteHeroSlide(id: string): Promise<void> {
  const current = getHeroSlidesConfig();
  const slides = current.slides
    .filter((s) => s.id !== id)
    .map((s, idx) => ({ ...s, order: idx }));
  await saveHeroSlidesConfig({ ...current, slides });
}

/**
 * Reorders hero slides.
 */
export async function reorderHeroSlides(sourceIndex: number, destinationIndex: number): Promise<void> {
  const current = getHeroSlidesConfig();
  if (
    sourceIndex < 0 ||
    sourceIndex >= current.slides.length ||
    destinationIndex < 0 ||
    destinationIndex >= current.slides.length
  ) {
    return;
  }
  const slides = [...current.slides];
  const [removed] = slides.splice(sourceIndex, 1);
  slides.splice(destinationIndex, 0, removed);
  const reindexed = slides.map((s, idx) => ({ ...s, order: idx }));
  await saveHeroSlidesConfig({ ...current, slides: reindexed });
}

/**
 * Explicitly restores the default cooperative promotional templates (and enables the carousel).
 */
export async function resetHeroSlidesToDefaults(): Promise<void> {
  await saveHeroSlidesConfig({
    enabled: true,
    slides: DEFAULT_HERO_SLIDES,
  });
}
