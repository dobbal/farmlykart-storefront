import { useEffect, useState, type ChangeEvent } from 'react';
import {
  Plus, Trash2, X, Megaphone, Download, Eye, Image as ImageIcon,
  Share2, Upload, Sparkles, Check, Palette
} from 'lucide-react';
import { supabase, resilientInsert } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useToast } from '@/context/ToastContext';
import type { StoreBanner, Store, Product } from '@/lib/types';
import { LoadingSpinner, EmptyState } from '@/components/Common';
import { uploadMarketingAsset } from '@/lib/storage';
import { SocietyProgramManageModal } from '@/components/SocietyProgramManageModal';
import { AdminHeroSlidesManager } from '@/components/AdminHeroSlidesManager';

const BANNER_PRESETS = [
  {
    title: '🪔 Diwali Festive Dhamaka',
    subtitle: 'Flat 20% off on cold-pressed oils, desi ghee & sweets directly from farming societies!',
    bg_color: '#991b1b',
    badge: '🪔 Diwali Special',
    discount_text: 'Flat 20% OFF',
    coupon_code: 'DIWALI20',
    is_festive: true,
  },
  {
    title: '🌾 Sankranti & Pongal Harvest Fest',
    subtitle: 'Fresh organic jaggery, traditional rice & harvest produce straight from local farmer fields',
    bg_color: '#b45309',
    badge: '🌾 Harvest Fest',
    discount_text: 'Save ₹100',
    coupon_code: 'HARVEST100',
    is_festive: true,
  },
  {
    title: '🌸 Ugadi & Baisakhi New Harvest',
    subtitle: 'Traditional farm festival baskets delivered fresh to your doorstep from our society',
    bg_color: '#047857',
    badge: '🌸 Festival Special',
    discount_text: 'Free Delivery',
    coupon_code: 'FESTIVEFREE',
    is_festive: true,
  },
  {
    title: '🚜 Farming Society Weekly Mela',
    subtitle: 'Exclusive discounts on bulk staples, pulses & freshly plucked vegetables',
    bg_color: '#0f766e',
    badge: '🚜 Society Mela',
    discount_text: 'Up to 30% OFF',
    coupon_code: 'SOCIETY30',
    is_festive: true,
  },
  {
    title: '🎁 Festive Ghee & Dry Fruits Hamper',
    subtitle: 'Celebrate with authentic farm staples, wood-churned oils & pure forest honey',
    bg_color: '#701a75',
    badge: '🎁 Festive Hamper',
    discount_text: 'Festive Combo',
    coupon_code: 'COMBO15',
    is_festive: true,
  },
  {
    title: 'Weekend Farmer Offer',
    subtitle: 'Special prices every Saturday & Sunday directly from farmer society members',
    bg_color: '#15803d',
    badge: 'Weekend Special',
    discount_text: 'Special Rate',
    is_festive: false,
  },
];

const BANNER_SIZES = [
  { label: 'Square (1080x1080)', w: 1080, h: 1080 },
  { label: 'Story (1080x1920)', w: 1080, h: 1920 },
  { label: 'Landscape (1200x630)', w: 1200, h: 630 },
];

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = url;
  });
}

