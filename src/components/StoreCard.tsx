import { useState } from 'react';
import { ChevronRight, MapPin, Phone, Truck, Star, Share2, MessageCircle, Clock, Factory } from 'lucide-react';
import type { Store } from '@/lib/types';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/format';
import { getStoreUrl, buildStoreShareMessage, shareOnWhatsApp, getGoogleMapsUrl } from '@/lib/share';
import { ShareSheet } from '@/components/ShareSheet';

function getTodayKey(): string {
  const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return days[new Date().getDay()];
}

export function StoreCard({
  store,
  isSelected = false,
  onSelect,
}: {
  store: Store;
  isSelected?: boolean;
  onSelect?: () => void;
}) {
  const { setSelectedStore } = useStore();
  const [shareOpen, setShareOpen] = useState(false);

  const todayKey = getTodayKey();
  const todayHours = store.business_hours?.[todayKey];
  const isOpenToday = todayHours && todayHours.toLowerCase() !== 'closed';

  const storeUrl = getStoreUrl(store.name);
  const shareMessage = buildStoreShareMessage(store.name, store.description);

  const handleShare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setShareOpen(true);
  };

  const handleCardClick = () => {
    setSelectedStore(store);
    if (onSelect) onSelect();
  };

  const handleWhatsApp = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const waNumber = store.whatsapp_number || store.phone;
    if (waNumber) {
      const cleanNumber = waNumber.replace(/[^0-9]/g, '');
      const text = encodeURIComponent(`Hi ${store.name}, I have a question about your products on FarmlyKart.`);
      window.open(`https://wa.me/${cleanNumber}?text=${text}`, '_blank', 'noopener,noreferrer');
    } else {
      shareOnWhatsApp(shareMessage, storeUrl);
    }
  };

  return (
    <>
      <div
        className={`card-hover group overflow-hidden cursor-pointer relative transition-all ${isSelected
          ? 'ring-2 ring-emerald-600 border-emerald-400 bg-emerald-50/20'
          : 'hover:border-emerald-200'
          }`}
        onClick={handleCardClick}
      >
        {isSelected && (
          <div className="absolute top-2 left-2 z-20 flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow-md">
            <span>Currently Selected</span>
          </div>
        )}
        {/* Cover image / banner */}
        <div className="relative h-24 overflow-hidden bg-gradient-to-br from-emerald-500 to-teal-600">
          {store.banner_url ? (
            <img
              src={`${store.banner_url}?v=1`}
              alt={store.name}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/10" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent" />
          <button
            onClick={handleShare}
            className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 shadow-sm backdrop-blur-sm transition-all hover:scale-110 active:scale-95"
            aria-label="Share store"
          >
            <Share2 className="h-4 w-4 text-gray-700" />
          </button>
          {/* Location Badge on Banner */}
          <div className="absolute left-2 top-2 z-10 flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-0.5 backdrop-blur-sm shadow-xs border border-white/60">
            <MapPin className="h-3 w-3 text-emerald-600 shrink-0" />
            <span className="text-[11px] font-extrabold text-emerald-950">{store.city || 'Local Society'}</span>
          </div>

          {store.rating > 0 && (
            <div className="absolute right-11 top-2 flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 backdrop-blur-sm">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
              <span className="text-xs font-bold text-gray-800">{store.rating.toFixed(1)}</span>
            </div>
          )}
        </div>

        <div className="p-4">
          <div className="flex items-start gap-3">
            {/* Logo */}
            <div className="-mt-10 flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-3 border-white bg-gradient-to-br from-emerald-50 to-emerald-100 text-2xl font-bold text-emerald-600 shadow-md transition-transform duration-300 group-hover:scale-105">
              {store.logo_url ? (
                <img
                  src={`${store.logo_url}?v=1`}
                  alt={store.name}
                  className="h-full w-full rounded-2xl object-cover"
                />
              ) : (
                store.name[0]
              )}
            </div>

            <div className="flex-1 min-w-0 pt-1">              <h3 className="font-extrabold text-gray-900 truncate transition-colors group-hover:text-emerald-700">
              {store.name}
            </h3>

              {/* Highlighted City & Location Badge */}
              <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-800 border border-emerald-200">
                  <MapPin className="h-3 w-3 text-emerald-600 shrink-0" />
                  <span>{store.city || 'Local Society'}</span>
                  {store.state && <span className="text-emerald-700/80 font-medium">· {store.state}</span>}
                </span>
                {store.pincode && (
                  <span className="text-[11px] font-semibold text-gray-500">
                    PIN: {store.pincode}
                  </span>
                )}
              </div>

              <p className="mt-1 text-xs text-gray-400 line-clamp-2">{store.description}</p>
            </div>
          </div>

          {/* Highlighted Address and Map Bar */}
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-gray-50 p-2 border border-gray-100 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span className="truncate text-gray-700 font-medium">
                {store.address ? `${store.address}, ` : ''}<strong className="text-gray-900 font-bold">{store.city}</strong>{store.state ? `, ${store.state}` : ''}
              </span>
            </div>
            <a
              href={getGoogleMapsUrl(store.address, store.city, store.state, store.pincode)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => { e.stopPropagation(); }}
              className="shrink-0 flex items-center gap-0.5 rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-700 border border-gray-200 hover:border-emerald-300 shadow-2xs hover:bg-emerald-50 transition-colors"
              title="Open location in Google Maps"
            >
              <span>Map</span> &rarr;
            </a>
          </div>

          {todayHours && (
            <div className="mt-2 flex items-center gap-1.5 text-xs text-gray-500">
              <Clock className="h-3.5 w-3.5 text-gray-400 shrink-0" />
              <span className={isOpenToday ? 'text-emerald-600 font-medium' : 'text-rose-500 font-medium'}>
                {isOpenToday ? 'Open today' : 'Closed today'}: {todayHours}
              </span>
            </div>
          )}

          {/* Badges */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {store.is_delivery_enabled && (
              <span className="badge bg-emerald-50 text-emerald-600 border-emerald-200">
                <Truck className="h-2.5 w-2.5" /> Direct Farm Delivery
              </span>
            )}
            {store.has_processing_units && (
              <span className="badge bg-amber-50 text-amber-600 border-amber-200">
                <Factory className="h-2.5 w-2.5" /> Processing Unit
              </span>
            )}
            {store.bulk_sale_enabled && (
              <span className="badge bg-orange-50 text-orange-600 border-orange-200">
                Bulk Sales
              </span>
            )}
            {store.delivery_radius_km > 0 && (
              <span className="badge bg-amber-50 text-amber-600 border-amber-200">
                <MapPin className="h-2.5 w-2.5" /> {store.delivery_radius_km}km
              </span>
            )}
            {store.min_order_value > 0 && (
              <span className="text-[10px] text-gray-400">Min: {formatCurrency(store.min_order_value)}</span>
            )}
          </div>

          {/* Action buttons */}
          <div className="mt-3 flex items-center gap-2">
            <button
              onClick={(e) => { e.stopPropagation(); e.preventDefault(); setSelectedStore(store); }}
              className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white transition-all hover:bg-emerald-700 active:scale-95"
            >
              Visit Store
            </button>
            {(store.whatsapp_number || store.phone) && (
              <button
                onClick={handleWhatsApp}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#25D366] text-white transition-all hover:scale-105 active:scale-95"
                aria-label="WhatsApp"
              >
                <MessageCircle className="h-5 w-5" />
              </button>
            )}
            {store.phone && (
              <a
                href={`tel:${store.phone}`}
                onClick={(e) => e.stopPropagation()}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 transition-all hover:scale-105 active:scale-95"
                aria-label="Call"
              >
                <Phone className="h-5 w-5" />
              </a>
            )}
            <ChevronRight className="h-5 w-5 text-gray-300 transition-all duration-200 group-hover:translate-x-1 group-hover:text-emerald-500" />
          </div>
        </div>
      </div>

      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={store.name}
        message={shareMessage}
        url={storeUrl}
      />
    </>
  );
}
