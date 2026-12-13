import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Home, Heart, ShoppingCart, Truck, LayoutGrid } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useWishlist } from '@/context/WishlistContext';
import { useStore } from '@/context/StoreContext';

export function BottomNav() {
  const { t } = useTranslation();
  const location = useLocation();
  const { totalItems } = useCart();
  const { wishlist } = useWishlist();
  const { selectedStore } = useStore();

  const isActive = (path: string) => {
    if (path === '/' && location.pathname === '/') return true;
    if (path !== '/' && location.pathname.startsWith(path)) return true;
    return false;
  };

  const items = [
    { path: '/', label: t('nav.home'), icon: Home },
    { path: '/categories', label: t('nav.categories'), icon: LayoutGrid },
    { path: '/wishlist', label: t('nav.saved'), icon: Heart, badge: wishlist.length },
    { path: '/cart', label: t('nav.cart'), icon: ShoppingCart, badge: totalItems },
    { path: '/track', label: t('nav.track'), icon: Truck },
  ];

  return (
    <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md z-40 border-t border-gray-200/80 bg-white/95 backdrop-blur-lg md:border-x md:border-gray-200/80 shadow-lg">
      <div className="flex w-full items-center justify-around px-2 py-1.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.path);
          const disabled = !selectedStore && item.path !== '/' && item.path !== '/track';
          return (
            <Link
              key={item.path}
              to={disabled ? '/stores' : item.path}
              className={`relative flex flex-col items-center gap-0.5 rounded-lg px-3 py-1.5 transition-all duration-200 ${
                active ? 'text-emerald-600' : 'text-gray-400'
              } ${disabled ? 'opacity-40' : 'active:scale-95'}`}
            >
              <Icon className={`h-5 w-5 transition-transform duration-200 ${active ? 'scale-110' : ''}`} />
              <span className="text-[10px] font-medium">{item.label}</span>
              {active && (
                <span className="absolute -top-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-emerald-600" />
              )}
              {item.badge !== undefined && item.badge > 0 && (
                <span className="absolute top-0 right-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[9px] font-bold text-white animate-scale-in">
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
