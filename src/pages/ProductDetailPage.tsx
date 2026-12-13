import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Heart, Minus, Plus, ShoppingCart, Check, ShieldCheck, Truck, Package, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import { formatCurrency } from '@/lib/format';
import { useStore } from '@/context/StoreContext';
import { useCart } from '@/context/CartContext';
import { useWishlist } from '@/context/WishlistContext';
import { useToast } from '@/context/ToastContext';
import { LoadingSpinner } from '@/components/Common';
import { ProductCard } from '@/components/ProductCard';
import { getCategoryIcon, getCategoryColor } from '@/lib/categoryIcons';
import { ShareSheet } from '@/components/ShareSheet';
import { getProductUrl, buildProductShareMessage } from '@/lib/share';

export function ProductDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { selectedStore } = useStore();
  const { addToCart, isInCart } = useCart();
  const { toggleWishlist, isWishlisted } = useWishlist();
  const { showToast } = useToast();

  const [product, setProduct] = useState<Product | null>(null);
  const [related, setRelated] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [quantity, setQuantity] = useState(1);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    if (!selectedStore) {
      navigate('/stores');
      return;
    }
    loadProduct();
  }, [id, selectedStore]);

  const loadProduct = async () => {
    if (!id) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) console.error('Error loading product:', error);
    setProduct(data);

    if (data && selectedStore) {
      const { data: relatedData } = await supabase
        .from('products')
        .select('*')
        .eq('store_id', selectedStore.id)
        .eq('is_active', true)
        .eq('category', data.category)
        .neq('id', id)
        .limit(4);
      setRelated(relatedData || []);
    }
    setLoading(false);
  };

  if (loading) return <LoadingSpinner />;

  if (!product) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center animate-fade-in">
        <p className="text-gray-500">{t('productDetail.notFound', 'Product not found')}</p>
        <Link to="/products" className="mt-4 inline-block text-emerald-600 font-semibold">
          {t('productDetail.backToProducts', 'Back to products')}
        </Link>
      </div>
    );
  }

  const inCart = isInCart(product.id);
  const wishlisted = isWishlisted(product.id);
  const outOfStock = product.stock <= 0;
  const discount =
    product.mrp > product.price
      ? Math.round(((product.mrp - product.price) / product.mrp) * 100)
      : 0;

  const CatIcon = getCategoryIcon(product.category);
  const catColor = getCategoryColor(product.category);

  return (
    <div className="mx-auto max-w-md px-4 py-5">
      <button
        onClick={() => navigate(-1)}
        className="mb-4 flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-gray-700 animate-fade-in"
      >
        <ArrowLeft className="h-4 w-4" /> {t('productDetail.back', 'Back')}
      </button>

      <div className="space-y-6 animate-slide-up">
        {/* Image */}
        <div className="relative overflow-hidden rounded-3xl bg-gray-50 aspect-square">
          {product.image_url ? (
            <img
              src={product.image_url}
              alt={product.name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100">
              <span className="text-6xl font-bold text-gray-200">{product.name[0]}</span>
            </div>
          )}
          {discount > 0 && (
            <span className="absolute left-3 top-3 rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-bold text-white shadow-md">
              {discount}% OFF
            </span>
          )}
          <button
            onClick={() => toggleWishlist(product.id)}
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 shadow-sm backdrop-blur-sm transition-all duration-200 hover:scale-110 active:scale-95"
          >
            <Heart
              className={`h-5 w-5 transition-all duration-200 ${
                wishlisted ? 'fill-rose-500 text-rose-500 scale-110' : 'text-gray-500'
              }`}
            />
          </button>
        </div>

        {/* Details */}
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${catColor}`}>
              {(() => { const I = CatIcon; return <I className="h-4 w-4" />; })()}
            </span>
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-600">
              {product.category}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-extrabold text-gray-900 leading-tight">{product.name}</h1>
          <p className="mt-1 text-sm text-gray-400">
            {t('productDetail.soldPer', { unit: product.unit, defaultValue: `Sold per ${product.unit}` })}
          </p>

          <div className="mt-4 flex items-end gap-2">
            <span className="text-3xl font-extrabold text-gray-900">
              {formatCurrency(product.price)}
            </span>
            {product.mrp > product.price && (
              <span className="text-lg text-gray-400 line-through mb-1">
                {formatCurrency(product.mrp)}
              </span>
            )}
          </div>

          <div className="mt-2">
            {outOfStock ? (
              <span className="badge bg-rose-50 text-rose-600 border-rose-200">
                {t('product.outOfStock', 'Out of Stock')}
              </span>
            ) : product.stock <= 10 ? (
              <span className="badge bg-amber-50 text-amber-600 border-amber-200">
                {t('productDetail.onlyLeft', { count: product.stock, defaultValue: `Only ${product.stock} left` })}
              </span>
            ) : (
              <span className="badge bg-emerald-50 text-emerald-600 border-emerald-200">
                {t('product.inStock', 'In Stock')}
              </span>
            )}
          </div>

          {product.description && (
            <p className="mt-4 text-sm leading-relaxed text-gray-600">
              {product.description}
            </p>
          )}

          {/* Quantity selector */}
          {!outOfStock && (
            <div className="mt-6">
              <label className="text-sm font-semibold text-gray-700">
                {t('productDetail.quantity', 'Quantity')}
              </label>
              <div className="mt-2 flex items-center gap-3">
                <button
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 text-gray-600 transition-all duration-200 hover:bg-gray-50 active:scale-90"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-12 text-center text-lg font-bold text-gray-900">
                  {quantity}
                </span>
                <button
                  onClick={() => setQuantity((q) => Math.min(product.stock, q + 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 text-gray-600 transition-all duration-200 hover:bg-gray-50 active:scale-90"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="mt-6 flex gap-3">
            <button
              onClick={() => {
                if (outOfStock) return;
                addToCart(product, quantity);
                showToast(`${product.name} ${t('product.added', 'added to cart')}`);
              }}
              disabled={outOfStock}
              className={`flex-1 ${inCart ? 'btn-secondary' : 'btn-primary'} ${outOfStock ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              {inCart ? (
                <>
                  <Check className="h-4 w-4" /> {t('product.added', 'Added to Cart')}
                </>
              ) : (
                <>
                  <ShoppingCart className="h-4 w-4" /> {t('product.addToCart', 'Add to Cart')}
                </>
              )}
            </button>
            {!outOfStock && (
              <button
                onClick={() => {
                  addToCart(product, quantity);
                  navigate('/cart');
                }}
                className="btn-accent flex-1"
              >
                {t('productDetail.buyNow', 'Buy Now')}
              </button>
            )}
          </div>

          {/* Share button */}
          <button
            onClick={() => setShareOpen(true)}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-600 transition-all hover:bg-gray-50 active:scale-[0.98]"
          >
            <Share2 className="h-4 w-4" /> {t('productDetail.shareProduct', 'Share this product')}
          </button>

          {/* Trust badges */}
          <div className="mt-6 grid grid-cols-3 gap-2 border-t border-gray-100 pt-4">
            <div className="flex flex-col items-center gap-1 text-center">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <span className="text-[10px] text-gray-500">{t('productDetail.upiSecure', 'UPI Secure')}</span>
            </div>
            <div className="flex flex-col items-center gap-1 text-center">
              <Truck className="h-5 w-5 text-emerald-600" />
              <span className="text-[10px] text-gray-500">{t('productDetail.fastDelivery', 'Fast Delivery')}</span>
            </div>
            <div className="flex flex-col items-center gap-1 text-center">
              <Package className="h-5 w-5 text-emerald-600" />
              <span className="text-[10px] text-gray-500">{t('productDetail.farmerDirect', 'Farmer Direct')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Related products */}
      {related.length > 0 && (
        <div className="mt-10 animate-slide-up">
          <h2 className="section-title mb-3">{t('productDetail.youMayAlsoLike', 'You may also like')}</h2>
          <div className="grid grid-cols-2 gap-3">
            {related.map((p, i) => (
              <div key={p.id} className={`animate-slide-up stagger-${Math.min(i + 1, 4)}`}>
                <ProductCard product={p} />
              </div>
            ))}
          </div>
        </div>
      )}

      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={product.name}
        message={buildProductShareMessage(product.name, product.price, product.unit, selectedStore?.name || 'FarmlyKart')}
        url={getProductUrl(product.id)}
      />
    </div>
  );
}
