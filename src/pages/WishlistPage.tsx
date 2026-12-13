import { Link, useNavigate } from 'react-router-dom';
import { Heart, ArrowLeft, ShoppingCart } from 'lucide-react';
import { useWishlist } from '@/context/WishlistContext';
import { useStore } from '@/context/StoreContext';
import { supabase } from '@/lib/supabase';
import { useEffect, useState } from 'react';
import type { Product } from '@/lib/types';
import { ProductCard } from '@/components/ProductCard';
import { EmptyState, LoadingSpinner } from '@/components/Common';

export function WishlistPage() {
  const { wishlist } = useWishlist();
  const { selectedStore } = useStore();
  const navigate = useNavigate();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!selectedStore) {
      navigate('/stores');
      return;
    }
    if (wishlist.length === 0) {
      setProducts([]);
      setLoading(false);
      return;
    }
    loadWishlistProducts();
  }, [wishlist, selectedStore]);

  const loadWishlistProducts = async () => {
    if (!selectedStore) return;
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .in('id', wishlist)
      .eq('store_id', selectedStore.id)
      .eq('is_active', true);
    if (error) console.error('Error loading wishlist:', error);
    setProducts(data || []);
    setLoading(false);
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="mx-auto max-w-md px-4 py-6">
      <button
        onClick={() => navigate(-1)}
        className="mb-4 flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-gray-700"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

      <h1 className="text-xl font-extrabold text-gray-900 mb-4">
        My Wishlist ({products.length})
      </h1>

      {products.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="Your wishlist is empty"
          subtitle="Save products you love by tapping the heart icon"
          action={
            <Link to="/products" className="btn-primary">
              <ShoppingCart className="h-4 w-4" /> Start Shopping
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
    </div>
  );
}
