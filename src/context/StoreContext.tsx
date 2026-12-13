import { createContext, useContext, useEffect, useState, useCallback, useMemo, type ReactNode } from 'react';

import type { Store } from '@/lib/types';
import { supabase } from '@/lib/supabase';
import { getStoreDeliveryConfig } from '@/lib/deliveryPricing';

interface StoreContextValue {
  selectedStore: Store | null;
  setSelectedStore: (store: Store | null) => void;
  refreshSelectedStore: (sid?: string) => Promise<void>;
  loading: boolean;
}

const StoreContext = createContext<StoreContextValue | undefined>(undefined);

const STORAGE_KEY = 'farmlykart_selected_store';

function enrichStoreDeliveryRules(store: Store | null): Store | null {
  if (!store) return null;
  const delConfig = getStoreDeliveryConfig(store);
  return {
    ...store,
    delivery_charge_mode: store.delivery_charge_mode || delConfig.delivery_charge_mode,
    cart_delivery_tiers: store.cart_delivery_tiers || delConfig.cart_delivery_tiers,
    is_product_delivery_charge_enabled:
      store.is_product_delivery_charge_enabled !== undefined
        ? store.is_product_delivery_charge_enabled
        : delConfig.is_product_delivery_charge_enabled,
    product_delivery_strategy: store.product_delivery_strategy || delConfig.product_delivery_strategy,
    free_delivery_item_waives_cart_fee:
      store.free_delivery_item_waives_cart_fee !== undefined
        ? store.free_delivery_item_waives_cart_fee
        : delConfig.free_delivery_item_waives_cart_fee,
  };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [selectedStore, setSelectedStoreState] = useState<Store | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSelectedStore = async (targetId?: string) => {
    const sid = targetId || selectedStore?.id;
    if (!sid) return;

    try {
      const { data, error } = await supabase
        .from('stores')
        .select('*')
        .eq('id', sid)
        .maybeSingle();

      if (!error && data) {
        if (data.is_active) {
          const enriched = enrichStoreDeliveryRules(data);
          setSelectedStoreState(enriched);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(enriched));
        } else {
          // Store was deactivated in admin
          setSelectedStoreState(null);
          localStorage.removeItem(STORAGE_KEY);
        }
      }
    } catch (err) {
      console.warn('[StoreContext] Could not refresh store:', err);
    }
  };


  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as Store;
        setSelectedStoreState(parsed);
        // Asynchronously sync with latest database record
        if (parsed?.id) {
          refreshSelectedStore(parsed.id);
        }
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }
    }
    setLoading(false);

    // Event listeners to sync when admin updates stores or when window regains focus
    const handleSync = () => {
      const currentRaw = localStorage.getItem(STORAGE_KEY);
      if (currentRaw) {
        try {
          const currentStore = JSON.parse(currentRaw) as Store;
          if (currentStore?.id) {
            refreshSelectedStore(currentStore.id);
          }
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener('farmlykart_stores_updated', handleSync);
    window.addEventListener('farmlykart_delivery_config_updated', handleSync);
    window.addEventListener('focus', handleSync);

    return () => {
      window.removeEventListener('farmlykart_stores_updated', handleSync);
      window.removeEventListener('farmlykart_delivery_config_updated', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const setSelectedStore = useCallback((store: Store | null) => {
    const enriched = enrichStoreDeliveryRules(store);
    setSelectedStoreState(enriched);
    if (enriched) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(enriched));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, []);


  const contextValue = useMemo(
    () => ({ selectedStore, setSelectedStore, refreshSelectedStore, loading }),
    [selectedStore, setSelectedStore, refreshSelectedStore, loading]
  );

  return (
    <StoreContext.Provider value={contextValue}>
      {children}
    </StoreContext.Provider>
  );

}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