/**
 * Draws rounded rectangle path on canvas context
 */
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function drawBanner(
  canvas: HTMLCanvasElement,
  banner: StoreBanner,
  size: { w: number; h: number },
  storeName: string
): Promise<void> {
  canvas.width = size.w;
  canvas.height = size.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background
  ctx.fillStyle = banner.bg_color;
  ctx.fillRect(0, 0, size.w, size.h);

  // Decorative subtle gradient
  const gradient = ctx.createLinearGradient(0, 0, size.w, size.h);
  gradient.addColorStop(0, 'rgba(255,255,255,0.18)');
  gradient.addColorStop(0.5, 'rgba(0,0,0,0.05)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size.w, size.h);

  let loadedImg: HTMLImageElement | null = null;
  if (banner.image_url) {
    try {
      loadedImg = await loadImage(banner.image_url);
    } catch {
      console.warn('Could not load banner product photo for canvas export');
    }
  }

  // If there is an image, layout with product photo
  if (loadedImg) {
    if (size.w === size.h) {
      // 1080x1080 Square Layout
      const imgSize = Math.floor(size.w * 0.46);
      const imgX = (size.w - imgSize) / 2;
      const imgY = Math.floor(size.h * 0.12);

      // Card background & shadow behind image
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 12;
      roundRect(ctx, imgX - 6, imgY - 6, imgSize + 12, imgSize + 12, 32);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();

      // Clip and draw image
      ctx.save();
      roundRect(ctx, imgX, imgY, imgSize, imgSize, 28);
      ctx.clip();
      ctx.drawImage(loadedImg, imgX, imgY, imgSize, imgSize);
      ctx.restore();

      // Title & Subtitle below image
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = `bold ${Math.floor(size.w / 16)}px sans-serif`;
      ctx.fillText(banner.title, size.w / 2, imgY + imgSize + 70);

      if (banner.subtitle) {
        ctx.font = `${Math.floor(size.w / 26)}px sans-serif`;
        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.fillText(banner.subtitle, size.w / 2, imgY + imgSize + 125);
      }

      // Store footer
      ctx.font = `600 ${Math.floor(size.w / 30)}px sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.fillText(storeName, size.w / 2, size.h - 70);
      ctx.font = `${Math.floor(size.w / 38)}px sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText('FarmlyKart • Farm to Doorstep', size.w / 2, size.h - 35);
    } else if (size.h > size.w) {
      // 1080x1920 Story Layout
      const imgSize = Math.floor(size.w * 0.72);
      const imgX = (size.w - imgSize) / 2;
      const imgY = Math.floor(size.h * 0.22);

      // Card shadow & container
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 40;
      ctx.shadowOffsetY = 16;
      roundRect(ctx, imgX - 8, imgY - 8, imgSize + 16, imgSize + 16, 40);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();

      // Image
      ctx.save();
      roundRect(ctx, imgX, imgY, imgSize, imgSize, 34);
      ctx.clip();
      ctx.drawImage(loadedImg, imgX, imgY, imgSize, imgSize);
      ctx.restore();

      // Text section
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.floor(size.w / 13)}px sans-serif`;
      ctx.fillText(banner.title, size.w / 2, imgY + imgSize + 110);

      if (banner.subtitle) {
        ctx.font = `${Math.floor(size.w / 22)}px sans-serif`;
        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.fillText(banner.subtitle, size.w / 2, imgY + imgSize + 180);
      }

      ctx.font = `bold ${Math.floor(size.w / 24)}px sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(storeName, size.w / 2, size.h - 160);

      ctx.font = `${Math.floor(size.w / 30)}px sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillText('Shop on FarmlyKart App', size.w / 2, size.h - 110);
    } else {
      // 1200x630 Landscape Layout (Horizontal Split)
      const imgSize = Math.floor(size.h * 0.72);
      const imgX = size.w - imgSize - 70;
      const imgY = (size.h - imgSize) / 2;

      // Card
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 8;
      roundRect(ctx, imgX - 6, imgY - 6, imgSize + 12, imgSize + 12, 30);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();

      // Clip image
      ctx.save();
      roundRect(ctx, imgX, imgY, imgSize, imgSize, 26);
      ctx.clip();
      ctx.drawImage(loadedImg, imgX, imgY, imgSize, imgSize);
      ctx.restore();

      // Left text
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.floor(size.h / 9)}px sans-serif`;
      ctx.fillText(banner.title, 80, size.h / 2 - 25);

      if (banner.subtitle) {
        ctx.font = `${Math.floor(size.h / 16)}px sans-serif`;
        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.fillText(banner.subtitle, 80, size.h / 2 + 35);
      }

      ctx.font = `600 ${Math.floor(size.h / 18)}px sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.fillText(storeName, 80, size.h - 80);
      ctx.font = `${Math.floor(size.h / 22)}px sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText('FarmlyKart', 80, size.h - 45);
    }
  } else {
    // Text-only Fallback Layout
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.font = `bold ${Math.floor(size.w / 12)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(banner.title, size.w / 2, size.h / 2 - 34);

    ctx.font = `${Math.floor(size.w / 24)}px sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    if (banner.subtitle) ctx.fillText(banner.subtitle, size.w / 2, size.h / 2 + 24);

    ctx.font = `600 ${Math.floor(size.w / 30)}px sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(storeName, size.w / 2, size.h - 78);
    ctx.font = `${Math.floor(size.w / 36)}px sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillText('FarmlyKart', size.w / 2, size.h - 38);
  }
}

