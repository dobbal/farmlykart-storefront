import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  TrendingUp, Truck, ShieldCheck, Tag, Sparkles, ChevronRight,
  Store as StoreIcon, Search, Star, X, MapPin, Phone, MessageCircle,
  RefreshCw, CheckCircle2, ShoppingBag, PartyPopper
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product, StoreBanner, Store } from '@/lib/types';
import { useStore } from '@/context/StoreContext';
import { ProductCard } from '@/components/ProductCard';
import { StoreCard } from '@/components/StoreCard';
import { LoadingSpinner } from '@/components/Common';
import { getCategoryIcon, getCategoryColor } from '@/lib/categoryIcons';
import { useToast } from '@/context/ToastContext';
import { getGoogleMapsUrl } from '@/lib/share';
import { SocietyProgramsGallery } from '@/components/SocietyProgramsGallery';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { AmazonHeroBannerCarousel } from '@/components/AmazonHeroBannerCarousel';
import {
  isHeroSlidesEnabled,
  isHeroSlidesHydrated,
  HERO_SLIDES_EVENT,
  fetchHeroSlidesConfigFromServer,
} from '@/lib/heroSlides';

export function HomePage() {
  const { t } = useTranslation();
  const { selectedStore, setSelectedStore } = useStore();
  const { showToast } = useToast();

  const [stores, setStores] = useState<Store[]>([]);
  const [filteredStores, setFilteredStores] = useState<Store[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [filteredProducts, setFilteredProducts] = useState<Product[]>([]);
  const [banners, setBanners] = useState<StoreBanner[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [productSearch, setProductSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // Store search & filtering (for store selection screen)
  const [storeQuery, setStoreQuery] = useState('');
  const [storeFilter, setStoreFilter] = useState<'all' | 'societies' | 'free_delivery' | 'bulk'>('all');
  const [selectedCity, setSelectedCity] = useState<string>(() => {
    return sessionStorage.getItem('farmlykart_highlight_city') || 'all';
  });
  const [heroSlidesReady, setHeroSlidesReady] = useState<boolean>(() => isHeroSlidesHydrated());
  const [heroSlidesVisible, setHeroSlidesVisible] = useState<boolean>(() =>
    isHeroSlidesHydrated() ? isHeroSlidesEnabled() : false
  );

  useEffect(() => {
    let active = true;
    fetchHeroSlidesConfigFromServer().then((cfg) => {
      if (!active) return;
      setHeroSlidesReady(true);
      setHeroSlidesVisible(Boolean(cfg?.enabled));
    });

    const onHeroUpdate = () => {
      setHeroSlidesReady(true);
      setHeroSlidesVisible(isHeroSlidesEnabled());
    };
    window.addEventListener(HERO_SLIDES_EVENT, onHeroUpdate);
    return () => {
      active = false;
      window.removeEventListener(HERO_SLIDES_EVENT, onHeroUpdate);
    };
  }, []);

  // Sync highlighted city if navigated via logo click
  useEffect(() => {
    if (!selectedStore) {
      const savedCity = sessionStorage.getItem('farmlykart_highlight_city');
      if (savedCity) {
        setSelectedCity(savedCity);
      }
    }
  }, [selectedStore]);

  useEffect(() => {
    loadStoresAndData();

    const handleSync = () => {
      loadStoresAndData();
    };

    window.addEventListener('farmlykart_stores_updated', handleSync);
    window.addEventListener('farmlykart_products_updated', handleSync);
    window.addEventListener('farmlykart_data_changed', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);

    return () => {
      window.removeEventListener('farmlykart_stores_updated', handleSync);
      window.removeEventListener('farmlykart_products_updated', handleSync);
      window.removeEventListener('farmlykart_data_changed', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, [selectedStore?.id]);

  const loadStoresAndData = async () => {
    setLoading(true);

    // 1. Always load available active stores from real database
    let storeList: Store[] = [];
    try {
      const { data: storesData, error: storesError } = await supabase
        .from('stores')
        .select('*')
        .eq('is_active', true)
        .order('name');

      if (storesError) {
        console.warn('[HomePage] Store query error:', storesError);
      }
      storeList = storesData || [];
    } catch (err) {
      console.error('[HomePage] Failed to fetch stores:', err);
      storeList = [];
    }

    setStores(storeList);
    setFilteredStores(storeList);

    // Sync selectedStore if its data in database was modified
    if (selectedStore?.id) {
      const dbStore = storeList.find((s) => s.id === selectedStore.id);
      if (dbStore) {
        if (
          dbStore.name !== selectedStore.name ||
          dbStore.address !== selectedStore.address ||
          dbStore.description !== selectedStore.description ||
          dbStore.delivery_charge !== selectedStore.delivery_charge ||
          dbStore.free_delivery_above !== selectedStore.free_delivery_above ||
          dbStore.upi_id !== selectedStore.upi_id
        ) {
          setSelectedStore(dbStore);
        }
      } else {
        setSelectedStore(null);
      }
    }

    // 2. If a store has been chosen, load its concerned products and banners
    if (selectedStore?.id) {
      let prods: Product[] = [];
      let bans: StoreBanner[] = [];

      try {
        const [productsRes, bannersRes] = await Promise.all([
          supabase
            .from('products')
            .select('*')
            .eq('store_id', selectedStore.id)
            .eq('is_active', true)
            .order('created_at', { ascending: false }),
          supabase
            .from('store_banners')
            .select('*')
            .eq('store_id', selectedStore.id)
            .eq('is_active', true)
            .order('created_at', { ascending: false }),
        ]);

        prods = productsRes?.data || [];
        bans = bannersRes?.data || [];
      } catch (err) {
        console.error('[HomePage] Failed to fetch products/banners:', err);
        prods = [];
        bans = [];
      }

      setProducts(prods);
      setFilteredProducts(prods);
      setBanners(bans);

      const cats = Array.from(new Set(prods.map((p) => p.category)));
      setCategories(cats);
    } else {
      setProducts([]);
      setFilteredProducts([]);
      setBanners([]);
      setCategories([]);
    }

    setLoading(false);
  };

  // Filter stores when query or filter changes (on store selection screen)
  useEffect(() => {
    let result = stores;
    const q = storeQuery.toLowerCase().trim();

    if (q) {
      result = result.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q) ||
          s.state.toLowerCase().includes(q) ||
          (s.description && s.description.toLowerCase().includes(q))
      );
    }

    if (storeFilter === 'societies') {
      result = result.filter(
        (s) =>
          s.name.toLowerCase().includes('societ') ||
          (s.description && s.description.toLowerCase().includes('societ')) ||
          s.name.toLowerCase().includes('coop') ||
          (s.description && s.description.toLowerCase().includes('coop')) ||
          s.name.toLowerCase().includes('kisan') ||
          (s.description && s.description.toLowerCase().includes('kisan')) ||
          s.name.toUpperCase().includes('PACS') ||
          s.name.toUpperCase().includes('FPO')
      );
    } else if (storeFilter === 'free_delivery') {
      result = result.filter((s) => s.delivery_charge === 0 || s.free_delivery_above > 0);
    } else if (storeFilter === 'bulk') {
      result = result.filter((s) => s.bulk_sale_enabled);
    }

    // Filter by selected city/location
    if (selectedCity !== 'all') {
      result = result.filter(
        (s) => s.city && s.city.trim().toLowerCase() === selectedCity.toLowerCase()
      );
    }

    setFilteredStores(result);
  }, [storeQuery, storeFilter, selectedCity, stores]);

  // Filter products when category or search changes (after store is chosen)
  useEffect(() => {
    let result = products;
    if (selectedCategory !== 'all') {
      result = result.filter((p) => p.category === selectedCategory);
    }
    const q = productSearch.toLowerCase().trim();
    if (q) {
      result = result.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      );
    }
    setFilteredProducts(result);
  }, [selectedCategory, productSearch, products]);

  const handleSelectStore = (store: Store) => {
    setSelectedStore(store);
    showToast(`Welcome to ${store.name}!`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSwitchStore = () => {
    setSelectedStore(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading && stores.length === 0) return <LoadingSpinner />;

  // =========================================================================
  // VIEW 1: NO STORE CHOSEN -> DISPLAY ONLY AVAILABLE STORES
  // =========================================================================
  if (!selectedStore) {
    return (
      <div className="mx-auto max-w-md px-4 py-6 space-y-5 animate-fade-in">
        {/* Quick Language Switcher Bar for Farming Communities */}
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-white border border-emerald-100 shadow-xs">
          <LanguageSwitcher variant="quick-bar" className="flex-1" />
        </div>

        {/* Welcome Hero */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-800 p-6 text-white shadow-lg">
          <div className="relative z-10">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 backdrop-blur-xs text-xs font-semibold text-emerald-100 mb-2.5">
              <Sparkles className="h-3.5 w-3.5 text-emerald-200" />
              <span>{t('hero.badge')}</span>
            </div>
            <h1 className="text-2xl font-black text-white leading-tight">
              {t('hero.title')}
            </h1>
            <p className="mt-2 text-xs text-emerald-100/90 leading-relaxed">
              {t('hero.description')}
            </p>
            <div className="mt-4 flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-xs">
                <StoreIcon className="h-3.5 w-3.5 text-emerald-300" />
                {stores.length} {t('hero.availableCount')}
              </span>
            </div>
          </div>

          {/* Decorative background glow */}
          <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-xl pointer-events-none" />
          <div className="absolute right-6 -bottom-8 h-28 w-28 rounded-full bg-emerald-400/10 blur-lg pointer-events-none" />
        </div>

        {/* Feature perks strip */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="card p-3">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 mb-1">
              <Truck className="h-4 w-4" />
            </div>
            <p className="text-[11px] font-bold text-gray-900">{t('hero.directDelivery')}</p>
            <p className="text-[10px] text-gray-400">{t('hero.directDeliveryDesc')}</p>
          </div>
          <div className="card p-3">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 mb-1">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <p className="text-[11px] font-bold text-gray-900">{t('hero.residueFree')}</p>
            <p className="text-[10px] text-gray-400">{t('hero.residueFreeDesc')}</p>
          </div>
          <div className="card p-3">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 mb-1">
              <Tag className="h-4 w-4" />
            </div>
            <p className="text-[11px] font-bold text-gray-900">{t('hero.fairPricing')}</p>
            <p className="text-[10px] text-gray-400">{t('hero.fairPricingDesc')}</p>
          </div>
        </div>

        {/* Amazon-Style Hero Banner Carousel for Product Offer Photos (Optional via Admin) */}
        {heroSlidesReady && heroSlidesVisible && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                <span>{t('catalog.festiveOffers', 'Special Festive Offers & Society Melas')}</span>
              </h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-[10px] font-black text-amber-900 border border-amber-300">
                <PartyPopper className="h-3 w-3 text-amber-700" /> {t('catalog.festiveSpecial', 'Festive Deals')}
              </span>
            </div>
            <AmazonHeroBannerCarousel />
          </div>
        )}

        {/* Stores Section Header */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-base font-extrabold text-gray-900 flex items-center gap-2">
                <StoreIcon className="h-5 w-5 text-emerald-600" />
                {t('stores.availableTitle')}
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                {t('stores.subtitle')}
              </p>
            </div>
            <span className="badge bg-emerald-50 text-emerald-700 text-xs font-bold">
              {filteredStores.length} of {stores.length}
            </span>
          </div>

          {/* Store Search */}
          <div className="relative mb-3">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder={t('stores.searchPlaceholder')}
              value={storeQuery}
              onChange={(e) => setStoreQuery(e.target.value)}
              className="input-field pl-10 text-xs"
            />
            {storeQuery && (
              <button
                onClick={() => setStoreQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Active Highlighted Location Banner */}
          {selectedCity !== 'all' && (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-emerald-50 to-teal-50 p-3 border border-emerald-200 text-emerald-950 shadow-xs animate-slide-up">
              <div className="flex items-center gap-2 text-xs font-bold min-w-0">
                <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-600 text-white shrink-0 shadow-xs">
                  <MapPin className="h-4 w-4" />
                </div>
                <div className="truncate">
                  <p className="text-[11px] font-semibold text-emerald-700 leading-none">Selected City / Location</p>
                  <p className="text-xs font-extrabold text-emerald-950 truncate mt-0.5">
                    {selectedCity} <span className="font-medium text-emerald-700">({filteredStores.length} stores)</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setSelectedCity('all');
                  sessionStorage.removeItem('farmlykart_highlight_city');
                }}
                className="shrink-0 rounded-xl bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 border border-emerald-200 hover:bg-emerald-100 hover:border-emerald-300 transition-colors shadow-2xs"
              >
                All Cities
              </button>
            </div>
          )}

          {/* Location / City Quick Selector */}
          {(() => {
            const cityCounts = stores.reduce((acc, s) => {
              const c = s.city?.trim();
              if (c) acc[c] = (acc[c] || 0) + 1;
              return acc;
            }, {} as Record<string, number>);
            const uniqueCities = Object.keys(cityCounts).sort();

            if (uniqueCities.length === 0) return null;

            return (
              <div className="mb-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold text-gray-700 px-0.5">
                  <span className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                    Filter by City / Location
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-700">
                    {uniqueCities.length} Locations
                  </span>
                </div>
                <div className="flex gap-1.5 overflow-x-auto scrollbar-hide pb-1 -mx-1 px-1">
                  <button
                    onClick={() => {
                      setSelectedCity('all');
                      sessionStorage.removeItem('farmlykart_highlight_city');
                    }}
                    className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      selectedCity === 'all'
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'bg-white text-gray-600 border border-gray-200 hover:border-emerald-300'
                    }`}
                  >
                    <span>All Locations</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${selectedCity === 'all' ? 'bg-emerald-800 text-emerald-100' : 'bg-gray-100 text-gray-500'}`}>
                      {stores.length}
                    </span>
                  </button>
                  {uniqueCities.map((city) => (
                    <button
                      key={city}
                      onClick={() => {
                        setSelectedCity(city);
                        sessionStorage.setItem('farmlykart_highlight_city', city);
                      }}
                      className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                        selectedCity.toLowerCase() === city.toLowerCase()
                          ? 'bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-300'
                          : 'bg-white text-gray-700 border border-gray-200 hover:border-emerald-300'
                      }`}
                    >
                      <MapPin className="h-3 w-3 shrink-0" />
                      <span>{city}</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${selectedCity.toLowerCase() === city.toLowerCase() ? 'bg-emerald-700 text-emerald-100' : 'bg-gray-100 text-gray-500'}`}>
                        {cityCounts[city]}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Filter Pills */}
          <div className="flex gap-1.5 overflow-x-auto scrollbar-hide pb-2 -mx-1 px-1 mb-4">
            {[
              { key: 'all', label: t('stores.allStores') },
              { key: 'societies', label: t('stores.farmingSocieties') },
              { key: 'free_delivery', label: t('stores.freeDelivery') },
              { key: 'bulk', label: t('stores.bulkSale') },
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setStoreFilter(tab.key as any)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  storeFilter === tab.key
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-white text-gray-600 border border-gray-200 hover:border-emerald-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Stores List */}
          <div className="space-y-4">
            {filteredStores.length === 0 ? (
              <div className="card p-8 text-center text-gray-400">
                <StoreIcon className="h-8 w-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm font-semibold text-gray-700">No stores found</p>
                <p className="text-xs text-gray-400 mt-1">Try a different search term or reset filters</p>
                <button
                  onClick={() => {
                    setStoreQuery('');
                    setStoreFilter('all');
                    setSelectedCity('all');
                    sessionStorage.removeItem('farmlykart_highlight_city');
                  }}
                  className="mt-3 btn-secondary text-xs"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              filteredStores.map((store) => (
                <div key={store.id} className="relative">
                  <StoreCard
                    store={store}
                    isSelected={false}
                    onSelect={() => handleSelectStore(store)}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: STORE CHOSEN -> DISPLAY CONCERNED STORE'S PRODUCTS
  // =========================================================================
  return (
    <div className="mx-auto max-w-md px-4 py-5 space-y-5 animate-fade-in">
      {/* Active Store Indicator Bar with Switch Button */}
      <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white border border-emerald-100 shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <StoreIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                <CheckCircle2 className="h-3 w-3 text-emerald-600" /> {t('nav.activeStore')}
              </span>
              {selectedStore.rating > 0 && (
                <span className="flex items-center gap-0.5 text-[11px] font-bold text-gray-700">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {selectedStore.rating.toFixed(1)}
                </span>
              )}
            </div>
            <p className="text-xs font-extrabold text-gray-900 truncate mt-0.5">
              {selectedStore.name}
            </p>
            <p className="text-[11px] text-gray-400 truncate">
              {selectedStore.city}, {selectedStore.state}
            </p>
          </div>
        </div>
        <button
          onClick={handleSwitchStore}
          className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-all active:scale-95"
          title="Return to available stores list"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t('nav.changeStore')}
        </button>
      </div>

      {/* Store Hero Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-800 p-5 text-white shadow-lg">
        <div className="relative z-10 max-w-lg">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 backdrop-blur-xs text-[10px] font-bold text-emerald-100 mb-2">
            <Sparkles className="h-3 w-3 text-emerald-200" />
            <span>{t('catalog.farmFreshCatalog')}</span>
          </div>

          <h1 className="text-xl font-black text-white leading-tight">
            {selectedStore.name}
          </h1>

          <p className="mt-1.5 text-xs text-emerald-100/90 leading-relaxed line-clamp-2">
            {selectedStore.description || 'Fresh farm produce sourced directly from local cooperative farmer members.'}
          </p>

          <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs">
            {selectedStore.delivery_charge === 0 || selectedStore.free_delivery_above > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white">
                <Truck className="h-3 w-3 text-emerald-300" /> {t('catalog.freeDeliveryAbove', { amount: selectedStore.free_delivery_above })}
              </span>
            ) : null}
            {selectedStore.delivery_radius_km > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white">
                <MapPin className="h-3 w-3 text-emerald-300" /> {t('catalog.deliveryZone', { radius: selectedStore.delivery_radius_km })}
              </span>
            )}
          </div>
        </div>

        {/* Decorative background glow */}
        <div className="absolute -right-8 -top-8 h-36 w-36 rounded-full bg-white/10 blur-xl pointer-events-none" />
      </div>

      {/* Amazon-Style Hero Banner Carousel for Store Product Offers & Festive Deals (respects Admin visibility) */}
      {heroSlidesReady && heroSlidesVisible && (
        <AmazonHeroBannerCarousel banners={banners} storeName={selectedStore.name} />
      )}

      {/* Search within this Store's Products */}
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input
          type="text"
          placeholder={t('catalog.searchProducts', { storeName: selectedStore.name })}
          value={productSearch}
          onChange={(e) => setProductSearch(e.target.value)}
          className="input-field pl-10 text-xs"
        />
        {productSearch && (
          <button
            onClick={() => setProductSearch('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Shop by Category for this Store */}
      {categories.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500">
              {t('catalog.categoriesTitle')} ({categories.length})
            </h2>
            <Link
              to="/categories"
              className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 flex items-center gap-0.5"
            >
              {t('catalog.viewAll')} <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-1 -mx-1 px-1">
            <button
              onClick={() => setSelectedCategory('all')}
              className={`shrink-0 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                selectedCategory === 'all'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-white text-gray-700 border border-gray-200 hover:border-emerald-300'
              }`}
            >
              {t('catalog.allItems')} ({products.length})
            </button>
            {categories.map((cat) => {
              const Icon = getCategoryIcon(cat);
              const color = getCategoryColor(cat);
              const count = products.filter((p) => p.category === cat).length;
              const isSelected = selectedCategory === cat;

              return (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                    isSelected
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white text-gray-700 border border-gray-200 hover:border-emerald-300'
                  }`}
                >
                  <span className={`flex h-5 w-5 items-center justify-center rounded-lg ${isSelected ? 'bg-white/20' : color}`}>
                    <Icon className="h-3 w-3" />
                  </span>
                  <span>{cat}</span>
                  <span className={`text-[10px] ${isSelected ? 'text-white/80' : 'text-gray-400'}`}>
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Concerned Products List */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-gray-900 flex items-center gap-1.5">
              <TrendingUp className="h-4.5 w-4.5 text-emerald-600" />
              {selectedCategory === 'all' ? t('catalog.freshFarmProduce') : selectedCategory}
            </h2>
            <p className="text-xs text-gray-400">
              {t('catalog.showingCount', { count: filteredProducts.length, storeName: selectedStore.name })}
            </p>
          </div>
          <Link
            to="/products"
            className="flex items-center gap-0.5 text-xs font-bold text-emerald-600 hover:text-emerald-700"
          >
            {t('catalog.viewAll')} <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="card p-8 text-center text-gray-400">
            <ShoppingBag className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p className="text-sm font-semibold text-gray-700">No products match your search</p>
            <p className="text-xs text-gray-400 mt-1">Try another keyword or select a different category</p>
            <button
              onClick={() => {
                setProductSearch('');
                setSelectedCategory('all');
              }}
              className="mt-3 btn-secondary text-xs"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {filteredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </div>

      {/* Store Location & Direct Contact Card */}
      <div className="card p-4 bg-gray-50/80 border border-gray-200/80 space-y-3 text-xs">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-extrabold text-gray-900">{selectedStore.name}</h3>
            <p className="text-gray-500 text-[11px] mt-0.5">{selectedStore.description}</p>
          </div>
          <button
            onClick={handleSwitchStore}
            className="shrink-0 text-emerald-700 font-bold hover:underline text-[11px] flex items-center gap-1"
          >
            <RefreshCw className="h-3 w-3" /> Change
          </button>
        </div>

        <div className="space-y-1.5 pt-1 border-t border-gray-200/60">
          <div className="flex items-start gap-2">
            <MapPin className="h-3.5 w-3.5 text-emerald-600 mt-0.5 shrink-0" />
            <a
              href={getGoogleMapsUrl(selectedStore.address, selectedStore.city, selectedStore.state, selectedStore.pincode)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-gray-700 hover:text-emerald-700 hover:underline"
            >
              {selectedStore.address}, {selectedStore.city}, {selectedStore.state} - {selectedStore.pincode}
            </a>
          </div>

          {selectedStore.manager_name && (
            <div className="flex items-center gap-2 text-gray-600">
              <span className="font-semibold text-gray-800">{t('contact.manager')}:</span>
              <span>{selectedStore.manager_name}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            {selectedStore.whatsapp_number && (
              <a
                href={`https://wa.me/${selectedStore.whatsapp_number.replace(/\D/g, '')}?text=${encodeURIComponent(`Hi ${selectedStore.name}, I am contacting you from FarmlyKart.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-1.5 font-bold text-white shadow-xs text-[11px]"
              >
                <MessageCircle className="h-3.5 w-3.5" /> {t('contact.whatsApp')}
              </a>
            )}
            {selectedStore.phone && (
              <a
                href={`tel:${selectedStore.phone}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gray-900 px-3 py-1.5 font-bold text-white shadow-xs text-[11px]"
              >
                <Phone className="h-3.5 w-3.5" /> {t('contact.call')}
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Store & Society Program Photos Gallery */}
      <div className="card p-4 bg-white border border-emerald-100 shadow-xs">
        <SocietyProgramsGallery
          storeId={selectedStore.id}
          storeName={selectedStore.name}
        />
      </div>
    </div>
  );
}
