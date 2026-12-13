import { useState, useEffect } from 'react';
import { X, Download } from 'lucide-react';
import { generateQRCodeDataURL } from '@/lib/share';

interface QRCodeModalProps {
  open: boolean;
  onClose: () => void;
  url: string;
  title: string;
  subtitle?: string;
}

export function QRCodeModal({ open, onClose, url, title, subtitle }: QRCodeModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    generateQRCodeDataURL(url, 320)
      .then((dataUrl) => {
        setQrDataUrl(dataUrl);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [open, url]);

  if (!open) return null;

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `qr-${title.toLowerCase().replace(/\s+/g, '-')}.png`;
    link.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in" onClick={onClose}>
      <div className="card w-full max-w-xs p-5 animate-scale-in" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-gray-900">QR Code</h3>
          <button onClick={onClose} className="text-gray-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3">
          <div className="rounded-2xl border-2 border-emerald-100 bg-white p-4">
            {loading ? (
              <div className="flex h-64 w-64 items-center justify-center">
                <div className="animate-spin rounded-full h-8 w-8 border-2 border-emerald-600 border-t-transparent" />
              </div>
            ) : (
              <img src={qrDataUrl} alt="QR Code" className="h-64 w-64" />
            )}
          </div>

          <div className="text-center">
            <p className="font-bold text-gray-900 text-sm">{title}</p>
            {subtitle && <p className="text-xs text-gray-400 mt-0.5">{subtitle}</p>}
          </div>

          <p className="text-[11px] text-gray-400 text-center leading-relaxed">
            Scan to open this page directly. Print and display at shop entrance, on visiting cards, or exhibition banners.
          </p>

          <button
            onClick={handleDownload}
            disabled={loading || !qrDataUrl}
            className="btn-primary w-full"
          >
            <Download className="h-4 w-4" /> Download QR
          </button>
        </div>
      </div>
    </div>
  );
}
