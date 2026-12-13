import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe, Check, ChevronDown, Sparkles, X, Languages } from 'lucide-react';
import { SUPPORTED_LANGUAGES, type LanguageOption } from '@/i18n';

interface LanguageSwitcherProps {
  variant?: 'navbar' | 'pill' | 'card' | 'quick-bar';
  className?: string;
}

export function LanguageSwitcher({ variant = 'navbar', className = '' }: LanguageSwitcherProps) {
  const { i18n, t } = useTranslation();
  const [modalOpen, setModalOpen] = useState(false);
  const currentLang = i18n.language || 'te';

  const currentOption =
    SUPPORTED_LANGUAGES.find((l) => l.code === currentLang) ||
    SUPPORTED_LANGUAGES[0];

  const handleSelectLanguage = (code: string) => {
    i18n.changeLanguage(code);
    setModalOpen(false);
  };

  // Quick horizontal bar variant (ideal for top of home page or footer)
  if (variant === 'quick-bar') {
    return (
      <div className={`flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1.5 ${className}`}>
        <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-1 rounded-xl shrink-0">
          <Languages className="h-3.5 w-3.5 text-emerald-600" />
          <span>{t('nav.language')}:</span>
        </div>
        {SUPPORTED_LANGUAGES.map((lang) => {
          const isSelected = lang.code === currentLang;
          return (
            <button
              key={lang.code}
              type="button"
              onClick={() => handleSelectLanguage(lang.code)}
              className={`shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold transition-all ${
                isSelected
                  ? 'bg-emerald-600 text-white shadow-xs scale-102'
                  : 'bg-white text-gray-700 border border-gray-200 hover:border-emerald-300'
              }`}
            >
              <span>{lang.nativeName}</span>
              {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
            </button>
          );
        })}
      </div>
    );
  }

  // Pill variant
  if (variant === 'pill') {
    return (
      <>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-gray-200 hover:border-emerald-400 text-xs font-bold text-gray-800 shadow-2xs transition-all hover:bg-emerald-50/50 active:scale-95 ${className}`}
          title={t('nav.selectLanguage')}
        >
          <Globe className="h-3.5 w-3.5 text-emerald-600" />
          <span>{currentOption.nativeName}</span>
          <ChevronDown className="h-3 w-3 text-gray-400" />
        </button>

        {modalOpen && (
          <LanguageModal
            isOpen={modalOpen}
            onClose={() => setModalOpen(false)}
            currentLang={currentLang}
            onSelect={handleSelectLanguage}
          />
        )}
      </>
    );
  }

  const toggleLanguage = () => {
    const nextLang = currentLang === 'te' ? 'en' : 'te';
    i18n.changeLanguage(nextLang);
  };

  // Navbar button variant (direct one-tap toggle between Telugu and English)
  return (
    <>
      <button
        type="button"
        onClick={toggleLanguage}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all border border-emerald-200/90 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-950 active:scale-95 cursor-pointer shadow-2xs ${className}`}
        aria-label="Switch between Telugu and English"
        title="Tap to switch between Telugu and English"
      >
        <Globe className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        <span className="font-extrabold text-[11px] text-emerald-900">
          {currentOption.nativeName}
        </span>
        <span className="text-[10px] font-bold text-emerald-700 bg-white px-1.5 py-0.5 rounded-md border border-emerald-200 shadow-2xs">
          {currentLang === 'te' ? 'EN' : 'తెలుగు'}
        </span>
      </button>

      {modalOpen && (
        <LanguageModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          currentLang={currentLang}
          onSelect={handleSelectLanguage}
        />
      )}
    </>
  );
}

interface LanguageModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentLang: string;
  onSelect: (code: string) => void;
}

export function LanguageModal({ isOpen, onClose, currentLang, onSelect }: LanguageModalProps) {
  const { t } = useTranslation();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-gray-100 overflow-hidden animate-slide-up sm:animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Decorative Top Accent */}
        <div className="h-1.5 w-full bg-gradient-to-r from-emerald-600 via-teal-500 to-amber-500" />

        {/* Modal Header */}
        <div className="p-5 border-b border-gray-100 bg-gradient-to-b from-emerald-50/40 to-white">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
                <Globe className="h-5 w-5" />
              </div>
              <div>
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100/80 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                  <Sparkles className="h-2.5 w-2.5 text-emerald-600" />
                  <span>{t('languageModal.title')}</span>
                </div>
                <h2 className="text-base font-extrabold text-gray-900 mt-0.5">
                  భాషను ఎంచుకోండి / Select Language
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <p className="mt-2 text-xs text-gray-600 leading-relaxed">
            {t('languageModal.subtitle')}
          </p>
        </div>

        {/* Languages Selection List */}
        <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto">
          {SUPPORTED_LANGUAGES.map((lang: LanguageOption) => {
            const isSelected = lang.code === currentLang;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => onSelect(lang.code)}
                className={`w-full flex items-center justify-between p-3.5 rounded-2xl border text-left transition-all active:scale-[0.99] ${
                  isSelected
                    ? 'border-emerald-600 bg-emerald-50/80 shadow-xs ring-1 ring-emerald-500'
                    : 'border-gray-200 bg-white hover:border-emerald-300 hover:bg-gray-50/80'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-bold text-sm transition-colors ${
                      isSelected
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {lang.code.toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-sm text-gray-900 tracking-tight">
                        {lang.nativeName}
                      </span>
                      <span className="text-xs text-gray-400 font-medium">
                        ({lang.name})
                      </span>
                      {lang.badge && (
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-[9px] font-black text-amber-900 border border-amber-200">
                          {lang.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 truncate mt-0.5">
                      {lang.description}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 pl-2">
                  {isSelected ? (
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white shadow-2xs">
                      <Check className="h-4 w-4 stroke-[3]" />
                    </div>
                  ) : (
                    <div className="h-5 w-5 rounded-full border-2 border-gray-300" />
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-gray-100 bg-gray-50 flex items-center justify-between gap-3">
          <p className="text-[11px] text-gray-500">
            {t('languageModal.activeNotice')}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs active:scale-95"
          >
            {t('languageModal.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
