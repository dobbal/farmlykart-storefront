import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useStore } from '@/context/StoreContext';
import { LoadingSpinner, EmptyState } from '@/components/Common';
import { LayoutGrid, ChevronRight } from 'lucide-react';
import { getCategoryIcon, getCategoryColor } from '@/lib/categoryIcons';

interface CategoryInfo {
  name: string;
  count: number;
}

export function CategoriesPage() {
  const { selectedStore } = useStore();
  const navigate = useNavigate();
  const [categories, setCategories] = useState<CategoryInfo[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!selectedStore) {
      navigate('/stores');
      return;
    }
    loadCategories();
  }, [selectedStore]);

  const loadCategories = async () => {
    if (!selectedStore) return;
    const { data, error } = await supabase
      .from('products')
      .select('category')
      .eq('store_id', selectedStore.id)
      .eq('is_active', true);

    if (error) console.error('Error loading categories:', error);

    const counts = (data || []).reduce((acc: Record<string, number>, p: { category: string }) => {
      if (p.category) {
        acc[p.category] = (acc[p.category] || 0) + 1;
      }
      return acc;
    }, {} as Record<string, number>);

    const catList: CategoryInfo[] = Object.entries(counts)
      .map(([name, count]) => ({ name, count: Number(count) }))
      .sort((a, b) => a.name.localeCompare(b.name));

    setCategories(catList);
    setLoading(false);
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="mx-auto max-w-md px-4 py-5">
      <div className="mb-5 animate-fade-in">
        <h1 className="text-xl font-extrabold text-gray-900">Categories</h1>
        <p className="text-sm text-gray-400 mt-0.5">{categories.length} categories available</p>
      </div>

      {categories.length === 0 ? (
        <EmptyState icon={LayoutGrid} title="No categories yet" subtitle="Products will appear here once added" />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {categories.map((cat, i) => {
            const Icon = getCategoryIcon(cat.name);
            const color = getCategoryColor(cat.name);
            return (
              <button
                key={cat.name}
                onClick={() => navigate(`/products?category=${encodeURIComponent(cat.name)}`)}
                className={`card-hover group flex flex-col items-center gap-3 p-6 animate-slide-up stagger-${Math.min(i + 1, 8)}`}
              >
                <div className={`flex h-16 w-16 items-center justify-center rounded-2xl ${color} transition-transform duration-300 group-hover:scale-110 group-hover:rotate-3`}>
                  <Icon className="h-7 w-7" />
                </div>
                <div className="text-center">
                  <p className="font-bold text-gray-900">{cat.name}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{cat.count} items</p>
                </div>
                <ChevronRight className="h-4 w-4 text-gray-300 transition-all group-hover:text-emerald-500 group-hover:translate-x-1" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
