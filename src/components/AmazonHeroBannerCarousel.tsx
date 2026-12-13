import { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ChevronLeft, ChevronRight, ArrowRight,
  Copy, Check, ShoppingBag, Flame
} from 'lucide-react';
import type { StoreBanner } from '@/lib/types';
import { useToast } from '@/context/ToastContext';
import {
  getActiveHeroSlides,
  isHeroSlidesEnabled,
  isHeroSlidesHydrated,
  fetchHeroSlidesConfigFromServer,
  HERO_SLIDES_EVENT,
  type HeroSlide,
} from '@/lib/heroSlides';

export interface OfferSlide {
  id: string;
  badge: string;
  badgeType?: 'deal' | 'festive' | 'harvest' | 'special';
  discountText: string;
  title: string;
  subtitle: string;
  couponCode?: string;
  imageUrl: string;
  targetUrl: string;
  bgColor?: string;
  gradient?: string;
}

interface AmazonHeroBannerCarouselProps {
  banners?: StoreBanner[];
  storeName?: string;
  className?: string;
}

export function AmazonHeroBannerCarousel({
  banners = [],
  storeName,
  className = '',
}: AmazonHeroBannerCarouselProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState<boolean>(() => isHeroSlidesHydrated());
  const [isEnabled, setIsEnabled] = useState<boolean>(() => (isHeroSlidesHydrated() ? isHeroSlidesEnabled() : false));
  const [adminSlides, setAdminSlides] = useState<HeroSlide[]>(() => (isHeroSlidesHydrated() ? getActiveHeroSlides() : []));
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Synchronize with global server/Supabase admin toggle in real-time
  useEffect(() => {
    let active = true;
    fetchHeroSlidesConfigFromServer().then(() => {
      if (!active) return;
      setHydrated(true);
      setIsEnabled(isHeroSlidesEnabled());
      setAdminSlides(getActiveHeroSlides());
    });

    const handleUpdate = () => {
      setHydrated(true);
      setIsEnabled(isHeroSlidesEnabled());
      setAdminSlides(getActiveHeroSlides());
    };

    window.addEventListener(HERO_SLIDES_EVENT, handleUpdate);
    return () => {
      active = false;
      window.removeEventListener(HERO_SLIDES_EVENT, handleUpdate);
    };
  }, []);

  // Compute slides merging store banners with admin-customized active hero slides
  const slides: OfferSlide[] = useMemo(() => {
    if (!hydrated || !isEnabled) return [];

    const customStoreSlides: OfferSlide[] = banners
      .filter((b) => b.is_active)
      .map((b) => ({
        id: b.id,
        badge: b.is_festive ? (b.badge || '🎉 FESTIVE SPECIAL') : (b.badge || '🌾 STORE OFFER'),
        badgeType: b.is_festive ? 'festive' : 'deal',
        discountText: b.discount_text || (b.is_festive ? 'SPECIAL OFFER' : 'DEAL'),
        title: b.title,
        subtitle: b.subtitle || (storeName ? `Exclusive fresh offer at ${storeName}` : 'Fresh direct from farmer cooperative'),
        couponCode: b.coupon_code,
        imageUrl: b.image_url || (adminSlides[0]?.imageUrl || 'https://images.unsplash.com/photo-1471193945509-9ad0617afabf?auto=format&fit=crop&w=700&q=80'),
        targetUrl: b.product_id ? `/product/${b.product_id}` : '/products',
        bgColor: b.bg_color,
        gradient: b.is_festive ? 'from-amber-600 via-orange-700 to-rose-800' : 'from-emerald-700 via-teal-800 to-slate-900',
      }));

    const platformSlides: OfferSlide[] = adminSlides.map((s) => ({
      id: s.id,
      badge: s.badge,
      badgeType: s.badgeType,
      discountText: s.discountText,
      title: s.title,
      subtitle: s.subtitle,
      couponCode: s.couponCode,
      imageUrl: s.imageUrl,
      targetUrl: s.targetUrl,
      gradient: s.gradient,
      bgColor: s.bgColor,
    }));

    if (customStoreSlides.length > 0) {
      if (customStoreSlides.length < 3 && platformSlides.length > 0) {
        return [...customStoreSlides, ...platformSlides.slice(0, 3 - customStoreSlides.length)];
      }
      return customStoreSlides;
    }

    return platformSlides;
  }, [hydrated, isEnabled, banners, storeName, adminSlides]);

  // Auto-advance slides every 4.5 seconds
  useEffect(() => {
    if (!isEnabled || slides.length <= 1 || isPaused) return;

    timerRef.current = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % slides.length);
    }, 4500);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isEnabled, slides.length, isPaused]);

  // Reset index if slides shrink
  useEffect(() => {
    if (currentIndex >= slides.length) {
      setCurrentIndex(0);
    }
  }, [slides.length, currentIndex]);

  const handlePrev = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCurrentIndex((prev) => (prev === 0 ? slides.length - 1 : prev - 1));
  };

  const handleNext = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCurrentIndex((prev) => (prev + 1) % slides.length);
  };

  const handleCopyCode = (e: React.MouseEvent, code: string) => {
    e.preventDefault();
    e.stopPropagation();
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    showToast(`Copied code: ${code}!`);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  // If not yet hydrated from server, disabled by admin, or no slides exist, stay hidden
  if (!hydrated || !isEnabled || slides.length === 0) {
    return null;
  }

  const currentSlide = slides[currentIndex] || slides[0];

  return (
    <div
      className={`relative w-full overflow-hidden rounded-3xl shadow-lg group select-none ${className}`}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={() => setIsPaused(true)}
      onTouchEnd={() => setIsPaused(false)}
    >
      {/* Active Slide Presentation */}
      <div
        className={`relative flex flex-col sm:flex-row items-center justify-between min-h-[220px] sm:min-h-[200px] p-5 sm:p-6 text-white transition-all duration-500 bg-gradient-to-br ${
          currentSlide.gradient || 'from-emerald-700 via-teal-800 to-gray-900'
        }`}
        style={currentSlide.bgColor && !currentSlide.gradient ? { backgroundColor: currentSlide.bgColor } : undefined}
      >
        {/* Amazon-style Ambient Lighting */}
        <div className="absolute -right-12 -top-12 h-44 w-44 rounded-full bg-white/10 blur-2xl pointer-events-none" />
        <div className="absolute left-1/3 -bottom-10 h-36 w-36 rounded-full bg-black/20 blur-xl pointer-events-none" />

        {/* Left Column: Offer Copy, Deal Badge, Headline & CTA */}
        <div className="relative z-10 flex-1 min-w-0 pr-0 sm:pr-4 space-y-2 text-left w-full sm:w-auto">
          {/* Badge & Discount Strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[10px] font-black uppercase tracking-wider shadow-xs">
              <Flame className="h-3 w-3 fill-amber-950 text-amber-950" />
              <span>{currentSlide.badge}</span>
            </span>

            {currentSlide.discountText && (
              <span className="inline-block px-2.5 py-0.5 rounded-md bg-white/25 backdrop-blur-xs text-[11px] font-black text-white tracking-wide border border-white/20">
                {currentSlide.discountText}
              </span>
            )}
          </div>

          {/* Headline */}
          <h2 className="text-lg sm:text-xl font-black text-white leading-tight tracking-tight line-clamp-2 drop-shadow-xs">
            {currentSlide.title}
          </h2>

          {/* Subtitle */}
          <p className="text-xs text-white/90 line-clamp-2 leading-relaxed">
            {currentSlide.subtitle}
          </p>

          {/* Coupon Code & Shop CTA */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {currentSlide.couponCode && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/35 backdrop-blur-md border border-white/25 text-[11px] font-mono font-bold text-amber-300 shadow-2xs">
                <span>🏷️ {currentSlide.couponCode}</span>
                <button
                  type="button"
                  onClick={(e) => handleCopyCode(e, currentSlide.couponCode!)}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-white/20 hover:bg-white/30 text-[10px] font-sans font-extrabold text-white transition active:scale-90"
                  title="Copy coupon code"
                >
                  {copiedCode === currentSlide.couponCode ? (
                    <>
                      <Check className="h-2.5 w-2.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-2.5 w-2.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <Link
              to={currentSlide.targetUrl}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-xs font-black text-gray-900 shadow-md hover:bg-amber-300 hover:text-gray-950 transition-all hover:scale-105 active:scale-95"
            >
              <span>{t('catalog.shopNow', 'Shop Now')}</span>
              <ArrowRight className="h-3.5 w-3.5 stroke-[2.5]" />
            </Link>
          </div>
        </div>

        {/* Right Column: Amazon-style Featured Product Offer Photo */}
        <div className="relative z-10 shrink-0 mt-3 sm:mt-0 flex justify-center w-full sm:w-auto">
          <div className="relative h-28 w-28 sm:h-36 sm:w-36 rounded-2xl bg-white p-1.5 shadow-xl border-2 border-white/40 overflow-hidden transform group-hover:scale-103 transition-transform duration-300">
            <img
              src={currentSlide.imageUrl}
              alt={currentSlide.title}
              className="h-full w-full object-cover rounded-xl"
              loading="eager"
              decoding="async"
              width="144"
              height="144"
            />

            <div className="absolute top-2 right-2 bg-emerald-600/90 text-white p-1 rounded-full shadow-xs">
              <ShoppingBag className="h-3 w-3" />
            </div>
          </div>
        </div>
      </div>

      {/* Amazon-style Left & Right Navigation Arrows */}
      {slides.length > 1 && (
        <>
          <button
            type="button"
            onClick={handlePrev}
            className="absolute left-2 top-1/2 -translate-y-1/2 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-white/80 text-gray-900 shadow-lg backdrop-blur-xs transition hover:bg-white hover:scale-110 active:scale-90 cursor-pointer"
            aria-label="Previous banner"
          >
            <ChevronLeft className="h-5 w-5 stroke-[2.5]" />
          </button>
          <button
            type="button"
            onClick={handleNext}
            className="absolute right-2 top-1/2 -translate-y-1/2 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-white/80 text-gray-900 shadow-lg backdrop-blur-xs transition hover:bg-white hover:scale-110 active:scale-90 cursor-pointer"
            aria-label="Next banner"
          >
            <ChevronRight className="h-5 w-5 stroke-[2.5]" />
          </button>
        </>
      )}

      {/* Bottom Pagination Dots / Indicators */}
      {slides.length > 1 && (
        <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5">
          {slides.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                idx === currentIndex
                  ? 'w-6 bg-white shadow-xs'
                  : 'w-1.5 bg-white/50 hover:bg-white/80'
              }`}
              aria-label={`Go to slide ${idx + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
