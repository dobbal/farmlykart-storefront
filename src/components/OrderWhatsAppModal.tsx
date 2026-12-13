import React, { useState, useEffect, useCallback } from 'react';
import {
  MessageCircle,
  X,
  Copy,
  Check,
  ExternalLink,
  Package,
  Truck,
  ShoppingBag,
  PartyPopper,
  RotateCcw,
  ShieldCheck,
  Info,
} from 'lucide-react';
import type { Order, Store, OrderItem } from '../lib/types';
import {
  formatWhatsAppPhoneNumber,
  getWhatsAppUrl,
  buildCustomerConfirmationWhatsAppMessage,
  buildCustomerDispatchWhatsAppMessage,
  buildCustomerPickupReadyWhatsAppMessage,
  buildCustomerDeliveryCompletedWhatsAppMessage,
  getPartnerTrackingUrl,
} from '../lib/deliveryPartners';

export type WhatsAppTemplateType = 'confirmation' | 'dispatch' | 'pickup' | 'delivered';

interface OrderWhatsAppModalProps {
  order: Order | null;
  store?: Store | null;
  items?: OrderItem[];
  initialTemplate?: WhatsAppTemplateType;
  onClose: () => void;
  onMessageSent?: () => void;
}

export const OrderWhatsAppModal: React.FC<OrderWhatsAppModalProps> = ({
  order,
  store,
  items,
  initialTemplate,
  onClose,
  onMessageSent,
}) => {
  // Determine smart default template
  const getDefaultTemplate = (): WhatsAppTemplateType => {
    if (initialTemplate) return initialTemplate;
    if (order?.status === 'delivered') return 'delivered';
    if (order?.status === 'out_for_delivery' || order?.tracking_number || order?.delivery_partner) {
      return 'dispatch';
    }
    return 'confirmation';
  };

  const [activeTemplate, setActiveTemplate] = useState<WhatsAppTemplateType>(getDefaultTemplate());
  const [messageText, setMessageText] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  // Generate message based on template
  const generateTemplateMessage = useCallback(
    (template: WhatsAppTemplateType): string => {
      if (!order) return '';
      const partnerUrl = order.tracking_number
        ? order.tracking_url || getPartnerTrackingUrl(order.delivery_partner || 'shadowfax', order.tracking_number)
        : undefined;

      switch (template) {
        case 'confirmation':
          return buildCustomerConfirmationWhatsAppMessage(order, store, items);
        case 'dispatch':
          return buildCustomerDispatchWhatsAppMessage(order, store, partnerUrl);
        case 'pickup':
          return buildCustomerPickupReadyWhatsAppMessage(order, store);
        case 'delivered':
          return buildCustomerDeliveryCompletedWhatsAppMessage(order, store);
        default:
          return buildCustomerConfirmationWhatsAppMessage(order, store, items);
      }
    },
    [order, store, items]
  );

  // Sync message when template changes or order loads
  useEffect(() => {
    if (order) {
      setMessageText(generateTemplateMessage(activeTemplate));
    }
  }, [activeTemplate, order, generateTemplateMessage]);

  if (!order) return null;

  const cleanPhone = formatWhatsAppPhoneNumber(order.customer_phone);
  const waUrl = getWhatsAppUrl(order.customer_phone, messageText);


  const handleCopy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(messageText);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = messageText;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy message:', err);
    }
  };

  const handleSendWhatsApp = () => {
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    if (onMessageSent) {
      onMessageSent();
    }
  };

  const resetToTemplate = () => {
    setMessageText(generateTemplateMessage(activeTemplate));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl space-y-4 my-6 border border-gray-100">
        {/* Header */}
        <div className="flex items-start justify-between pb-3 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#25D366]/15 text-[#25D366] shadow-2xs">
              <MessageCircle className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-black text-gray-900">WhatsApp Customer</h3>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                  Direct Store Alert
                </span>
              </div>
              <p className="text-xs text-gray-500">
                Order <span className="font-bold text-gray-800">#{order.order_number}</span> •{' '}
                <span className="text-gray-700">{order.customer_name}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Customer Phone Bar */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-emerald-50/70 border border-emerald-100 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-2 w-2 rounded-full bg-[#25D366] animate-pulse shrink-0" />
            <span className="text-gray-600 font-medium shrink-0">Customer Mobile:</span>
            <span className="font-mono font-bold text-gray-900 truncate">
              {order.customer_phone || 'No phone'}
            </span>
            {cleanPhone && (
              <span className="font-mono text-[10px] text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded">
                +{cleanPhone}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {order.delivery_otp && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-black text-amber-900 bg-amber-100 px-2 py-0.5 rounded-lg border border-amber-200">
                <ShieldCheck className="h-3 w-3 text-amber-700" /> OTP: {order.delivery_otp}
              </span>
            )}
          </div>
        </div>

        {/* Scheduled Batch Delivery Notice */}
        <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50/80 border border-amber-200 text-[11px] text-amber-900">
          <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <span className="font-bold">Scheduled Batch Delivery:</span> Produce is delivered in coordinated farm batches. Please confirm your planned dispatch slot or delivery window in this WhatsApp conversation.
            {order.delivery_payment_mode && (
              <span className="ml-1 font-semibold text-emerald-800">
                • Mode: {order.delivery_payment_mode === 'shared' ? 'Shared Cooperative Delivery' : order.delivery_payment_mode === 'full' ? 'Dedicated Full Delivery' : order.delivery_payment_mode === 'pickup' ? 'Store Pickup' : order.delivery_charge === 0 ? 'Free Delivery' : 'Direct Farm Delivery'}
              </span>
            )}
          </p>
        </div>

        {/* Template Selector Tabs */}
        <div>
          <label className="block text-xs font-bold text-gray-700 mb-1.5">
            Select Message Template:
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTemplate('confirmation')}
              className={`flex flex-col items-center justify-center p-2 rounded-xl border text-xs font-bold transition ${
                activeTemplate === 'confirmation'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              <Package className="h-4 w-4 mb-0.5" />
              <span>Confirmation</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTemplate('dispatch')}
              className={`flex flex-col items-center justify-center p-2 rounded-xl border text-xs font-bold transition ${
                activeTemplate === 'dispatch'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              <Truck className="h-4 w-4 mb-0.5" />
              <span>Dispatch & ETA</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTemplate('pickup')}
              className={`flex flex-col items-center justify-center p-2 rounded-xl border text-xs font-bold transition ${
                activeTemplate === 'pickup'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              <ShoppingBag className="h-4 w-4 mb-0.5" />
              <span>Pickup Ready</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTemplate('delivered')}
              className={`flex flex-col items-center justify-center p-2 rounded-xl border text-xs font-bold transition ${
                activeTemplate === 'delivered'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              <PartyPopper className="h-4 w-4 mb-0.5" />
              <span>Delivered</span>
            </button>
          </div>
        </div>

        {/* Message Editor Area */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-gray-500">
            <span className="font-semibold text-gray-700 flex items-center gap-1">
              Message Preview & Edit:
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetToTemplate}
                className="text-[11px] text-gray-500 hover:text-emerald-700 flex items-center gap-1 transition"
                title="Reset to default template"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
              <span className="text-[11px] text-gray-400 font-mono">
                {messageText.length} chars
              </span>
            </div>
          </div>

          <textarea
            rows={8}
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            className="w-full rounded-2xl border border-gray-300 p-3.5 text-xs font-sans text-gray-800 leading-relaxed focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 shadow-inner resize-y"
            placeholder="Type your WhatsApp message..."
          />

          <div className="flex items-center justify-between text-[11px] text-gray-400 pt-0.5">
            <span className="flex items-center gap-1">
              <Info className="h-3 w-3 text-gray-400" />
              Use *bold*, _italics_, and line breaks for styling.
            </span>
            {order.tracking_number && (
              <span className="text-emerald-700 font-medium">
                Includes Waybill #{order.tracking_number}
              </span>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100 flex-wrap">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition shadow-2xs"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                <span className="text-emerald-700">Copied to Clipboard!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-gray-500" />
                <span>Copy Text</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary text-xs px-4 py-2"
            >
              Cancel
            </button>

            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleSendWhatsApp}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-extrabold rounded-xl text-white bg-[#25D366] hover:bg-[#20ba5a] active:scale-95 shadow-md shadow-emerald-500/20 transition"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Send via WhatsApp</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
