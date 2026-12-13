import { useState, useEffect, type ChangeEvent } from 'react';
import {
  Plus, Trash2, Edit3, Eye, EyeOff, Sparkles, MoveUp, MoveDown,
  RotateCcw, Check, Upload, Flame,
  CheckCircle2, X
} from 'lucide-react';
import {
  getHeroSlidesConfig,
  fetchHeroSlidesConfigFromServer,
  setHeroSlidesEnabled,
  createHeroSlide,
  updateHeroSlide,
  deleteHeroSlide,
  toggleHeroSlideActive,
  reorderHeroSlides,
  resetHeroSlidesToDefaults,
  HERO_GRADIENT_PRESETS,
  HERO_IMAGE_PRESETS,
  HERO_SLIDES_EVENT,
  type HeroSlide,
  type HeroSlidesConfig,
} from '@/lib/heroSlides';
import { useToast } from '@/context/ToastContext';
import { uploadMarketingAsset } from '@/lib/storage';

const BADGE_PRESETS = [
  { label: '⚡ FESTIVAL SPECIAL DEAL', type: 'festive' as const },
  { label: '🌾 HARVEST DHAMAKA', type: 'harvest' as const },
  { label: '🔥 DEAL OF THE DAY', type: 'deal' as const },
  { label: '✨ FREE DELIVERY SPECIAL', type: 'special' as const },
  { label: '🚜 SOCIETY MELA SPECIAL', type: 'harvest' as const },
  { label: '🎁 FESTIVE GIFT HAMPER', type: 'festive' as const },
];

