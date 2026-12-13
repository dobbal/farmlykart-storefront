import { memo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Heart, Plus, Check } from 'lucide-react';
import type { Product } from '@/lib/types';
import { formatCurrency } from '@/lib/format';
import { useCart } from '@/context/CartContext';
import { useWishlist } from '@/context/WishlistContext';
import { useToast } from '@/context/ToastContext';

export const ProductCard = memo(function ProductCard({ product }: { product: Product }) {

  const { t } = useTranslation();
  const { addToCart, isInCart } = useCart();
  const { toggleWishlist, isWishlisted } = useWishlist();
  const { showToast } = useToast();

  const inCart = isInCart(product.id);
  const wishlisted = isWishlisted(product.id);
  const outOfStock = product.stock <= 0;
  const discount = product.mrp > product.price
    ? Math.round(((product.mrp - product.price) / product.mrp) * 100)
    : 0;

  return (
    <div className="group card-hover h-full flex flex-col justify-between overflow-hidden bg-white rounded-2xl border border-gray-100 shadow-2xs">
      <div className="relative aspect-square w-full shrink-0 overflow-hidden bg-gray-50">
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
          />

        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100">
            <span className="text-3xl font-bold text-gray-300 transition-transform duration-300 group-hover:scale-110">
              {product.name[0]}
            </span>
          </div>
        )}

        {/* Gradient overlay on hover */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />

        {outOfStock && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[2px]">
            <span className="rounded-full bg-white px-3 py-1 text-[11px] font-bold text-gray-700 shadow-lg">
              {t('product.outOfStock')}
            </span>
          </div>
        )}
        {discount > 0 && !outOfStock && (
          <span className="absolute left-2 top-2 rounded-lg bg-rose-500 px-1.5 py-0.5 text-[9px] font-black text-white shadow-xs">
            {discount}% OFF
          </span>
        )}
        <button
          onClick={() => toggleWishlist(product.id)}
          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 shadow-2xs backdrop-blur-sm transition-all duration-200 hover:scale-110 hover:bg-white active:scale-95"
          aria-label={t('nav.saved')}
        >
          <Heart
            className={`h-3.5 w-3.5 transition-all duration-200 ${
              wishlisted ? 'fill-rose-500 text-rose-500 scale-110' : 'text-gray-500'
            }`}
          />
        </button>
      </div>

      <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between">
        <div>
          <Link to={`/product/${product.id}`} className="block h-9 overflow-hidden">
            <h3 className="line-clamp-2 text-xs sm:text-sm font-bold text-gray-900 leading-snug transition-colors group-hover:text-emerald-700">
              {product.name}
            </h3>
          </Link>
          <p className="mt-0.5 text-[11px] text-gray-400 truncate">{product.unit}</p>
        </div>

        <div className="mt-2.5 flex items-end justify-between pt-1 border-t border-gray-50">
          <div className="flex flex-col">
            <span className="text-sm sm:text-base font-black text-gray-900">
              {formatCurrency(product.price)}
            </span>
            {product.mrp > product.price && (
              <span className="text-[10px] text-gray-400 line-through">
                {formatCurrency(product.mrp)}
              </span>
            )}
          </div>
          <button
            onClick={() => {
              if (outOfStock) return;
              addToCart(product);
              showToast(`${product.name} - ${t('product.added')}`);
            }}
            disabled={outOfStock}
            className={`flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl transition-all duration-200 active:scale-90 ${
              inCart
                ? 'bg-emerald-600 text-white shadow-xs hover:bg-emerald-700'
                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:scale-105'
            } ${outOfStock ? 'opacity-40 cursor-not-allowed' : ''}`}
            aria-label={t('product.addToCart')}
          >
            {inCart ? <Check className="h-4 w-4 stroke-[2.5]" /> : <Plus className="h-4 w-4 stroke-[2.5]" />}
          </button>
        </div>
      </div>
    </div>
  );
});

