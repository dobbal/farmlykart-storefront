import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShoppingCart, Heart, Search, Store as StoreIcon, ChevronDown, Truck, MapPin } from 'lucide-react';
import { useStore } from '@/context/StoreContext';
import { useCart } from '@/context/CartContext';
import { useWishlist } from '@/context/WishlistContext';
import { getWebsiteLogo } from '@/lib/branding';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';

export function Navbar() {
  const { t } = useTranslation();
  const { selectedStore, setSelectedStore } = useStore();
  const { totalItems } = useCart();
  const { wishlist } = useWishlist();
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string>(getWebsiteLogo());

  const handleLogoClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (selectedStore?.city) {
      sessionStorage.setItem('farmlykart_highlight_city', selectedStore.city);
    }
    setSelectedStore(null);
    navigate('/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onLogoUpdated = (e: any) => {
      if (e.detail?.logoUrl) setLogoUrl(e.detail.logoUrl);
    };
    window.addEventListener('farmlykart_website_logo_updated', onLogoUpdated);
    return () => window.removeEventListener('farmlykart_website_logo_updated', onLogoUpdated);
  }, []);

  return (
    <header
      className={`sticky top-0 z-40 transition-all duration-300 ${
        scrolled
          ? 'bg-white/90 backdrop-blur-lg shadow-sm border-b border-gray-100'
          : 'bg-white border-b border-gray-100'
      }`}
    >
      <div className="mx-auto max-w-md px-4">
        <div className="flex h-16 items-center justify-between gap-3">
          <button
            onClick={handleLogoClick}
            className="flex items-center gap-2.5 shrink-0 group text-left cursor-pointer transition-transform duration-200 active:scale-98"
            aria-label="FarmlyKart Home - Return to Store List"
            title="Click to view all stores & locations"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 overflow-hidden shadow-xs transition-transform duration-200 group-hover:scale-105 group-active:scale-95">
              <img
                src={logoUrl}
                alt="FarmlyKart Logo"
                width="36"
                height="36"
                decoding="async"
                className="h-full w-full object-cover"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />

            </div>
            <div className="flex flex-col">
              <span className="text-lg font-extrabold text-gray-900 leading-none">
                Farmly<span className="text-emerald-600">Kart</span>
              </span>
              <span className="text-[10px] font-semibold text-emerald-700 flex items-center gap-0.5 mt-0.5">
                <MapPin className="h-2.5 w-2.5 text-emerald-600 shrink-0" />
                <span className="truncate max-w-[125px]">{selectedStore ? selectedStore.city : 'Stores & Locations'}</span>
              </span>
            </div>
          </button>



          <div className="flex items-center gap-1.5">
            <LanguageSwitcher variant="navbar" />

            {selectedStore && (
              <Link
                to="/search"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-gray-600 transition-all duration-200 hover:bg-gray-100 hover:scale-105 active:scale-95"
                aria-label={t('nav.search')}
              >
                <Search className="h-5 w-5" />
              </Link>
            )}
            <Link
              to="/wishlist"
              className="relative hidden sm:flex h-9 w-9 items-center justify-center rounded-xl text-gray-600 transition-all duration-200 hover:bg-gray-100 hover:scale-105 active:scale-95"
              aria-label={t('nav.saved')}
            >
              <Heart className="h-4.5 w-4.5" />
              {wishlist.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white animate-scale-in">
                  {wishlist.length}
                </span>
              )}
            </Link>
            <Link
              to="/track"
              className="relative hidden sm:flex h-9 w-9 items-center justify-center rounded-xl text-gray-600 transition-all duration-200 hover:bg-gray-100 hover:scale-105 active:scale-95"
              aria-label={t('nav.track')}
              title={t('nav.track')}
            >
              <Truck className="h-4.5 w-4.5" />
            </Link>
            <Link
              to="/cart"
              className="relative flex h-10 w-10 items-center justify-center rounded-xl text-gray-600 transition-all duration-200 hover:bg-gray-100 hover:scale-105 active:scale-95"
              aria-label={t('nav.cart')}
            >
              <ShoppingCart className="h-5 w-5" />
              {totalItems > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white animate-scale-in">
                  {totalItems}
                </span>
              )}
            </Link>
          </div>
        </div>

        {selectedStore && (
          <button
            onClick={() => {
              setSelectedStore(null);
              navigate('/');
            }}
            className="flex w-full items-center gap-2 px-1 pb-2 text-sm font-medium text-emerald-700 hover:text-emerald-800 transition-colors"
            title="Change cooperative store"
          >
            <StoreIcon className="h-4 w-4 shrink-0 text-emerald-600" />
            <span className="truncate font-semibold text-xs sm:text-sm">{selectedStore.name}</span>
            <span className="text-[11px] font-medium text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full ml-auto flex items-center gap-1 shrink-0">
              {t('nav.changeStore')} <ChevronDown className="h-3 w-3" />
            </span>
          </button>
        )}
      </div>
    </header>
  );
}
