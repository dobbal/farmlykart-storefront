import { useEffect, useState } from 'react';
import {
  Mail,
  Send,
  X,
  Loader2,
  ShieldCheck,
  CheckCircle2,
  Save,
  ArrowLeft,
  AlertTriangle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  initGmailAuth,
  signInWithGoogleForGmail,
  getGmailAccessToken,
} from '@/lib/gmailAuth';
import { sendGmailMessage, createGmailDraft } from '@/lib/gmailApi';
import { GoogleSignInButton } from '@/components/GoogleSignInButton';
import { formatCurrency } from '@/lib/format';
import {
  ORDER_STATUS_LABELS,
  type Order,
  type OrderItem,
  type OrderStatus,
  type Store,
} from '@/lib/types';

interface OrderGmailModalProps {
  order: Order;
  store?: Store;
  items?: OrderItem[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

function buildOrderEmailBody(order: Order, store?: Store, items: OrderItem[] = []): string {
  const itemLines =
    items.length > 0
      ? items
          .map(
            (item) =>
              `- ${item.product_name} x ${item.quantity} ${item.unit}: ${formatCurrency(item.line_total)}`
          )
          .join('\n')
      : '- Order line items available in the FarmlyKart admin portal';

  return [
    `FarmlyKart Order Summary — #${order.order_number}`,
    store?.name ? `Store: ${store.name}` : '',
    `Status: ${ORDER_STATUS_LABELS[order.status as OrderStatus] || order.status}`,
    '',
    `Customer: ${order.customer_name}`,
    `Phone: ${order.customer_phone}`,
    `Delivery Address: ${order.customer_address}`,
    order.customer_pincode ? `Pincode: ${order.customer_pincode}` : '',
    order.delivery_partner
      ? `Delivery Partner: ${order.delivery_partner}${order.tracking_number ? ` (Waybill #${order.tracking_number})` : ''}`
      : '',
    order.rider_name
      ? `Rider: ${order.rider_name}${order.rider_phone ? ` (${order.rider_phone})` : ''}`
      : '',
    '',
    'Items:',
    itemLines,
    '',
    `Items Subtotal: ${formatCurrency(order.items_total)}`,
    `Delivery Charge: ${order.delivery_charge === 0 ? 'FREE' : formatCurrency(order.delivery_charge)}`,
    `Grand Total: ${formatCurrency(order.grand_total)}`,
    `Payment Reference (UTR): ${order.utr_number || 'Not provided'}`,
    order.delivery_otp ? `Customer Delivery OTP: ${order.delivery_otp}` : '',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

export function OrderGmailModal({
  order,
  store,
  items = [],
  onClose,
  onSuccess,
}: OrderGmailModalProps) {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [gmailUser, setGmailUser] = useState<User | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [to, setTo] = useState(store?.store_email || '');
  const [subject, setSubject] = useState(
    `FarmlyKart Order #${order.order_number} — ${formatCurrency(order.grand_total)}`
  );
  const [body, setBody] = useState(() => buildOrderEmailBody(order, store, items));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Explicit confirmation step before mutating Gmail API call
  const [confirmAction, setConfirmAction] = useState<'send' | 'draft' | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setBody(buildOrderEmailBody(order, store, items));
  }, [order, store, items]);

  useEffect(() => {
    let mounted = true;
    getGmailAccessToken().then((tok) => {
      if (mounted && tok) setAccessToken(tok);
    });
    const unsub = initGmailAuth(
      (user, tok) => {
        if (!mounted) return;
        setGmailUser(user);
        setAccessToken(tok);
      },
      () => {
        if (!mounted) return;
        setGmailUser(null);
        setAccessToken(null);
      }
    );
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const handleConnectGoogle = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const { user, accessToken: tok } = await signInWithGoogleForGmail();
      setGmailUser(user);
      setAccessToken(tok);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed or was cancelled.');
    } finally {
      setConnecting(false);
    }
  };

  const handleRequestAction = (action: 'send' | 'draft') => {
    setErrorMsg(null);
    if (!accessToken) {
      setErrorMsg('Please sign in with Google first.');
      return;
    }
    if (action === 'send' && (!to.trim() || !to.includes('@'))) {
      setErrorMsg('Please enter a valid recipient email address.');
      return;
    }
    if (!subject.trim()) {
      setErrorMsg('Please enter an email subject.');
      return;
    }
    if (!body.trim()) {
      setErrorMsg('Please enter an email message.');
      return;
    }
    setConfirmAction(action);
  };

  const handleConfirmExecute = async () => {
    if (!accessToken || !confirmAction) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (confirmAction === 'send') {
        await sendGmailMessage(accessToken, {
          to: to.trim(),
          subject: subject.trim(),
          body: body.trim(),
        });
        onSuccess(`Order #${order.order_number} emailed via Gmail to ${to.trim()}`);
      } else {
        await createGmailDraft(accessToken, {
          to: to.trim(),
          subject: subject.trim(),
          body: body.trim(),
        });
        onSuccess(`Order #${order.order_number} saved as Gmail draft`);
      }
      onClose();
    } catch (err: unknown) {
      const apiErr = err as Error & { status?: number };
      if (apiErr?.status === 401 || apiErr?.status === 403) {
        setAccessToken(null);
        setConfirmAction(null);
        setErrorMsg('Your Gmail session expired. Please sign in with Google again.');
      } else {
        setErrorMsg(apiErr?.message || 'Could not complete Gmail request.');
        setConfirmAction(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-xl rounded-3xl bg-white shadow-2xl border border-gray-200 overflow-hidden my-6">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 bg-emerald-50/70 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-gray-900">Send Order via Gmail</h3>
              <p className="text-xs text-gray-500">
                Order #{order.order_number} • {order.customer_name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-700 p-1 rounded-lg"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-center gap-2 text-xs text-rose-800">
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!accessToken ? (
            <div className="rounded-2xl bg-gray-50 border border-gray-200 p-6 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-gray-200 text-emerald-700">
                <Mail className="h-6 w-6" />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-gray-900">
                  Connect Google Gmail to Send Directly
                </h4>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto leading-relaxed">
                  Sign in with your Google account to review and send this order summary directly through Gmail.
                </p>
              </div>
              <div className="flex justify-center">
                <GoogleSignInButton onClick={handleConnectGoogle} loading={connecting} />
              </div>
            </div>
          ) : confirmAction ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-base font-extrabold text-gray-900">
                    {confirmAction === 'send'
                      ? 'Confirm Sending Email via Gmail'
                      : 'Confirm Saving Gmail Draft'}
                  </h4>
                  <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                    {confirmAction === 'send'
                      ? 'This will immediately send the order email from your connected Gmail account.'
                      : 'This will save the order email into your Gmail Drafts folder.'}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-gray-50 border border-gray-200 p-4 space-y-2 text-xs">
                <div className="flex gap-2">
                  <span className="font-bold text-gray-400 w-16 shrink-0">From:</span>
                  <span className="font-semibold text-gray-900">
                    {gmailUser?.email || 'Connected Gmail Account'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="font-bold text-gray-400 w-16 shrink-0">To:</span>
                  <span className="font-semibold text-gray-900 break-all">
                    {to.trim() || '(No recipient)'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="font-bold text-gray-400 w-16 shrink-0">Subject:</span>
                  <span className="font-semibold text-gray-900">{subject.trim()}</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmAction(null)}
                  className="btn-secondary text-xs px-3.5 py-2.5"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to Edit
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={onClose}
                    className="btn-secondary text-xs px-3.5 py-2.5"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleConfirmExecute}
                    className="btn-primary text-xs px-5 py-2.5"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Processing...
                      </>
                    ) : confirmAction === 'send' ? (
                      <>
                        <Send className="h-3.5 w-3.5" /> Confirm &amp; Send Email
                      </>
                    ) : (
                      <>
                        <Save className="h-3.5 w-3.5" /> Confirm &amp; Save Draft
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs bg-emerald-50/70 border border-emerald-200 rounded-xl px-3 py-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Connected: {gmailUser?.email || 'Google Gmail'}</span>
                </span>
                <span className="text-[11px] text-emerald-700 font-medium">
                  Confirmation required before send
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Recipient Email *
                </label>
                <input
                  type="email"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder="store@farmlykart.com or customer@example.com"
                  className="input-field text-sm w-full"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Subject *</label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="input-field text-sm w-full"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Message *</label>
                <textarea
                  rows={8}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="input-field text-xs font-mono w-full resize-y"
                />
              </div>

              <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => handleRequestAction('draft')}
                  className="btn-secondary text-xs px-3.5 py-2.5"
                >
                  <Save className="h-3.5 w-3.5" /> Save Draft
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn-secondary text-xs px-4 py-2.5"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRequestAction('send')}
                    className="btn-primary text-xs px-5 py-2.5"
                  >
                    <Send className="h-3.5 w-3.5" /> Review &amp; Send via Gmail
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
