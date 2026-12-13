import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import { useStore } from '@/context/StoreContext';
import { ProductCard } from '@/components/ProductCard';
import { EmptyState } from '@/components/Common';

export function SearchPage() {
  const { selectedStore } = useStore();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [searched, setSearched] = useState(false);

  const handleSearch = async (value: string) => {
    setQuery(value);
    if (!selectedStore || !value.trim()) {
      setResults([]);
      setSearched(false);
      return;
    }
    setSearched(true);
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('store_id', selectedStore.id)
      .eq('is_active', true)
      .ilike('name', `%${value}%`);

    if (error) console.error('Search error:', error);
    setResults(data || []);
  };

  useEffect(() => {
    if (!selectedStore) {
      navigate('/stores', { replace: true });
    }
  }, [selectedStore, navigate]);

  if (!selectedStore) {
    return null;
  }

  return (
    <div className="mx-auto max-w-md px-4 py-5">
      <div className="relative mb-5 animate-slide-up">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
        <input
          type="text"
          placeholder="Search products..."
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          autoFocus
          className="input-field pl-12 pr-12 shadow-sm"
        />
        {query && (
          <button
            onClick={() => handleSearch('')}
            className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 transition-colors hover:text-gray-600"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {searched && results.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No products found"
          subtitle={`No results for "${query}"`}
        />
      ) : results.length > 0 ? (
        <>
          <p className="mb-4 text-sm text-gray-400 animate-fade-in">
            {results.length} results for "{query}"
          </p>
          <div className="grid grid-cols-2 gap-3">
            {results.map((p, i) => (
              <div key={p.id} className={`animate-slide-up stagger-${Math.min(i % 8 + 1, 8)}`}>
                <ProductCard product={p} />
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center py-20 animate-fade-in">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gray-100 mb-4">
            <Search className="h-8 w-8 text-gray-300" />
          </div>
          <p className="text-sm text-gray-400">
            Search for groceries, vegetables, fruits and more
          </p>
        </div>
      )}
    </div>
  );
}
