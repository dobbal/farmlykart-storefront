import { useState, useEffect, useRef } from 'react';
import { X, Printer, MapPin, Phone, MessageCircle, Star } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Store, Product } from '@/lib/types';
import { formatCurrency } from '@/lib/format';
import { generateQRCodeDataURL, getStoreUrl } from '@/lib/share';

interface BrochureModalProps {
  open: boolean;
  onClose: () => void;
  store: Store;
}

export function BrochureModal({ open, onClose, store }: BrochureModalProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [qrUrl, setQrUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const printRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    Promise.all([
      supabase.from('products').select('*').eq('store_id', store.id).eq('is_active', true).order('name').limit(6),
      generateQRCodeDataURL(getStoreUrl(store.name), 200),
    ]).then(([prodResult, qr]) => {
      setProducts(prodResult.data || []);
      setQrUrl(qr);
      setLoading(false);
    });
  }, [open, store]);

  if (!open) return null;

  const handlePrint = () => {
    const content = printRef.current;
    if (!content) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!iframeDoc) {
      document.body.removeChild(iframe);
      return;
    }

    const htmlEl = iframeDoc.documentElement;
    while (htmlEl.firstChild) htmlEl.removeChild(htmlEl.firstChild);

    const head = iframeDoc.createElement('head');
    const titleEl = iframeDoc.createElement('title');
    titleEl.textContent = `${store.name} - Brochure`;
    head.appendChild(titleEl);

    const metaViewport = iframeDoc.createElement('meta');
    metaViewport.name = 'viewport';
    metaViewport.content = 'width=device-width, initial-scale=1';
    head.appendChild(metaViewport);

    const styleEl = iframeDoc.createElement('style');
    styleEl.textContent = `
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1a1a1a; padding: 24px; max-width: 600px; margin: 0 auto; }
      img { max-width: 100%; }
      @media print { body { padding: 12px; } .no-print { display: none; } }
    `;
    head.appendChild(styleEl);

    // Copy active Tailwind / app stylesheets cleanly so the brochure prints with identical styling
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
      head.appendChild(iframeDoc.importNode(node, true));
    });

    const body = iframeDoc.createElement('body');
    body.appendChild(iframeDoc.importNode(content, true));

    htmlEl.appendChild(head);
    htmlEl.appendChild(body);

    const cleanup = () => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        window.setTimeout(cleanup, 1000);
      }
    }, 300);
  };

  const handleDownload = () => {
    handlePrint();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in" onClick={onClose}>
      <div className="card w-full max-w-md max-h-[90vh] overflow-y-auto p-5 animate-scale-in" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-gray-900">Digital Brochure</h3>
          <button onClick={onClose} className="text-gray-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-emerald-600 border-t-transparent" />
          </div>
        ) : (
          <>
            {/* Brochure preview */}
            <div ref={printRef} className="rounded-2xl border border-gray-200 p-4 bg-white">
              {/* Cover */}
              {store.banner_url ? (
                <img src={store.banner_url} alt="" className="w-full h-24 rounded-xl object-cover mb-3" />
              ) : (
                <div className="w-full h-24 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 mb-3" />
              )}

              {/* Header */}
              <div className="flex items-center gap-3 mb-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-xl font-bold text-emerald-600 overflow-hidden">
                  {store.logo_url ? (
                    <img src={store.logo_url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    store.name[0]
                  )}
                </div>
                <div>
                  <p className="text-lg font-extrabold text-emerald-800">{store.name}</p>
                  {store.rating > 0 && (
                    <p className="text-sm text-amber-500 font-bold flex items-center gap-1">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> {store.rating.toFixed(1)} ({store.rating_count} ratings)
                    </p>
                  )}
                  <p className="text-xs text-gray-500 line-clamp-1">{store.description}</p>
                </div>
              </div>

              {/* Contact info */}
              <div className="mb-4 space-y-1">
                <p className="text-sm font-bold text-emerald-700 border-b border-emerald-100 pb-1 mb-1.5">Contact & Address</p>
                <div className="flex items-start gap-1.5 text-xs text-gray-600">
                  <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <span>{store.address}, {store.city}, {store.state} {store.pincode}</span>
                </div>
                {store.phone && (
                  <div className="flex items-center gap-1.5 text-xs text-gray-600">
                    <Phone className="h-3.5 w-3.5 shrink-0" />
                    <span>{store.phone}</span>
                  </div>
                )}
                {store.whatsapp_number && (
                  <div className="flex items-center gap-1.5 text-xs text-gray-600">
                    <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#25D366]" />
                    <span>WhatsApp: {store.whatsapp_number}</span>
                  </div>
                )}
              </div>

              {/* Top products */}
              {products.length > 0 && (
                <div className="mb-4">
                  <p className="text-sm font-bold text-emerald-700 border-b border-emerald-100 pb-1 mb-2">Top Products</p>
                  <div className="grid grid-cols-2 gap-2">
                    {products.map((p) => (
                      <div key={p.id} className="flex items-center gap-2 rounded-lg border border-gray-100 p-2">
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-gray-50">
                          {p.image_url ? (
                            <img src={p.image_url} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-sm font-bold text-gray-200">{p.name[0]}</div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{p.name}</p>
                          <p className="text-sm font-bold text-emerald-600">{formatCurrency(p.price)}</p>
                          <p className="text-[10px] text-gray-400">{p.unit}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* QR footer */}
              <div className="flex items-center gap-4 pt-3 border-t-2 border-emerald-100">
                {qrUrl && <img src={qrUrl} alt="QR Code" className="h-24 w-24" />}
                <div>
                  <p className="text-sm font-bold text-emerald-800">Scan to visit our store</p>
                  <p className="text-xs text-gray-500 mt-0.5">Fresh products from local farmers</p>
                  <p className="text-xs text-gray-400 mt-1">FarmlyKart - Direct from Farming Societies</p>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="mt-4 flex gap-3">
              <button onClick={handleDownload} className="btn-primary flex-1">
                <Printer className="h-4 w-4" /> Print / Save as PDF
              </button>
            </div>
            <p className="mt-2 text-center text-xs text-gray-400">
              Use browser's "Save as PDF" in the print dialog to download
            </p>
          </>
        )}
      </div>
    </div>
  );
}
