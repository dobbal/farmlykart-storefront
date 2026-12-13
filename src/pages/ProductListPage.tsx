import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, Package } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import { useStore } from '@/context/StoreContext';
import { ProductCard } from '@/components/ProductCard';
import { LoadingSpinner, EmptyState } from '@/components/Common';
import { getCategoryIcon, getCategoryColor } from '@/lib/categoryIcons';

export function ProductListPage() {
  const { selectedStore } = useStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const category = searchParams.get('category') || '';
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState('name');

  useEffect(() => {
    if (!selectedStore) return;
    loadProducts();
  }, [selectedStore, category]);

  const loadProducts = async () => {
    if (!selectedStore) return;
    setLoading(true);
    let query = supabase
      .from('products')
      .select('*')
      .eq('store_id', selectedStore.id)
      .eq('is_active', true);

    if (category) {
      query = query.eq('category', category);
    }

    const { data, error } = await query;
    if (error) console.error('Error loading products:', error);

    let sorted: Product[] = [...(data || [])];
    if (sortBy === 'price_low') sorted = sorted.sort((a: Product, b: Product) => a.price - b.price);
    else if (sortBy === 'price_high') sorted = sorted.sort((a: Product, b: Product) => b.price - a.price);
    else if (sortBy === 'name') sorted = sorted.sort((a: Product, b: Product) => a.name.localeCompare(b.name));

    setProducts(sorted);

    if (!category) {
      const { data: allProducts } = await supabase
        .from('products')
        .select('category')
        .eq('store_id', selectedStore.id)
        .eq('is_active', true);
      const cats: string[] = Array.from(new Set((allProducts || []).map((p: { category: string }) => p.category))).filter(Boolean);
      setCategories(cats);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (products.length > 0) {
      loadProducts();
    }
  }, [sortBy]);

  if (loading) return <LoadingSpinner />;

  const activeCatIcon = category ? getCategoryIcon(category) : null;
  const activeCatColor = category ? getCategoryColor(category) : '';

  return (
    <div className="mx-auto max-w-md px-4 py-5">
      {/* Header */}
      <div className="mb-5 animate-fade-in">
        {category && activeCatIcon ? (
          <div className="flex items-center gap-3">
            <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${activeCatColor}`}>
              {(() => {
                const Icon = activeCatIcon;
                return <Icon className="h-6 w-6" />;
              })()}
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-gray-900">{category}</h1>
              <p className="text-sm text-gray-400 mt-0.5">{products.length} items available</p>
            </div>
          </div>
        ) : (
          <>
            <h1 className="text-xl font-extrabold text-gray-900">All Products</h1>
            <p className="text-sm text-gray-400 mt-0.5">{products.length} items available</p>
          </>
        )}
      </div>

      {/* Category chips with icons */}
      {!category && categories.length > 0 && (
        <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-3 mb-4 -mx-1 px-1 animate-slide-up">
          {categories.map((cat) => {
            const Icon = getCategoryIcon(cat);
            const color = getCategoryColor(cat);
            return (
              <button
                key={cat}
                onClick={() => setSearchParams({ category: cat })}
                className="chip shrink-0 border border-gray-200 bg-white text-gray-600 hover:border-emerald-300 hover:text-emerald-600 hover:shadow-sm active:scale-95"
              >
                <span className={`flex h-5 w-5 items-center justify-center rounded-lg ${color}`}>
                  {(() => {
                    const I = Icon;
                    return <I className="h-3.5 w-3.5" />;
                  })()}
                </span>
                {cat}
              </button>
            );
          })}
        </div>
      )}

      {/* Sort dropdown */}
      <div className="mb-4 flex items-center gap-2 animate-fade-in stagger-1">
        <SlidersHorizontal className="h-4 w-4 text-gray-400" />
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 outline-none transition-all focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
        >
          <option value="name">Sort: Name</option>
          <option value="price_low">Price: Low to High</option>
          <option value="price_high">Price: High to Low</option>
        </select>
      </div>

      {products.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No products found"
          subtitle="Try a different category or check back later"
        />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {products.map((product, i) => (
            <div key={product.id} className={`animate-slide-up stagger-${Math.min(i % 8 + 1, 8)}`}>
              <ProductCard product={product} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
