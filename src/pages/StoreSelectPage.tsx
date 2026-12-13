import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MapPin, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { StoreCard } from '@/components/StoreCard';
import { useStore } from '@/context/StoreContext';
import { LoadingSpinner } from '@/components/Common';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';

export function StoreSelectPage() {
  const { t } = useTranslation();
  const [stores, setStores] = useState<Store[]>([]);
  const [filtered, setFiltered] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState<string>(() => {
    return sessionStorage.getItem('farmlykart_highlight_city') || 'all';
  });
  const { selectedStore } = useStore();
  const navigate = useNavigate();

  useEffect(() => {
    if (!selectedStore) {
      loadStores();
    } else {
      navigate('/');
    }
  }, [selectedStore]);

  useEffect(() => {
    let result = stores;
    const q = query.toLowerCase().trim();
    if (q) {
      result = result.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q) ||
          s.state.toLowerCase().includes(q)
      );
    }
    if (selectedCity !== 'all') {
      result = result.filter(
        (s) => s.city && s.city.trim().toLowerCase() === selectedCity.toLowerCase()
      );
    }
    setFiltered(result);
  }, [query, selectedCity, stores]);

  const loadStores = async () => {
    const { data, error } = await supabase
      .from('stores')
      .select('*')
      .eq('is_active', true)
      .order('name');
    if (error) {
      console.error('Error loading stores:', error);
    }
    setStores(data || []);
    setFiltered(data || []);
    setLoading(false);
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50/50 via-white to-white">
      <div className="mx-auto max-w-md px-4 py-6">
        {/* Quick Language Switcher Bar */}
        <div className="mb-6 flex justify-end">
          <LanguageSwitcher variant="pill" />
        </div>

        {/* Header */}
        <div className="text-center mb-8 animate-slide-up">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-700 shadow-lg shadow-emerald-200 mb-4">
            <span className="text-2xl font-extrabold text-white">F</span>
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900">
            {t('hero.title')}
          </h1>
          <p className="mt-2 text-sm text-gray-500 max-w-sm mx-auto">
            {t('hero.description')}
          </p>
        </div>

        {/* Search */}
        <div className="relative mb-4 animate-slide-up stagger-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
          <input
            type="text"
            placeholder={t('stores.searchPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="input-field pl-12 shadow-sm"
          />
        </div>

        {/* Active Highlighted Location Banner */}
        {selectedCity !== 'all' && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-emerald-50 to-teal-50 p-3 border border-emerald-200 text-emerald-950 shadow-xs animate-slide-up">
            <div className="flex items-center gap-2 text-xs font-bold min-w-0">
              <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-600 text-white shrink-0 shadow-xs">
                <MapPin className="h-4 w-4" />
              </div>
              <div className="truncate">
                <p className="text-[11px] font-semibold text-emerald-700 leading-none">Selected City / Location</p>
                <p className="text-xs font-extrabold text-emerald-950 truncate mt-0.5">
                  {selectedCity} <span className="font-medium text-emerald-700">({filtered.length} stores)</span>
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
            <div className="mb-4 space-y-1.5 animate-slide-up stagger-2">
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

        {/* Store count */}
        {filtered.length > 0 && (
          <p className="mb-3 text-xs font-medium text-gray-400 animate-fade-in">
            {filtered.length} store{filtered.length !== 1 ? 's' : ''} available
          </p>
        )}

        {/* Store list */}
        <div className="space-y-3">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-gray-400 animate-fade-in">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gray-100 mb-3">
                <MapPin className="h-8 w-8" />
              </div>
              <p className="text-sm">No stores found matching your search</p>
            </div>
          ) : (
            filtered.map((store, i) => (
              <div key={store.id} className={`animate-slide-up stagger-${Math.min(i + 1, 8)}`}>
                <StoreCard store={store} />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
