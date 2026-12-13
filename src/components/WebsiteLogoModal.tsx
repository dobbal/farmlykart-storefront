import { useState, useEffect, type ChangeEvent } from 'react';
import {
  X, Upload, Globe, Eye, RotateCcw,
  Sparkles, CheckCircle2, Image as ImageIcon,
  Search
} from 'lucide-react';
import {
  getWebsiteLogo,
  setWebsiteLogo,
  resetWebsiteLogo,
  PRESET_BRAND_LOGOS,
  DEFAULT_WEBSITE_LOGO,
} from '@/lib/branding';
import { useToast } from '@/context/ToastContext';
import { uploadMarketingAsset } from '@/lib/storage';

interface WebsiteLogoModalProps {
  open: boolean;
  onClose: () => void;
}

export function WebsiteLogoModal({ open, onClose }: WebsiteLogoModalProps) {
  const { showToast } = useToast();
  const [logoInput, setLogoInput] = useState<string>(getWebsiteLogo());
  const [activeTab, setActiveTab] = useState<'upload' | 'presets'>('upload');
  const [uploading, setUploading] = useState<boolean>(false);
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setLogoInput(getWebsiteLogo());
      setSavedSuccess(false);
    }
  }, [open]);

  if (!open) return null;

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      // Try uploading to cloud storage
      try {
        const url = await uploadMarketingAsset(file, 'stores');
        setLogoInput(url);
        showToast('Logo uploaded successfully');
      } catch {
        // Fallback to instant base64 reader if storage bucket isn't active
        const reader = new FileReader();
        reader.onload = (e) => {
          const res = e.target?.result as string;
          if (res) {
            setLogoInput(res);
            showToast('Logo loaded and ready to apply');
          }
        };
        reader.readAsDataURL(file);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to process logo file', 'error');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  const handleApply = () => {
    if (!logoInput.trim()) {
      showToast('Please provide a logo URL or pick a preset', 'error');
      return;
    }
    setWebsiteLogo(logoInput.trim());
    setSavedSuccess(true);
    showToast('Website logo & browser search tab icon updated!');
    setTimeout(() => {
      onClose();
    }, 900);
  };

  const handleReset = () => {
    resetWebsiteLogo();
    setLogoInput(DEFAULT_WEBSITE_LOGO);
    setSavedSuccess(true);
    showToast('Reset to original FarmlyKart brand logo');
    setTimeout(() => {
      onClose();
    }, 700);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 sm:p-7 shadow-2xl border border-gray-100 text-gray-900 animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-100 shadow-2xs">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-950">
                Website Logo & Browser Search Tab Icon
              </h2>
              <p className="text-xs text-gray-500">
                Add your official logo to display on the website and in the browser's search tab (Favicon)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* ======================================================== */}
        {/* REAL-TIME PREVIEWS SECTION                              */}
        {/* ======================================================== */}
        <div className="mt-5 space-y-4">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5 text-emerald-600" />
            <span>Live Rendering Previews</span>
          </p>

          {/* 1. Browser Tab Mockup */}
          <div className="rounded-2xl border border-gray-200 bg-gray-100 p-3 shadow-inner">
            <div className="flex items-center gap-1.5 mb-2 px-1">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <span className="text-[10px] font-medium text-gray-500 ml-2">Browser Window</span>
            </div>
            <div className="flex items-center">
              {/* Tab Item */}
              <div className="flex items-center gap-2 max-w-xs bg-white rounded-t-xl px-3 py-2 text-xs font-medium text-gray-800 shadow-xs border-t border-x border-gray-200 -mb-3 z-10">
                <div className="flex h-4 w-4 shrink-0 items-center justify-center rounded overflow-hidden">
                  <img
                    src={logoInput}
                    alt="Tab Favicon"
                    className="h-full w-full object-contain"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = DEFAULT_WEBSITE_LOGO;
                    }}
                  />
                </div>
                <span className="truncate text-xs font-semibold text-gray-900">
                  FarmlyKart — Fresh Groceries
                </span>
                <X className="h-3 w-3 text-gray-400 shrink-0 ml-auto" />
              </div>
              <div className="text-[10px] text-gray-400 ml-4 hidden sm:inline">
                Favicon displays right here in the user's browser search tab
              </div>
            </div>
          </div>

          {/* 2. Google Search Result Snippet Mockup */}
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2 flex items-center gap-1">
              <Search className="h-3 w-3 text-blue-500" />
              <span>Search Engine Results Preview</span>
            </p>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-100 border border-gray-200 overflow-hidden shrink-0">
                  <img
                    src={logoInput}
                    alt="Search icon"
                    className="h-4 w-4 object-contain"
                  />
                </div>
                <div>
                  <p className="text-xs font-semibold text-gray-800">FarmlyKart</p>
                  <p className="text-[10px] text-gray-400 leading-none">https://farmlykart.in</p>
                </div>
              </div>
              <h3 className="text-sm font-semibold text-blue-800 hover:underline cursor-pointer pt-1">
                FarmlyKart — Fresh Produce Directly from Local Farmers & Cooperatives
              </h3>
              <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                Connect directly with local farming societies and verified farmer cooperatives. Fresh vegetables, organic grains, and same-day delivery.
              </p>
            </div>
          </div>
        </div>

        {/* ======================================================== */}
        {/* LOGO INPUT & PRESETS                                    */}
        {/* ======================================================== */}
        <div className="mt-6">
          <div className="flex items-center gap-2 border-b border-gray-200 pb-2">
            <button
              type="button"
              onClick={() => setActiveTab('upload')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === 'upload'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              Upload or Paste URL
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('presets')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === 'presets'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              Curated Farmer Brand Presets
            </button>
          </div>

          {activeTab === 'upload' ? (
            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Upload Logo File (PNG, JPG, SVG, WebP up to 5 MB)
                </label>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 p-4 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100/60">
                  <Upload className="h-4 w-4 text-emerald-600" />
                  <span>{uploading ? 'Processing Image...' : 'Choose image file from computer'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/svg+xml,image/webp"
                    className="hidden"
                    onChange={handleFileUpload}
                    disabled={uploading}
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Or Paste Logo Image URL
                </label>
                <div className="relative">
                  <input
                    type="url"
                    value={logoInput}
                    onChange={(e) => setLogoInput(e.target.value)}
                    placeholder="https://example.com/logo.png or /favicon.svg"
                    className="input-field text-xs !pl-9"
                  />
                  <ImageIcon className="h-4 w-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
                <p className="mt-1 text-[11px] text-gray-400">
                  Tip: A square 1:1 image with transparent or white background renders sharpest in the browser tab.
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3">
              {PRESET_BRAND_LOGOS.map((preset) => {
                const isSelected = logoInput === preset.url;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setLogoInput(preset.url)}
                    className={`p-3 rounded-2xl text-left border transition-all ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/70 shadow-sm ring-2 ring-emerald-500/20'
                        : 'border-gray-200 bg-white hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl overflow-hidden bg-gray-50 border border-gray-100">
                        <img src={preset.url} alt={preset.name} className="h-full w-full object-contain" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-gray-900 truncate">{preset.name}</p>
                        <p className="text-[10px] text-gray-500 line-clamp-1">{preset.description}</p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* ======================================================== */}
        {/* ACTIONS & FOOTER                                        */}
        {/* ======================================================== */}
        <div className="mt-7 flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-gray-100">
          <button
            type="button"
            onClick={handleReset}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-100 transition"
          >
            <RotateCcw className="h-3.5 w-3.5 text-gray-400" />
            <span>Reset to Default</span>
          </button>

          <div className="w-full sm:w-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none btn-secondary text-xs !py-2.5"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-md hover:bg-emerald-700 transition active:scale-95"
            >
              {savedSuccess ? (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Applied!</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 text-emerald-200" />
                  <span>Apply to Website & Browser Tab</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
