import { useState, useEffect, useRef } from 'react';
import { X, MessageCircle, Facebook, Send, Link2, Check, Share2 } from 'lucide-react';
import {
  shareOnWhatsApp,
  shareOnFacebook,
  shareOnTelegram,
  copyToClipboard,
  webShare,
} from '@/lib/share';
import { useToast } from '@/context/ToastContext';

interface ShareSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  message: string;
  url: string;
}

export function ShareSheet({ open, onClose, title, message, url }: ShareSheetProps) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setCopied(false);
    }
  }, [open]);

  if (!open) return null;

  const handleWhatsApp = () => {
    shareOnWhatsApp(message, url);
    onClose();
  };

  const handleFacebook = () => {
    shareOnFacebook(url);
    onClose();
  };

  const handleTelegram = () => {
    shareOnTelegram(message, url);
    onClose();
  };

  const handleCopy = async () => {
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopied(true);
      showToast('Link copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } else {
      showToast('Failed to copy link', 'error');
    }
  };

  const handleNativeShare = async () => {
    const shared = await webShare(title, message, url);
    if (!shared) {
      handleWhatsApp();
    }
    onClose();
  };

  const shareOptions = [
    { label: 'WhatsApp', icon: MessageCircle, color: 'bg-[#25D366] text-white', onClick: handleWhatsApp },
    { label: 'Facebook', icon: Facebook, color: 'bg-[#1877F2] text-white', onClick: handleFacebook },
    { label: 'Telegram', icon: Send, color: 'bg-[#0088CC] text-white', onClick: handleTelegram },
    { label: copied ? 'Copied!' : 'Copy Link', icon: copied ? Check : Link2, color: copied ? 'bg-emerald-600 text-white' : 'bg-gray-600 text-white', onClick: handleCopy },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 animate-fade-in" onClick={onClose}>
      <div
        ref={sheetRef}
        className="w-full max-w-md bg-white rounded-t-3xl p-5 animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-gray-900">Share {title}</h3>
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 text-gray-500">
            <X className="h-5 w-5" />
          </button>
        </div>

        {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
          <button
            onClick={handleNativeShare}
            className="btn-primary w-full mb-3"
          >
            <Share2 className="h-4 w-4" /> Share via...
          </button>
        )}

        <div className="grid grid-cols-4 gap-3">
          {shareOptions.map((opt) => (
            <button
              key={opt.label}
              onClick={opt.onClick}
              className="flex flex-col items-center gap-2"
            >
              <div className={`flex h-14 w-14 items-center justify-center rounded-2xl ${opt.color} transition-all duration-200 active:scale-90 shadow-sm`}>
                <opt.icon className="h-6 w-6" />
              </div>
              <span className="text-[11px] font-medium text-gray-600 text-center leading-tight">{opt.label}</span>
            </button>
          ))}
        </div>

        <div className="mt-4 rounded-xl bg-gray-50 p-3">
          <p className="text-xs text-gray-400 mb-1">Share link</p>
          <p className="text-xs font-medium text-gray-700 truncate">{url}</p>
        </div>
      </div>
    </div>
  );
}