export function AdminBannersPage() {
  const { role, storeId } = useAdminAuth();
  const { showToast } = useToast();
  const [banners, setBanners] = useState<StoreBanner[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [storeProducts, setStoreProducts] = useState<Product[]>([]);
  const [activeStore, setActiveStore] = useState<Store | null>(null);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showProgramPhotosModal, setShowProgramPhotosModal] = useState(false);
  const [previewBanner, setPreviewBanner] = useState<StoreBanner | null>(null);
  const [deleteTargetBanner, setDeleteTargetBanner] = useState<StoreBanner | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [mainTab, setMainTab] = useState<'hero' | 'store_banners'>('hero');

  const [form, setForm] = useState({
    title: '',
    subtitle: '',
    bg_color: '#0f8a3e',
    store_id: '',
    image_url: '',
    product_id: '',
    badge: '',
    discount_text: '',
    coupon_code: '',
    is_festive: false,
  });

  useEffect(() => {
    if (role === 'admin') loadStores();
    if (role === 'store_manager' && storeId) loadActiveStore(storeId);
  }, [storeId, role]);

  useEffect(() => {
    const sid = role === 'admin' ? activeStore?.id : storeId;
    if (sid) {
      loadBanners(sid);
      loadStoreProducts(sid);
    }
  }, [activeStore?.id, storeId, role]);

  const loadStores = async () => {
    const { data } = await supabase.from('stores').select('*').order('name');
    setStores(data || []);
    if (data && data.length > 0) setActiveStore(data[0]);
  };

  const loadActiveStore = async (sid: string) => {
    const { data } = await supabase.from('stores').select('*').eq('id', sid).maybeSingle();
    setActiveStore(data || null);
  };

  const loadStoreProducts = async (sid: string) => {
    const { data } = await supabase
      .from('products')
      .select('*')
      .eq('store_id', sid)
      .eq('is_active', true)
      .order('name');
    setStoreProducts(data || []);
  };

  const loadBanners = async (sid: string) => {
    setLoading(true);
    const { data, error } = await supabase
      .from('store_banners')
      .select('*')
      .eq('store_id', sid)
      .order('created_at', { ascending: false });
    if (error) console.error('Error loading banners:', error);
    setBanners(data || []);
    setLoading(false);
  };

  const openAdd = () => {
    const targetSid = role === 'admin' ? activeStore?.id || '' : storeId || '';
    setForm({
      title: '',
      subtitle: '',
      bg_color: '#991b1b',
      store_id: targetSid,
      image_url: '',
      product_id: '',
      badge: '🪔 Festive Special',
      discount_text: 'Flat 20% OFF',
      coupon_code: 'FESTIVE20',
      is_festive: true,
    });
    setShowModal(true);
  };

  const handlePhotoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploadingPhoto(true);
    try {
      const url = await uploadMarketingAsset(file, 'banners');
      setForm((prev) => ({ ...prev, image_url: url }));
      showToast('Product photo uploaded successfully');
    } catch (err: any) {
      showToast(err.message || 'Could not upload product photo', 'error');
    } finally {
      setUploadingPhoto(false);
      event.target.value = '';
    }
  };

  const handleSelectProduct = (productId: string) => {
    const prod = storeProducts.find((p) => p.id === productId);
    if (!prod) {
      setForm((prev) => ({ ...prev, product_id: '', image_url: '' }));
      return;
    }

    setForm((prev) => ({
      ...prev,
      product_id: prod.id,
      image_url: prod.image_url || prev.image_url,
      title: prev.title || `Fresh ${prod.name}`,
      subtitle: prev.subtitle || `Only ₹${prod.price} / ${prod.unit} • Farm Harvest`,
    }));
    showToast(`Attached photo for "${prod.name}"`);
  };

  const handleSave = async () => {
    const targetStoreId = form.store_id || (role === 'store_manager' ? storeId : activeStore?.id);
    if (!form.title.trim() || !targetStoreId) {
      showToast('Please fill the title and select a store', 'error');
      return;
    }

    const payload: Record<string, any> = {
      title: form.title.trim(),
      subtitle: form.subtitle.trim(),
      bg_color: form.bg_color,
      store_id: targetStoreId,
      image_url: form.image_url.trim() || null,
      product_id: form.product_id || null,
      badge: form.badge.trim() || null,
      discount_text: form.discount_text.trim() || null,
      coupon_code: form.coupon_code.trim().toUpperCase() || null,
      is_festive: Boolean(form.is_festive),
      is_active: true,
    };

    const { error } = await resilientInsert('store_banners', payload);

    if (error) {
      showToast('Failed to create banner', 'error');
      return;
    }
    showToast('Banner created successfully');
    setShowModal(false);
    window.dispatchEvent(new CustomEvent('farmlykart_data_changed'));
    loadBanners(targetStoreId);
  };

  const confirmDeleteBanner = async () => {
    if (!deleteTargetBanner) return;
    const { error } = await supabase.from('store_banners').delete().eq('id', deleteTargetBanner.id);
    if (error) {
      showToast('Failed to delete banner', 'error');
      return;
    }
    setDeleteTargetBanner(null);
    showToast('Banner deleted');
    window.dispatchEvent(new CustomEvent('farmlykart_data_changed'));
    const sid = role === 'admin' ? activeStore?.id : storeId;
    if (sid) loadBanners(sid);
  };

  const handleToggle = async (banner: StoreBanner) => {
    const { error } = await supabase
      .from('store_banners')
      .update({ is_active: !banner.is_active })
      .eq('id', banner.id);
    if (error) {
      showToast('Failed to update banner', 'error');
      return;
    }
    window.dispatchEvent(new CustomEvent('farmlykart_data_changed'));
    const sid = role === 'admin' ? activeStore?.id : storeId;
    if (sid) loadBanners(sid);
  };

  const handleDownload = async (banner: StoreBanner, sizeIndex: number) => {
    const size = BANNER_SIZES[sizeIndex];
    const canvas = document.createElement('canvas');
    await drawBanner(canvas, banner, size, activeStore?.name || 'Your FarmlyKart Store');

    const link = document.createElement('a');
    link.download = `banner-${banner.title.toLowerCase().replace(/\s+/g, '-')}-${size.w}x${size.h}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Banner downloaded successfully');
  };

  const handleShareArtwork = async (banner: StoreBanner, sizeIndex: number) => {
    const size = BANNER_SIZES[sizeIndex];
    const canvas = document.createElement('canvas');
    await drawBanner(canvas, banner, size, activeStore?.name || 'Your FarmlyKart Store');
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      showToast('Could not prepare the banner', 'error');
      return;
    }

    const file = new File([blob], `farmlykart-${size.w}x${size.h}.png`, { type: 'image/png' });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({
        title: banner.title,
        text: banner.subtitle || 'Shop fresh products from FarmlyKart',
        files: [file],
      });
      return;
    }

    await handleDownload(banner, sizeIndex);
  };

  const currentStoreName = activeStore?.name;

  if (loading && stores.length === 0) return <LoadingSpinner />;

  return (
    <div className="space-y-6">
      {/* Top Header & Tab Navigation */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">
            Marketing, Banners & Hero Slides
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Manage customer storefront hero deal sliders, promotional banners, and social poster assets.
          </p>
        </div>

        {/* Tab Switcher Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-gray-200/80 rounded-2xl border border-gray-200/90 shadow-2xs">
            <button
              type="button"
              onClick={() => setMainTab('hero')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                mainTab === 'hero'
                  ? 'bg-white text-emerald-950 shadow-xs scale-102'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              <span>Hero Slides (Amazon-Style)</span>
            </button>
            <button
              type="button"
              onClick={() => setMainTab('store_banners')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                mainTab === 'store_banners'
                  ? 'bg-white text-emerald-950 shadow-xs scale-102'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Megaphone className="h-3.5 w-3.5 text-emerald-600" />
              <span>Store Posters & Banners</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowProgramPhotosModal(true)}
            className="btn-secondary text-xs sm:text-sm flex items-center gap-1.5 border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 font-bold"
          >
            <ImageIcon className="h-4 w-4 text-emerald-600" />
            <span>Society Photos &amp; Videos</span>
          </button>
        </div>
      </div>

      {/* Main Tab Content */}
      {mainTab === 'hero' ? (
        <AdminHeroSlidesManager />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-gray-500">
              {banners.length} store banner{banners.length === 1 ? '' : 's'}
              {currentStoreName ? ` for ${currentStoreName}` : ''}
            </p>
            <button onClick={openAdd} className="btn-primary text-xs sm:text-sm flex items-center gap-1.5 py-1.5 px-3">
              <Plus className="h-4 w-4" /> New Store Banner
            </button>
          </div>

      {/* Store selector for admin */}
      {role === 'admin' && stores.length > 0 && (
        <div className="card p-3 mb-4 flex items-center gap-3">
          <Megaphone className="h-4 w-4 text-emerald-600 shrink-0" />
          <select
            value={activeStore?.id || ''}
            onChange={(e) => {
              const s = stores.find((st) => st.id === e.target.value);
              setActiveStore(s || null);
            }}
            className="input-field flex-1"
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.city || 'Store'})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Quick festive & promotional preset buttons */}
      <div className="card p-3.5 mb-4 border-emerald-100 bg-emerald-50/40">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            <span>Special Festive & Promotional Themes</span>
          </div>
          <span className="text-[10px] font-semibold text-emerald-700 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
            1-Click Festive Templates
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {BANNER_PRESETS.map((preset) => (
            <button
              key={preset.title}
              onClick={() => {
                setForm((prev) => ({
                  ...prev,
                  title: preset.title,
                  subtitle: preset.subtitle,
                  bg_color: preset.bg_color,
                  badge: preset.badge || '',
                  discount_text: preset.discount_text || '',
                  coupon_code: preset.coupon_code || '',
                  is_festive: Boolean(preset.is_festive),
                  store_id: role === 'admin' ? activeStore?.id || '' : storeId || '',
                }));
                setShowModal(true);
              }}
              className="rounded-xl px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-all hover:scale-105 active:scale-95 flex items-center gap-1.5"
              style={{ backgroundColor: preset.bg_color }}
            >
              <span>{preset.title}</span>
              {preset.discount_text && (
                <span className="rounded bg-black/30 px-1 py-0.2 text-[9px] font-bold">
                  {preset.discount_text}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {banners.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No promotional banners yet"
          subtitle="Create eye-catching banners with product photos for your store and WhatsApp marketing."
          action={
            <button onClick={openAdd} className="btn-primary text-sm">
              <Plus className="h-4 w-4" /> Create First Banner
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {banners.map((banner) => (
            <div key={banner.id} className="card overflow-hidden hover:shadow-md transition-shadow">
              {/* Banner Visual Preview */}
              <div
                className="relative overflow-hidden p-5 min-h-[170px] flex items-center justify-between gap-4 text-white"
                style={{ backgroundColor: banner.bg_color }}
              >
                {/* Background decorative shading */}
                <div className="absolute -right-8 -bottom-8 h-36 w-36 rounded-full bg-white/10 blur-xl pointer-events-none" />

                <div className="relative z-10 flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                    <span className="inline-block px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-xs text-[10px] font-bold text-white">
                      {currentStoreName || 'FarmlyKart'}
                    </span>
                    {banner.badge && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[10px] font-black shadow-xs">
                        {banner.badge}
                      </span>
                    )}
                    {banner.discount_text && (
                      <span className="inline-block px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black shadow-xs">
                        {banner.discount_text}
                      </span>
                    )}
                    {banner.coupon_code && (
                      <span className="inline-block px-2 py-0.5 rounded-full bg-black/40 text-amber-200 font-mono text-[9px] font-bold border border-white/20">
                        Code: {banner.coupon_code}
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg font-black text-white leading-tight truncate">
                    {banner.title}
                  </h3>
                  {banner.subtitle && (
                    <p className="text-xs text-white/85 mt-1 line-clamp-2 leading-relaxed">
                      {banner.subtitle}
                    </p>
                  )}
                  <div className="mt-3 flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-white/70">
                      {banner.image_url ? 'With Product Photo' : 'Text Banner'}
                    </span>
                    {banner.is_festive && (
                      <span className="text-[10px] font-bold text-amber-200 bg-black/30 px-2 py-0.5 rounded">
                        Festive Active
                      </span>
                    )}
                  </div>
                </div>

                {/* Product Photo Thumbnail inside Banner */}
                {banner.image_url && (
                  <div className="relative shrink-0 z-10">
                    <div className="h-24 w-24 rounded-2xl bg-white p-1 shadow-lg overflow-hidden border-2 border-white/80">
                      <img
                        src={banner.image_url}
                        alt={banner.title}
                        className="h-full w-full object-cover rounded-xl"
                        loading="lazy"
                      />
                    </div>
                  </div>
                )}

                {!banner.is_active && (
                  <span className="absolute top-2 right-2 rounded-full bg-black/40 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
                    Inactive
                  </span>
                )}
              </div>

              {/* Action Buttons */}
              <div className="p-3 bg-white flex items-center gap-2 border-t border-gray-100">
                <button
                  onClick={() => setPreviewBanner(banner)}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 transition-all hover:bg-emerald-100 active:scale-95"
                >
                  <Eye className="h-3.5 w-3.5" /> Preview & Export
                </button>
                <button
                  onClick={() => handleToggle(banner)}
                  className={`flex h-9 px-3 items-center justify-center rounded-xl text-xs font-semibold transition-all active:scale-95 ${
                    banner.is_active
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                  }`}
                  title={banner.is_active ? 'Active on store' : 'Inactive'}
                >
                  {banner.is_active ? 'Active' : 'Draft'}
                </button>
                <button
                  onClick={() => setDeleteTargetBanner(banner)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-500 transition-all hover:bg-rose-100 active:scale-95"
                  title="Delete banner"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Banner Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setShowModal(false)}
        >
          <div
            className="card w-full max-w-lg max-h-[92vh] overflow-y-auto p-6 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Megaphone className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-bold text-gray-900">Create Promotional Banner</h2>
                  <p className="text-xs text-gray-400">Design WhatsApp and social media artwork with product photo</p>
                </div>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Live Interactive Preview */}
            <div className="my-4">
              <label className="text-xs font-bold text-gray-700 block mb-1.5">Live Banner Preview</label>
              <div
                className="relative overflow-hidden rounded-2xl p-5 min-h-[160px] flex items-center justify-between gap-4 text-white shadow-md transition-all duration-300"
                style={{ backgroundColor: form.bg_color }}
              >
                <div className="relative z-10 flex-1 min-w-0">
                  <span className="inline-block px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-xs text-[10px] font-bold text-white mb-1">
                    {currentStoreName || 'FarmlyKart Store'}
                  </span>
                  <h3 className="text-lg font-black text-white leading-tight truncate">
                    {form.title || 'Special Farm Harvest Offer'}
                  </h3>
                  <p className="text-xs text-white/85 mt-1 line-clamp-2 leading-relaxed">
                    {form.subtitle || 'Direct from local farmers with fresh seasonal produce'}
                  </p>
                  <p className="text-[10px] text-white/60 mt-3 font-semibold">FarmlyKart • Farm to Doorstep</p>
                </div>

                {/* Product Photo preview in live banner */}
                <div className="relative shrink-0 z-10">
                  {form.image_url ? (
                    <div className="h-24 w-24 rounded-2xl bg-white p-1 shadow-lg overflow-hidden border-2 border-white/90">
                      <img
                        src={form.image_url}
                        alt="Product preview"
                        className="h-full w-full object-cover rounded-xl"
                      />
                    </div>
                  ) : (
                    <div className="h-24 w-24 rounded-2xl border-2 border-dashed border-white/40 flex flex-col items-center justify-center text-white/70 bg-white/10 p-2 text-center">
                      <ImageIcon className="h-6 w-6 mb-1 opacity-70" />
                      <span className="text-[10px] leading-tight font-medium">No photo selected</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              {/* Product Photo Upload & Selection section */}
              <div className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-emerald-950 flex items-center gap-1.5">
                    <ImageIcon className="h-4 w-4 text-emerald-600" />
                    Product Photo
                  </label>
                  {form.image_url && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, image_url: '', product_id: '' }))}
                      className="text-xs font-semibold text-rose-600 hover:underline"
                    >
                      Remove photo
                    </button>
                  )}
                </div>

                {/* Method A: Choose from existing store products */}
                {storeProducts.length > 0 && (
                  <div>
                    <label className="text-xs font-semibold text-gray-600 block mb-1">
                      Choose from your store products:
                    </label>
                    <div className="flex items-center gap-2">
                      <select
                        value={form.product_id}
                        onChange={(e) => handleSelectProduct(e.target.value)}
                        className="input-field text-xs flex-1"
                      >
                        <option value="">-- Select a store product --</option>
                        {storeProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (₹{p.price} / {p.unit})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {/* Method B: Upload new product image */}
                <div>
                  <label className="text-xs font-semibold text-gray-600 block mb-1">
                    Or upload a product photo (JPG, PNG, WebP up to 5 MB):
                  </label>
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-300 bg-white px-4 py-3 text-xs font-bold text-emerald-700 transition-colors hover:bg-emerald-50 active:scale-[0.99]">
                    <Upload className="h-4 w-4 text-emerald-600" />
                    {uploadingPhoto ? 'Uploading product photo...' : 'Click to Upload Product Photo'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handlePhotoUpload}
                      disabled={uploadingPhoto}
                    />
                  </label>
                </div>

                {/* Method C: Direct URL */}
                <div>
                  <input
                    type="url"
                    value={form.image_url}
                    onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                    placeholder="Or paste external product image URL..."
                    className="input-field text-xs"
                  />
                </div>
              </div>

              {/* Title & Subtitle */}
              <div>
                <label className="text-sm font-semibold text-gray-700">Banner Title *</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="input-field mt-1"
                  placeholder="e.g. Weekend Special: Fresh Tomatoes"
                />
              </div>

              <div>
                <label className="text-sm font-semibold text-gray-700">Subtitle</label>
                <input
                  type="text"
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  className="input-field mt-1"
                  placeholder="e.g. Direct farm-fresh harvest at ₹28/kg"
                />
              </div>

              {/* Special Festive Offer Configuration */}
              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-amber-600" />
                    <span className="text-xs font-black text-amber-950 uppercase tracking-wide">
                      Festive Offer Configuration
                    </span>
                  </div>
                  <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-amber-900">
                    <input
                      type="checkbox"
                      checked={form.is_festive}
                      onChange={(e) => setForm({ ...form, is_festive: e.target.checked })}
                      className="h-4 w-4 rounded text-amber-600"
                    />
                    <span>Festive Banner</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-gray-700">Festive Badge</label>
                    <input
                      type="text"
                      value={form.badge}
                      onChange={(e) => setForm({ ...form, badge: e.target.value })}
                      placeholder="e.g. 🪔 Diwali Special"
                      className="input-field text-xs mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-700">Discount Text</label>
                    <input
                      type="text"
                      value={form.discount_text}
                      onChange={(e) => setForm({ ...form, discount_text: e.target.value })}
                      placeholder="e.g. Flat 20% OFF"
                      className="input-field text-xs mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-700">Coupon Code</label>
                    <input
                      type="text"
                      value={form.coupon_code}
                      onChange={(e) => setForm({ ...form, coupon_code: e.target.value.toUpperCase() })}
                      placeholder="e.g. FESTIVE20"
                      className="input-field text-xs mt-1 font-mono uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* Background Color Picker */}
              <div>
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                  <Palette className="h-4 w-4 text-gray-500" />
                  Background Color
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="color"
                    value={form.bg_color}
                    onChange={(e) => setForm({ ...form, bg_color: e.target.value })}
                    className="h-10 w-14 rounded-xl border border-gray-200 cursor-pointer p-0.5"
                  />
                  <input
                    type="text"
                    value={form.bg_color}
                    onChange={(e) => setForm({ ...form, bg_color: e.target.value })}
                    className="input-field flex-1 font-mono text-xs"
                  />
                </div>

                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    { color: '#0f8a3e', name: 'Emerald' },
                    { color: '#1a9e6b', name: 'Mint' },
                    { color: '#0284c7', name: 'Sky' },
                    { color: '#d97706', name: 'Amber' },
                    { color: '#dc2626', name: 'Ruby' },
                    { color: '#7c3aed', name: 'Purple' },
                    { color: '#18181b', name: 'Dark' },
                  ].map((c) => (
                    <button
                      key={c.color}
                      type="button"
                      onClick={() => setForm({ ...form, bg_color: c.color })}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all hover:scale-105"
                      style={{
                        backgroundColor: c.color,
                        color: '#ffffff',
                        borderColor: form.bg_color === c.color ? '#ffffff' : 'transparent',
                        boxShadow: form.bg_color === c.color ? `0 0 0 2px ${c.color}` : 'none',
                      }}
                    >
                      {form.bg_color === c.color && <Check className="h-3 w-3" />}
                      <span>{c.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 flex gap-3 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="btn-secondary flex-1 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!form.title.trim() || uploadingPhoto}
                className="btn-primary flex-1 text-sm flex items-center justify-center gap-2"
              >
                <Plus className="h-4 w-4" /> Save Banner
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview & Download Modal */}
      {previewBanner && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs animate-fade-in"
          onClick={() => setPreviewBanner(null)}
        >
          <div
            className="card w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Export Banner Artwork</h2>
                <p className="text-xs text-gray-500">Download formatted artwork with your product photo</p>
              </div>
              <button
                onClick={() => setPreviewBanner(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* High-fidelity Preview */}
            <div
              className="mb-5 overflow-hidden rounded-2xl p-6 min-h-[200px] flex items-center justify-between gap-4 text-white shadow-lg"
              style={{ backgroundColor: previewBanner.bg_color }}
            >
              <div className="flex-1 min-w-0">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-white/20 backdrop-blur-xs text-[11px] font-bold text-white mb-2">
                  {currentStoreName || 'FarmlyKart'}
                </span>
                <h3 className="text-xl font-black text-white leading-tight">
                  {previewBanner.title}
                </h3>
                {previewBanner.subtitle && (
                  <p className="text-sm text-white/85 mt-1.5 leading-relaxed">
                    {previewBanner.subtitle}
                  </p>
                )}
                <p className="text-xs text-white/60 mt-4 font-semibold">FarmlyKart • Farm to Doorstep</p>
              </div>

              {previewBanner.image_url && (
                <div className="shrink-0">
                  <div className="h-28 w-28 rounded-2xl bg-white p-1.5 shadow-xl border-2 border-white/90">
                    <img
                      src={previewBanner.image_url}
                      alt={previewBanner.title}
                      className="h-full w-full object-cover rounded-xl"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Social Share Box */}
            <div className="mb-4 rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-emerald-950">Quick WhatsApp & Social Sharing</p>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Share directly to WhatsApp Status, Instagram Story, or Customer Groups.
                  </p>
                </div>
              </div>
              <button
                onClick={() => handleShareArtwork(previewBanner, 1)}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-emerald-700 active:scale-[0.98]"
              >
                <Share2 className="h-4 w-4" /> Share Story Image to WhatsApp
              </button>
            </div>

            <p className="text-xs font-bold text-gray-700 mb-2.5 uppercase tracking-wider">
              Download Format Sizes
            </p>
            <div className="space-y-2">
              {BANNER_SIZES.map((size, i) => (
                <button
                  key={size.label}
                  onClick={() => handleDownload(previewBanner, i)}
                  className="flex w-full items-center justify-between rounded-xl border border-gray-200 bg-white px-4 py-3 transition-all hover:bg-gray-50 hover:border-emerald-300 active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                      <ImageIcon className="h-5 w-5" />
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-bold text-gray-900">{size.label}</p>
                      <p className="text-xs text-gray-400">
                        {size.w} × {size.h} px • With embedded product photo
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-emerald-600 font-semibold text-xs bg-emerald-50 px-2.5 py-1 rounded-lg">
                    <Download className="h-4 w-4" />
                    <span>PNG</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )}

      {/* Society & Store Program Photos Modal */}
      <SocietyProgramManageModal
        open={showProgramPhotosModal}
        onClose={() => setShowProgramPhotosModal(false)}
        storeId={activeStore?.id || storeId || 'default'}
        storeName={currentStoreName}
      />

      {/* In-app Banner Delete Confirmation Modal */}
      {deleteTargetBanner && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in"
          onClick={() => setDeleteTargetBanner(null)}
        >
          <div
            className="card max-w-sm w-full p-6 bg-white shadow-2xl border border-gray-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-gray-900">Delete Store Banner?</h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              Are you sure you want to delete &ldquo;{deleteTargetBanner.title}&rdquo;? It will immediately be removed from the storefront.
            </p>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTargetBanner(null)}
                className="btn-secondary flex-1 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteBanner}
                className="flex-1 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition cursor-pointer"
              >
                Delete Banner
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