export function AdminHeroSlidesManager() {
  const { showToast } = useToast();
  const [config, setConfig] = useState<HeroSlidesConfig>(() => getHeroSlidesConfig());
  const [editingSlide, setEditingSlide] = useState<HeroSlide | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    { type: 'delete'; id: string; title: string } | { type: 'reset' } | null
  >(null);

  // Form State
  const [form, setForm] = useState<Omit<HeroSlide, 'id' | 'order'>>({
    title: '',
    subtitle: '',
    badge: '⚡ FESTIVAL SPECIAL DEAL',
    badgeType: 'festive',
    discountText: 'FLAT 20% OFF',
    couponCode: 'FESTIVE20',
    imageUrl: HERO_IMAGE_PRESETS[0].url,
    targetUrl: '/products',
    gradient: HERO_GRADIENT_PRESETS[0].gradient,
    isActive: true,
  });

  const refreshConfig = () => {
    setConfig(getHeroSlidesConfig());
  };

  useEffect(() => {
    fetchHeroSlidesConfigFromServer().then((latest) => {
      setConfig(latest);
    });
    const handleUpdate = () => refreshConfig();
    window.addEventListener(HERO_SLIDES_EVENT, handleUpdate);
    return () => window.removeEventListener(HERO_SLIDES_EVENT, handleUpdate);
  }, []);

  const handleToggleEnabled = async () => {
    const nextState = !config.enabled;
    await setHeroSlidesEnabled(nextState);
    refreshConfig();
    showToast(
      nextState
        ? 'Hero Slides enabled! Carousel is now active on the storefront.'
        : 'Hero Slides disabled! Carousel is now hidden from the storefront (optional mode).'
    );
  };

  const handleToggleSlideActive = async (id: string, currentTitle: string) => {
    const newState = await toggleHeroSlideActive(id);
    refreshConfig();
    showToast(
      newState
        ? `"${currentTitle}" is now visible on storefront`
        : `"${currentTitle}" is now hidden`
    );
  };

  const handleMoveUp = async (index: number) => {
    if (index === 0) return;
    await reorderHeroSlides(index, index - 1);
    refreshConfig();
  };

  const handleMoveDown = async (index: number) => {
    if (index === config.slides.length - 1) return;
    await reorderHeroSlides(index, index + 1);
    refreshConfig();
  };

  const handleDelete = (id: string, title: string) => {
    setConfirmAction({ type: 'delete', id, title });
  };

  const handleResetDefaults = () => {
    setConfirmAction({ type: 'reset' });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    if (confirmAction.type === 'delete') {
      await deleteHeroSlide(confirmAction.id);
      refreshConfig();
      showToast('Slide deleted');
    } else {
      await resetHeroSlidesToDefaults();
      refreshConfig();
      showToast('Reset to default cooperative templates');
    }
    setConfirmAction(null);
  };

  const openCreateModal = () => {
    setIsNew(true);
    setEditingSlide(null);
    setForm({
      title: 'Diwali Cold-Pressed Oils & Farm Ghee',
      subtitle: 'Pure wood-churned oils directly from local farming cooperative societies',
      badge: '⚡ FESTIVAL SPECIAL DEAL',
      badgeType: 'festive',
      discountText: 'FLAT 25% OFF',
      couponCode: 'FESTIVE25',
      imageUrl: HERO_IMAGE_PRESETS[0].url,
      targetUrl: '/products',
      gradient: HERO_GRADIENT_PRESETS[0].gradient,
      isActive: true,
    });
    setIsModalOpen(true);
  };

  const openEditModal = (slide: HeroSlide) => {
    setIsNew(false);
    setEditingSlide(slide);
    setForm({
      title: slide.title,
      subtitle: slide.subtitle,
      badge: slide.badge,
      badgeType: slide.badgeType || 'deal',
      discountText: slide.discountText,
      couponCode: slide.couponCode || '',
      imageUrl: slide.imageUrl,
      targetUrl: slide.targetUrl,
      gradient: slide.gradient || HERO_GRADIENT_PRESETS[0].gradient,
      isActive: slide.isActive,
    });
    setIsModalOpen(true);
  };

  const handleSaveSlide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      showToast('Please provide a slide headline', 'error');
      return;
    }

    if (isNew) {
      await createHeroSlide(form);
      showToast('New hero banner slide created and published!');
    } else if (editingSlide) {
      await updateHeroSlide(editingSlide.id, form);
      showToast('Hero banner slide updated successfully!');
    }

    setIsModalOpen(false);
    refreshConfig();
  };

  const handlePhotoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      const url = await uploadMarketingAsset(file, 'banners');
      setForm((prev) => ({ ...prev, imageUrl: url }));
      showToast('Photo uploaded successfully');
    } catch (err: any) {
      showToast(err.message || 'Could not upload photo', 'error');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* ======================================================== */}
      {/* MASTER TOGGLE & CONTROL HEADER                           */}
      {/* ======================================================== */}
      <div className="card p-5 border-emerald-200/80 bg-gradient-to-r from-emerald-50/70 via-white to-teal-50/70 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-2xs">
                <Sparkles className="h-4 w-4" />
              </span>
              <h2 className="text-lg font-black text-gray-900">
                Hero Banner Slides (Amazon-Style Carousel)
              </h2>
            </div>
            <p className="text-xs text-gray-600 max-w-xl">
              Showcase high-impact product offer cards, festive deals, discount tags, and copyable coupon codes.
              You can customize every slide or <strong>turn the entire carousel OFF</strong> to make it completely optional.
            </p>
          </div>

          {/* Master Enable/Disable Switch */}
          <div className="flex items-center gap-3 shrink-0 self-start sm:self-center bg-white p-2 rounded-2xl border border-gray-200 shadow-2xs">
            <div className="text-right">
              <div className="text-xs font-black text-gray-900">
                {config.enabled ? 'Storefront Carousel Active' : 'Storefront Carousel Disabled'}
              </div>
              <span
                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                  config.enabled
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : 'bg-gray-100 text-gray-600 border border-gray-300'
                }`}
              >
                {config.enabled ? '● Shown to Customers' : '○ Hidden (Optional)'}
              </span>
            </div>

            <button
              type="button"
              onClick={handleToggleEnabled}
              className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                config.enabled ? 'bg-emerald-600' : 'bg-gray-300'
              }`}
              role="switch"
              aria-checked={config.enabled}
              title={config.enabled ? 'Click to disable and hide carousel' : 'Click to enable and show carousel'}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                  config.enabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Action bar for adding and resetting */}
        <div className="mt-4 pt-4 border-t border-emerald-100/80 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-gray-600">
            <span>Total Slides: {config.slides.length}</span>
            <span>·</span>
            <span className="text-emerald-700 font-extrabold">
              Active: {config.slides.filter((s) => s.isActive).length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 transition shadow-2xs"
            >
              <RotateCcw className="h-3.5 w-3.5 text-gray-500" />
              <span>Reset to Defaults</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="btn-primary text-xs sm:text-sm flex items-center gap-1.5 py-1.5 px-3.5 shadow-sm"
            >
              <Plus className="h-4 w-4" />
              <span>Add New Hero Slide</span>
            </button>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* SLIDES LIST & REORDERING                                 */}
      {/* ======================================================== */}
      {config.slides.length === 0 ? (
        <div className="card p-10 text-center border-dashed border-gray-300 bg-white">
          <Sparkles className="h-10 w-10 text-gray-300 mx-auto mb-2" />
          <h3 className="text-base font-extrabold text-gray-800">No Hero Banner Slides Found</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
            Create your first custom offer slide or restore the default agricultural cooperative deals.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button onClick={openCreateModal} className="btn-primary text-xs py-2 px-4">
              <Plus className="h-4 w-4" /> Create First Slide
            </button>
            <button onClick={handleResetDefaults} className="btn-secondary text-xs py-2 px-4">
              <RotateCcw className="h-4 w-4" /> Restore Defaults
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {config.slides.map((slide, index) => {
            return (
              <div
                key={slide.id}
                className={`card p-4 transition-all border ${
                  slide.isActive
                    ? 'border-gray-200 hover:border-emerald-300 shadow-xs'
                    : 'border-gray-200 bg-gray-50/70 opacity-75'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left: Mini Visual Preview */}
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    {/* Color badge & photo */}
                    <div
                      className={`relative h-20 w-20 sm:h-22 sm:w-22 shrink-0 rounded-2xl p-1 shadow-md bg-gradient-to-br ${
                        slide.gradient || 'from-emerald-700 to-teal-900'
                      } overflow-hidden flex items-center justify-center`}
                      style={slide.bgColor && !slide.gradient ? { backgroundColor: slide.bgColor } : undefined}
                    >
                      <img
                        src={slide.imageUrl}
                        alt={slide.title}
                        className="h-full w-full object-cover rounded-xl border border-white/30"
                      />
                      <span className="absolute bottom-1 right-1 bg-black/60 text-white rounded-md p-0.5 text-[8px] font-mono">
                        #{index + 1}
                      </span>
                    </div>

                    {/* Meta info */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[9px] font-black uppercase">
                          <Flame className="h-2.5 w-2.5 text-amber-700" />
                          {slide.badge}
                        </span>

                        {slide.discountText && (
                          <span className="inline-block px-2 py-0.2 rounded bg-emerald-100 text-emerald-900 text-[9px] font-black">
                            {slide.discountText}
                          </span>
                        )}

                        {slide.couponCode && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.2 rounded bg-gray-900 text-amber-300 text-[10px] font-mono font-bold">
                            🏷️ {slide.couponCode}
                          </span>
                        )}

                        {slide.isActive ? (
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.2 rounded-full bg-emerald-50 text-emerald-700 text-[9px] font-bold border border-emerald-200">
                            <CheckCircle2 className="h-2.5 w-2.5" /> Active
                          </span>
                        ) : (
                          <span className="inline-block px-2 py-0.2 rounded-full bg-gray-200 text-gray-600 text-[9px] font-bold">
                            Hidden
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm sm:text-base font-extrabold text-gray-900 truncate">
                        {slide.title}
                      </h3>

                      <p className="text-xs text-gray-500 line-clamp-1">
                        {slide.subtitle}
                      </p>

                      <div className="text-[11px] text-gray-400 flex items-center gap-1 font-mono">
                        <span>Link:</span>
                        <span className="text-gray-600 truncate">{slide.targetUrl}</span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Controls & Actions */}
                  <div className="flex items-center gap-1.5 shrink-0 self-end lg:self-center border-t lg:border-t-0 pt-2 lg:pt-0 w-full lg:w-auto justify-end">
                    {/* Move Up/Down */}
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMoveUp(index)}
                      className="p-1.5 text-gray-500 hover:text-gray-800 disabled:opacity-30 disabled:hover:text-gray-500 rounded-lg hover:bg-gray-100 transition"
                      title="Move slide up"
                    >
                      <MoveUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={index === config.slides.length - 1}
                      onClick={() => handleMoveDown(index)}
                      className="p-1.5 text-gray-500 hover:text-gray-800 disabled:opacity-30 disabled:hover:text-gray-500 rounded-lg hover:bg-gray-100 transition"
                      title="Move slide down"
                    >
                      <MoveDown className="h-4 w-4" />
                    </button>

                    <div className="h-5 w-px bg-gray-200 mx-1" />

                    {/* Toggle Active */}
                    <button
                      type="button"
                      onClick={() => handleToggleSlideActive(slide.id, slide.title)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold transition border ${
                        slide.isActive
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200'
                      }`}
                      title={slide.isActive ? 'Hide slide from storefront' : 'Show slide on storefront'}
                    >
                      {slide.isActive ? <Eye className="h-3.5 w-3.5 text-emerald-600" /> : <EyeOff className="h-3.5 w-3.5" />}
                      <span>{slide.isActive ? 'Visible' : 'Hidden'}</span>
                    </button>

                    {/* Edit */}
                    <button
                      type="button"
                      onClick={() => openEditModal(slide)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-bold bg-white border border-gray-200 text-gray-700 hover:border-emerald-300 hover:text-emerald-700 hover:bg-emerald-50/50 transition shadow-2xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>

                    {/* Delete */}
                    <button
                      type="button"
                      onClick={() => handleDelete(slide.id, slide.title)}
                      className="p-1.5 text-red-500 hover:text-red-700 rounded-lg hover:bg-red-50 transition"
                      title="Delete slide"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ======================================================== */}
      {/* EDIT / CREATE HERO SLIDE MODAL                           */}
      {/* ======================================================== */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-fade-in"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl border border-gray-100 text-gray-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <Sparkles className="h-4 w-4" />
                </span>
                <h3 className="text-lg font-black text-gray-900">
                  {isNew ? 'Create New Hero Banner Slide' : 'Edit Hero Banner Slide'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSlide} className="mt-4 space-y-4">
              {/* LIVE PREVIEW BOX */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Real-Time Amazon-Style Card Preview:</span>
                </label>

                <div
                  className={`relative overflow-hidden rounded-2xl p-4 text-white shadow-md bg-gradient-to-br ${
                    form.gradient || 'from-emerald-700 to-teal-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[9px] font-black uppercase">
                          <Flame className="h-2.5 w-2.5 fill-amber-950 text-amber-950" />
                          {form.badge || 'PROMOTIONAL DEAL'}
                        </span>
                        {form.discountText && (
                          <span className="inline-block px-2 py-0.2 rounded bg-white/25 text-white text-[9px] font-black">
                            {form.discountText}
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm sm:text-base font-black text-white leading-tight">
                        {form.title || 'Slide Headline'}
                      </h4>
                      <p className="text-xs text-white/90 line-clamp-2">
                        {form.subtitle || 'Supporting offer description'}
                      </p>
                      {form.couponCode && (
                        <span className="inline-block px-2 py-0.5 rounded-lg bg-black/30 text-amber-300 font-mono text-[10px] font-bold">
                          🏷️ {form.couponCode}
                        </span>
                      )}
                    </div>

                    <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-xl bg-white p-1 shrink-0 shadow-md">
                      <img
                        src={form.imageUrl}
                        alt="Preview"
                        className="h-full w-full object-cover rounded-lg"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Title & Subtitle */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Slide Headline <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Fresh Harvest Grains & Cold-Pressed Oils"
                  className="input-field text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Subtitle / Society Description
                </label>
                <input
                  type="text"
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  placeholder="e.g. Direct from local farmer societies · 100% unadulterated purity"
                  className="input-field text-xs"
                />
              </div>

              {/* Badges & Discount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Badge Ribbon
                  </label>
                  <input
                    type="text"
                    value={form.badge}
                    onChange={(e) => setForm({ ...form, badge: e.target.value })}
                    placeholder="e.g. ⚡ FESTIVAL SPECIAL DEAL"
                    className="input-field text-xs"
                  />
                  {/* Preset Pills */}
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {BADGE_PRESETS.map((bp) => (
                      <button
                        key={bp.label}
                        type="button"
                        onClick={() => setForm({ ...form, badge: bp.label, badgeType: bp.type })}
                        className={`text-[9px] px-2 py-0.5 rounded-full font-bold transition ${
                          form.badge === bp.label
                            ? 'bg-amber-400 text-amber-950 font-black'
                            : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                        }`}
                      >
                        {bp.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Discount Tag / Offer Callout
                  </label>
                  <input
                    type="text"
                    value={form.discountText}
                    onChange={(e) => setForm({ ...form, discountText: e.target.value })}
                    placeholder="e.g. FLAT 25% OFF or SAVE ₹50"
                    className="input-field text-xs"
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {['FLAT 25% OFF', 'UP TO 30% OFF', 'SAVE ₹100', 'FREE DELIVERY'].map((dt) => (
                      <button
                        key={dt}
                        type="button"
                        onClick={() => setForm({ ...form, discountText: dt })}
                        className="text-[9px] px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 hover:bg-gray-200 font-bold"
                      >
                        {dt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Coupon Code & Target URL */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Coupon Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={form.couponCode}
                    onChange={(e) => setForm({ ...form, couponCode: e.target.value.toUpperCase() })}
                    placeholder="e.g. FESTIVE25"
                    className="input-field text-xs font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Target Destination URL
                  </label>
                  <input
                    type="text"
                    value={form.targetUrl}
                    onChange={(e) => setForm({ ...form, targetUrl: e.target.value })}
                    placeholder="/products or /stores"
                    className="input-field text-xs font-mono"
                  />
                </div>
              </div>

              {/* Color Gradient Theme Selection */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Background Color Gradient Theme
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {HERO_GRADIENT_PRESETS.map((preset) => {
                    const isSelected = form.gradient === preset.gradient;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setForm({ ...form, gradient: preset.gradient })}
                        className={`flex items-center gap-2 p-2 rounded-xl border text-left transition ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50/50 ring-2 ring-emerald-500/30'
                            : 'border-gray-200 hover:border-gray-300 bg-white'
                        }`}
                      >
                        <span
                          className={`h-5 w-5 rounded-lg shrink-0 shadow-xs bg-gradient-to-br ${preset.gradient}`}
                        />
                        <span className="text-[11px] font-bold text-gray-800 line-clamp-1">
                          {preset.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Product Offer Image */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Featured Product Offer Photo
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={form.imageUrl}
                    onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                    placeholder="https://images.unsplash.com/..."
                    className="input-field flex-1 text-xs"
                  />
                  <label className="btn-secondary text-xs shrink-0 flex items-center gap-1 cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{uploading ? 'Uploading...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      disabled={uploading}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Photo Presets */}
                <div className="mt-2">
                  <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                    Or select high-converting agriculture preset photo:
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                    {HERO_IMAGE_PRESETS.map((preset) => (
                      <button
                        key={preset.title}
                        type="button"
                        onClick={() => setForm({ ...form, imageUrl: preset.url })}
                        className={`h-12 w-12 rounded-xl shrink-0 overflow-hidden border-2 transition ${
                          form.imageUrl === preset.url
                            ? 'border-emerald-600 ring-2 ring-emerald-400'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                        title={preset.title}
                      >
                        <img src={preset.url} alt={preset.title} className="h-full w-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Active Toggle */}
              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="slideActiveToggle"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="rounded text-emerald-600 h-4 w-4 focus:ring-emerald-500"
                />
                <label htmlFor="slideActiveToggle" className="text-xs font-bold text-gray-800 cursor-pointer">
                  Publish this slide immediately (Active on storefront)
                </label>
              </div>

              {/* Modal Actions */}
              <div className="mt-6 pt-4 border-t border-gray-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="btn-secondary text-xs sm:text-sm py-2 px-4"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary text-xs sm:text-sm py-2 px-5 flex items-center gap-1.5 font-bold shadow-md"
                >
                  <Check className="h-4 w-4" />
                  <span>{isNew ? 'Create & Publish Slide' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-app Confirmation Dialog */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in"
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="card max-w-sm w-full p-6 bg-white shadow-2xl border border-gray-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-gray-900">
              {confirmAction.type === 'delete' ? 'Delete Hero Slide?' : 'Restore Default Offer Slides?'}
            </h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              {confirmAction.type === 'delete'
                ? `Are you sure you want to remove "${confirmAction.title}" from the storefront carousel for all users?`
                : 'This will restore the 4 standard cooperative offer slides and enable the storefront carousel.'}
            </p>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="btn-secondary flex-1 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className={`flex-1 py-2 text-xs font-bold text-white rounded-xl transition cursor-pointer ${
                  confirmAction.type === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {confirmAction.type === 'delete' ? 'Delete Slide' : 'Restore Defaults'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
