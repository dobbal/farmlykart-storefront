import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Store as StoreIcon,
  MapPin,
  Phone,
  RotateCcw,
  ShieldCheck,
  Lock,
  AlertCircle,
  CheckCircle2,
  Truck,
  ArrowRight,
  RefreshCw,
  KeyRound,
  Clock,
  LogOut,
  UserCheck,
  Package,
  Loader2,
} from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useStore } from '@/context/StoreContext';
import { useToast } from '@/context/ToastContext';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import type { Order, OrderItem, OrderStatus, Store } from '@/lib/types';
import { ORDER_STATUS_COLORS, ORDER_STATUS_LABELS } from '@/lib/types';
import { formatCurrency, formatDate } from '@/lib/format';
import { isRazorpayOrder } from '@/lib/razorpay';
import {
  fetchCustomerShipments,
  trackCustomerShipment,
  type CustomerShipmentSummary,
  type TrackCustomerShipmentPreview,
} from '@/lib/checkoutPayment';
import { LoadingSpinner } from '@/components/Common';
import { OrderTrackingVisualizer } from '@/components/OrderTrackingVisualizer';
import { CustomerSignInCard } from '@/components/CustomerSignInCard';
import {
  normalizePhone,
  maskPhone,
  cleanOrderIdentifier,
  getVerifiedOrderPhones,
  markOrderVerified,
  clearOrderVerification,
} from '@/lib/orderVerification';

export function OrderTrackingPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { addMultipleToCart } = useCart();
  const { setSelectedStore } = useStore();
  const { showToast } = useToast();
  const {
    user,
    loading: authLoading,
    signOut,
    getAuthCredentials,
  } = useCustomerAuth();

  // Core order state
  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [store, setStore] = useState<Store | null>(null);
  const [orderPreview, setOrderPreview] = useState<TrackCustomerShipmentPreview | null>(null);
  const [orderNotFoundError, setOrderNotFoundError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reordering, setReordering] = useState(false);

  // Verification state
  const [isVerified, setIsVerified] = useState(false);
  const [verifiedBy, setVerifiedBy] = useState<'account' | 'phone' | null>(null);
  const [verifyPhoneInput, setVerifyPhoneInput] = useState('');
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  // Lookup state (when user is at /track without an order ID)
  const [lookupOrderId, setLookupOrderId] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  // Authenticated customer's own shipments list
  const [myShipments, setMyShipments] = useState<CustomerShipmentSummary[]>([]);
  const [loadingShipments, setLoadingShipments] = useState(false);
  const [shipmentsError, setShipmentsError] = useState<string | null>(null);

  const lastOrderStatusRef = useRef<{ id: string; status: string } | null>(null);

  const loadMyShipments = useCallback(async () => {
    if (!user) {
      setMyShipments([]);
      setShipmentsError(null);
      return;
    }

    setLoadingShipments(true);
    setShipmentsError(null);
    try {
      const creds = await getAuthCredentials();
      if (!creds?.token) {
        setMyShipments([]);
        return;
      }
      const list = await fetchCustomerShipments({
        accessToken: creds.token,
        authProvider: creds.provider,
      });
      setMyShipments(list);
    } catch (err: any) {
      setShipmentsError(err?.message || 'Could not load your shipments right now.');
    } finally {
      setLoadingShipments(false);
    }
  }, [user, getAuthCredentials]);

  const loadOrderById = useCallback(
    async (targetId: string, isSilent = false, explicitPhone?: string) => {
      if (!user) return;

      if (!isSilent) {
        setLoading(true);
        setOrderNotFoundError(null);
      } else {
        setRefreshing(true);
      }
      setVerifyError(null);

      try {
        const creds = await getAuthCredentials();
        if (!creds?.token) {
          setOrder(null);
          setOrderPreview(null);
          setIsVerified(false);
          setLoading(false);
          setRefreshing(false);
          return;
        }

        const verifiedMap = getVerifiedOrderPhones();
        const sessionPhone = explicitPhone || verifiedMap[targetId] || undefined;

        const res = await trackCustomerShipment({
          accessToken: creds.token,
          authProvider: creds.provider,
          orderIdentifier: cleanOrderIdentifier(targetId),
          ...(sessionPhone ? { phone: sessionPhone } : {}),
        });

        if (res.verified && res.order) {
          const matchedOrder = res.order;
          if (
            lastOrderStatusRef.current &&
            lastOrderStatusRef.current.id === matchedOrder.id &&
            lastOrderStatusRef.current.status !== matchedOrder.status
          ) {
            showToast(
              `Shipment status updated to ${ORDER_STATUS_LABELS[matchedOrder.status] || matchedOrder.status}!`
            );
          }
          lastOrderStatusRef.current = { id: matchedOrder.id, status: matchedOrder.status };

          setOrder(matchedOrder);
          setItems(res.items || []);
          setStore(res.store || null);
          setOrderPreview(null);
          setOrderNotFoundError(null);
          setIsVerified(true);
          setVerifiedBy(res.verifiedBy || 'account');

          if (sessionPhone) {
            markOrderVerified(matchedOrder.id, sessionPhone);
          }
        } else if (res.requiresPhoneVerification && res.preview) {
          setOrder(null);
          setItems([]);
          setStore(null);
          setOrderPreview(res.preview);
          setOrderNotFoundError(null);
          setIsVerified(false);
          setVerifiedBy(null);
        }
      } catch (err: any) {
        if (!isSilent) {
          setOrder(null);
          setItems([]);
          setStore(null);
          setOrderPreview(null);
          setIsVerified(false);
          setOrderNotFoundError(err?.message || 'Shipment could not be found.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user, getAuthCredentials, showToast]
  );

  // Load customer's shipments when signed in and viewing /track
  useEffect(() => {
    if (!user) {
      setMyShipments([]);
      setOrder(null);
      setOrderPreview(null);
      setIsVerified(false);
      setVerifiedBy(null);
      return;
    }
    if (!id) {
      loadMyShipments();
    }
  }, [user, id, loadMyShipments]);

  // Load specific order when signed in and viewing /track/:id
  useEffect(() => {
    if (!user) return;
    if (!id) {
      setLoading(false);
      setOrder(null);
      setOrderPreview(null);
      setOrderNotFoundError(null);
      setIsVerified(false);
      setVerifiedBy(null);
      lastOrderStatusRef.current = null;
      return;
    }
    loadOrderById(id);
  }, [user, id, loadOrderById]);

  // Periodic polling for live status updates on verified active shipments
  useEffect(() => {
    if (!user || !id || !order || !isVerified) return;
    if (order.status === 'delivered' || (order.status as string) === 'cancelled') return;

    const interval = setInterval(() => {
      loadOrderById(id, true);
    }, 10000);

    const handleSync = () => {
      loadOrderById(id, true);
    };

    window.addEventListener('farmlykart_orders_updated', handleSync);
    window.addEventListener('storage', handleSync);

    return () => {
      clearInterval(interval);
      window.removeEventListener('farmlykart_orders_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [user, id, order, isVerified, loadOrderById]);

  // Server-side phone verification submit on direct order view (/track/:id not owned by account)
  const handleVerifyPhone = async (e: FormEvent) => {
    e.preventDefault();
    if (!id || !orderPreview) return;
    setVerifying(true);
    setVerifyError(null);

    const cleanInput = normalizePhone(verifyPhoneInput);
    if (!cleanInput || cleanInput.length < 10) {
      setVerifyError('Please enter a valid 10-digit mobile number.');
      setVerifying(false);
      return;
    }

    try {
      const creds = await getAuthCredentials();
      if (!creds?.token) {
        setVerifyError('Your sign-in session expired. Please sign in again.');
        setVerifying(false);
        return;
      }

      const res = await trackCustomerShipment({
        accessToken: creds.token,
        authProvider: creds.provider,
        orderIdentifier: cleanOrderIdentifier(id),
        phone: cleanInput,
      });

      if (res.verified && res.order) {
        markOrderVerified(res.order.id, cleanInput);
        markOrderVerified(id, cleanInput);
        lastOrderStatusRef.current = { id: res.order.id, status: res.order.status };
        setOrder(res.order);
        setItems(res.items || []);
        setStore(res.store || null);
        setOrderPreview(null);
        setIsVerified(true);
        setVerifiedBy('phone');
        setVerifyPhoneInput('');
        showToast('Mobile number verified! Shipment unlocked.');
      } else {
        setVerifyError('Mobile number verification failed. Please check the number used at checkout.');
      }
    } catch (err: any) {
      setVerifyError(err?.message || 'Mobile number does not match this shipment.');
      showToast('Mobile number mismatch', 'error');
    } finally {
      setVerifying(false);
    }
  };

  // Authenticated lookup submit (Order ID + Mobile Number for another order)
  const handleLookupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSearching(true);
    setLookupError(null);

    const cleanId = cleanOrderIdentifier(lookupOrderId);
    const cleanPhone = normalizePhone(lookupPhone);

    if (!cleanId) {
      setLookupError('Please enter your Order ID or Order Number.');
      setSearching(false);
      return;
    }

    if (!cleanPhone || cleanPhone.length < 10) {
      setLookupError('Please enter a valid 10-digit mobile number.');
      setSearching(false);
      return;
    }

    try {
      const creds = await getAuthCredentials();
      if (!creds?.token) {
        setLookupError('Please sign in to look up shipments.');
        setSearching(false);
        return;
      }

      const res = await trackCustomerShipment({
        accessToken: creds.token,
        authProvider: creds.provider,
        orderIdentifier: cleanId,
        phone: cleanPhone,
      });

      if (res.verified && res.order) {
        markOrderVerified(res.order.id, cleanPhone);
        showToast(`Order #${res.order.order_number} verified!`);
        setSearching(false);
        navigate(`/track/${res.order.id}`);
        return;
      }

      setLookupError('Could not verify that order. Please double-check your Order ID and mobile number.');
    } catch (err: any) {
      setLookupError(err?.message || `No shipment found matching "${lookupOrderId}".`);
    } finally {
      setSearching(false);
    }
  };

  // Reorder items
  const handleReorder = () => {
    if (!order || items.length === 0) return;
    setReordering(true);
    try {
      if (store) setSelectedStore(store);

      const itemsToAdd = items.map((item) => ({
        product: {
          id: item.product_id || `reorder-${item.id}`,
          store_id: order.store_id,
          name: item.product_name,
          description: 'Reordered item from past order',
          category: 'Groceries',
          unit: item.unit || '1 unit',
          price: item.price,
          mrp: item.price,
          stock: 99,
          image_url:
            'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=400&q=80',
          is_active: true,
          is_bulk_available: false,
          bulk_price: 0,
          bulk_min_qty: 0,
          created_at: new Date().toISOString(),
        },
        quantity: item.quantity > 0 ? item.quantity : 1,
      }));

      addMultipleToCart(itemsToAdd);
      showToast(`Added ${items.length} items to your cart!`);
      setTimeout(() => {
        navigate('/cart');
      }, 500);
    } catch {
      showToast('Could not reorder items', 'error');
    } finally {
      setReordering(false);
    }
  };

  const handleSwitchOrder = () => {
    if (order) clearOrderVerification(order.id);
    if (id) clearOrderVerification(id);
    setIsVerified(false);
    setVerifiedBy(null);
    setOrder(null);
    setOrderPreview(null);
    setOrderNotFoundError(null);
    navigate('/track');
  };

  const handleSignOut = async () => {
    if (order) clearOrderVerification(order.id);
    if (id) clearOrderVerification(id);
    await signOut();
    setOrder(null);
    setOrderPreview(null);
    setMyShipments([]);
    setIsVerified(false);
    setVerifiedBy(null);
    showToast('Signed out.');
  };

  const signedInBanner = user ? (
    <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-50/80 border border-emerald-200 px-3.5 py-2.5 text-xs">
      <div className="flex items-center gap-2 min-w-0">
        {user.avatarUrl ? (
          <img
            src={user.avatarUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="h-5 w-5 rounded-full object-cover shrink-0 border border-emerald-300"
          />
        ) : (
          <UserCheck className="h-4 w-4 text-emerald-600 shrink-0" />
        )}
        <span className="text-emerald-950 truncate">
          Signed in{user.provider === 'google' ? ' with Google' : ''} as{' '}
          <strong className="font-bold">{user.email}</strong>
        </span>
      </div>
      <button
        type="button"
        onClick={handleSignOut}
        className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 shrink-0"
      >
        <LogOut className="h-3.5 w-3.5" /> Sign out
      </button>
    </div>
  ) : null;

  // =========================================================================
  // AUTH LOADING STATE
  // =========================================================================
  if (authLoading) {
    return (
      <div className="mx-auto max-w-md px-4 py-12">
        <div className="card p-6 flex items-center justify-center gap-2.5 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
          <span>Checking your account session...</span>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 0: CUSTOMER SIGN-IN GATE (Required before tracking shipments)
  // =========================================================================
  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-6 space-y-5 animate-fade-in">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-gray-700"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>

        {/* Hero Header */}
        <div className="text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 shadow-xs mb-3">
            <Truck className="h-8 w-8" />
          </div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">
            Track Your Shipment
          </h1>
          <p className="mt-1 text-xs text-gray-500 max-w-xs mx-auto leading-relaxed">
            Sign in with Google / Gmail or your email to view your live delivery status and past shipments securely.
          </p>
        </div>

        <CustomerSignInCard
          title="Sign in to Track Your Shipments"
          subtitle={
            id
              ? `Sign in to view live delivery updates for shipment #${cleanOrderIdentifier(id)}.`
              : 'Sign in with the same Google / Gmail or email account you used at checkout to unlock your shipments automatically.'
          }
          successToastMessage="Signed in! Loading your shipments..."
        />

        <div className="text-center text-xs text-gray-400 pt-1">
          <Link to="/" className="text-emerald-600 font-semibold hover:underline">
            Explore Farmer Cooperative Stores
          </Link>
        </div>
      </div>
    );
  }

  if (loading) return <LoadingSpinner />;

  // =========================================================================
  // VIEW 1B: SHIPMENT NOT FOUND (/track/:id invalid or unavailable)
  // =========================================================================
  if (id && orderNotFoundError && !order && !orderPreview) {
    return (
      <div className="mx-auto max-w-md px-4 py-6 space-y-5 animate-fade-in">
        <button
          onClick={handleSwitchOrder}
          className="flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-gray-700"
        >
          <ArrowLeft className="h-4 w-4" /> Back to My Shipments
        </button>

        {signedInBanner}

        <div className="card p-6 text-center space-y-3 border-rose-100">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-extrabold text-gray-900">Shipment Not Found</h1>
          <p className="text-xs text-gray-500 leading-relaxed">{orderNotFoundError}</p>
          <button
            type="button"
            onClick={handleSwitchOrder}
            className="btn-primary w-full py-2.5 text-sm font-bold"
          >
            View My Shipments &amp; Lookup
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: PHONE VERIFICATION SCREEN (Direct /track/:id not owned by account)
  // =========================================================================
  if (id && !isVerified && orderPreview) {
    return (
      <div className="mx-auto max-w-md px-4 py-6 space-y-5 animate-fade-in">
        <button
          onClick={handleSwitchOrder}
          className="flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-gray-700"
        >
          <ArrowLeft className="h-4 w-4" /> Back to My Shipments
        </button>

        {signedInBanner}

        {/* Privacy Notice Card */}
        <div className="card p-6 border-2 border-emerald-100 shadow-md">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 mb-4 shadow-xs">
            <Lock className="h-7 w-7" />
          </div>

          <div className="text-center">
            <h1 className="text-xl font-black text-gray-900">Verify Mobile Number</h1>
            <p className="mt-1 text-xs text-gray-500 leading-relaxed">
              This order was placed under a different account. Enter the mobile number used during checkout to unlock tracking.
            </p>
          </div>

          {/* Masked Order Metadata (returned by server) */}
          <div className="my-5 rounded-2xl bg-gray-50 p-3.5 border border-gray-100 text-xs space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-gray-500 font-medium">Order Number</span>
              <span className="font-mono font-bold text-gray-900">#{orderPreview.order_number}</span>
            </div>
            {orderPreview.store_name && (
              <div className="flex justify-between items-center">
                <span className="text-gray-500 font-medium">Store</span>
                <span className="font-semibold text-emerald-800">{orderPreview.store_name}</span>
              </div>
            )}
            <div className="flex justify-between items-center">
              <span className="text-gray-500 font-medium">Order Date</span>
              <span className="text-gray-700">{formatDate(orderPreview.created_at)}</span>
            </div>
            <div className="flex justify-between items-center border-t border-gray-200 pt-2">
              <span className="text-gray-500 font-medium">Registered Phone Hint</span>
              <span className="font-bold text-gray-800">{orderPreview.masked_phone}</span>
            </div>
          </div>

          {/* Phone Entry Form */}
          <form onSubmit={handleVerifyPhone} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Enter 10-Digit Mobile Number *
              </label>
              <div className="relative flex rounded-xl border border-gray-300 bg-white focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 overflow-hidden">
                <span className="flex items-center bg-gray-50 px-3 border-r border-gray-200 text-xs font-bold text-gray-600">
                  +91
                </span>
                <input
                  type="tel"
                  autoFocus
                  required
                  maxLength={10}
                  value={verifyPhoneInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                    setVerifyPhoneInput(digits);
                    setVerifyError(null);
                  }}
                  placeholder="e.g. 9876543210"
                  className="w-full px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none"
                />
              </div>
            </div>

            {verifyError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 flex items-start gap-2 animate-shake">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                <span className="leading-relaxed">{verifyError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={verifying || verifyPhoneInput.length < 10}
              className="btn-primary w-full py-3 text-sm flex items-center justify-center gap-2 font-bold shadow-sm"
            >
              {verifying ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" /> Verifying...
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" /> Verify &amp; Unlock Tracking
                </>
              )}
            </button>
          </form>

          <div className="mt-4 text-center">
            <button
              onClick={handleSwitchOrder}
              className="text-xs font-semibold text-gray-500 hover:text-gray-700 transition"
            >
              Back to My Shipments
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 1: SIGNED-IN MY SHIPMENTS & LOOKUP PORTAL (/track with no ID)
  // =========================================================================
  if (!id || !order) {
    return (
      <div className="mx-auto max-w-md px-4 py-6 space-y-5 animate-fade-in">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-gray-700"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>

        {/* Hero Header */}
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 shadow-xs mb-2.5">
            <Truck className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">
            My Shipments
          </h1>
          <p className="mt-1 text-xs text-gray-500 max-w-xs mx-auto leading-relaxed">
            Select any of your recent orders below for live delivery tracking, or look up another order by ID.
          </p>
        </div>

        {signedInBanner}

        {/* Signed-In Customer's Own Shipments */}
        <div className="card p-5 border border-emerald-100 shadow-sm space-y-3.5">
          <div className="flex items-center justify-between pb-2.5 border-b border-gray-100">
            <div className="flex items-center gap-2 text-xs font-bold text-gray-800">
              <Package className="h-4 w-4 text-emerald-600" />
              <span>Your Orders &amp; Shipments</span>
            </div>
            <button
              type="button"
              onClick={loadMyShipments}
              disabled={loadingShipments}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${loadingShipments ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {loadingShipments ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              <span>Loading your shipments...</span>
            </div>
          ) : shipmentsError ? (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{shipmentsError}</span>
            </div>
          ) : myShipments.length === 0 ? (
            <div className="py-5 text-center space-y-2">
              <p className="text-xs font-semibold text-gray-700">
                No shipments linked to {user.email} yet.
              </p>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                Orders placed while signed into this account appear here automatically. If you placed an order earlier with a different email, look it up below.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {myShipments.map((shipment) => (
                <button
                  key={shipment.id}
                  type="button"
                  onClick={() => navigate(`/track/${shipment.id}`)}
                  className="w-full p-3.5 rounded-xl bg-gray-50/70 border border-gray-200 hover:border-emerald-400 hover:bg-emerald-50/40 transition-all text-left group space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-extrabold text-gray-900 group-hover:text-emerald-700">
                      #{shipment.order_number}
                    </span>
                    <span
                      className={`badge text-[10px] ${
                        ORDER_STATUS_COLORS[shipment.status as OrderStatus] || 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {ORDER_STATUS_LABELS[shipment.status as OrderStatus] || shipment.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-gray-500 gap-2">
                    <span className="truncate">
                      {shipment.store_name || 'FarmlyKart Store'} • {formatDate(shipment.created_at)}
                    </span>
                    <span className="font-bold text-gray-800 shrink-0">
                      {formatCurrency(shipment.grand_total)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-gray-200/70">
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-800">
                      <Truck className="h-3 w-3 text-emerald-600" />
                      {shipment.delivery_partner || 'Cooperative Delivery Fleet'}
                    </span>
                    <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-0.5">
                      Track Live <ArrowRight className="h-3 w-3" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Track Another Shipment by Order ID + Mobile */}
        <div className="card p-5 border border-gray-200/80 shadow-xs">
          <div className="flex items-center gap-2 mb-4 pb-3 border-b border-gray-100 text-xs font-bold text-gray-700">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>Track Another Order by ID &amp; Mobile</span>
          </div>

          <form onSubmit={handleLookupSubmit} className="space-y-4">
            {/* Input 1: Order ID / Number */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Order ID / Number *
              </label>
              <input
                type="text"
                required
                value={lookupOrderId}
                onChange={(e) => {
                  setLookupOrderId(e.target.value);
                  setLookupError(null);
                }}
                placeholder="e.g. FK-2610-8841"
                className="input-field font-mono text-sm tracking-wide"
              />
              <p className="text-[10px] text-gray-400 mt-1">
                Found in your SMS, WhatsApp, or order confirmation.
              </p>
            </div>

            {/* Input 2: Mobile Number */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Registered Mobile Number *
              </label>
              <div className="relative flex rounded-xl border border-gray-300 bg-white focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 overflow-hidden">
                <span className="flex items-center bg-gray-50 px-3 border-r border-gray-200 text-xs font-bold text-gray-600">
                  +91
                </span>
                <input
                  type="tel"
                  required
                  maxLength={10}
                  value={lookupPhone}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                    setLookupPhone(digits);
                    setLookupError(null);
                  }}
                  placeholder="10-digit mobile number"
                  className="w-full px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none"
                />
              </div>
              <p className="text-[10px] text-gray-400 mt-1">
                Mobile number entered during checkout.
              </p>
            </div>

            {lookupError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 flex items-start gap-2 animate-shake">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                <span className="leading-relaxed">{lookupError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={searching || !lookupOrderId.trim() || lookupPhone.length < 10}
              className="btn-primary w-full py-3 text-sm flex items-center justify-center gap-2 font-bold shadow-sm"
            >
              {searching ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" /> Verifying Credentials...
                </>
              ) : (
                <>
                  <KeyRound className="h-4 w-4" /> Verify &amp; Track Shipment
                </>
              )}
            </button>
          </form>
        </div>

        <div className="text-center text-xs text-gray-400 pt-1">
          <p>Need assistance with your delivery?</p>
          <Link to="/" className="text-emerald-600 font-semibold hover:underline">
            Explore Farmer Cooperative Stores
          </Link>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: FULLY VERIFIED LIVE TRACKING VIEW
  // =========================================================================
  return (
    <div className="mx-auto max-w-md px-4 py-6 space-y-4 animate-fade-in">
      <div className="flex items-center justify-between">
        <button
          onClick={handleSwitchOrder}
          className="flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-gray-700"
        >
          <ArrowLeft className="h-4 w-4" /> My Shipments
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => id && loadOrderById(id, true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition active:scale-95 shadow-2xs"
            title="Refresh order status"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-emerald-600 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh Status'}</span>
          </button>

          <button
            onClick={handleSwitchOrder}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg transition"
          >
            All Orders
          </button>
        </div>
      </div>

      {signedInBanner}

      {/* Security Verification Banner */}
      <div className="flex items-center justify-between p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span className="font-semibold truncate">
            {verifiedBy === 'account' ? (
              <>
                Verified via account <span className="font-bold">{user.email}</span>
              </>
            ) : (
              <>
                Verified for <span className="font-bold">{maskPhone(order.customer_phone)}</span>
              </>
            )}
          </span>
        </div>
        <span className="text-[10px] uppercase font-bold tracking-wider bg-emerald-200/60 text-emerald-900 px-2 py-0.5 rounded-full shrink-0">
          {verifiedBy === 'account' ? 'Account Verified' : 'Secure Session'}
        </span>
      </div>

      {/* Scheduled Farm Harvest Batch Delivery Notice */}
      <div className="card p-3.5 bg-amber-50/80 border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
        <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <p className="font-bold text-amber-950 flex items-center gap-1.5 flex-wrap">
            <span>Direct Farm Harvest Delivery</span>
            {order.delivery_payment_mode && (
              <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold">
                {order.delivery_payment_mode === 'free' || order.delivery_charge === 0
                  ? 'Free Delivery'
                  : 'Direct Home Delivery'}
              </span>
            )}
          </p>
          <p className="text-amber-800 mt-1">
            Produce is fresh from local farms and dispatched on scheduled delivery routes. Exact delivery timing is coordinated via WhatsApp by your store manager.
          </p>
        </div>
      </div>

      {/* Read-only Order Tracking Visualizer */}
      <OrderTrackingVisualizer
        order={order}
        store={store}
        verifiedPhone={order.customer_phone}
      />

      {/* Order items */}
      <div className="card p-5">
        <h3 className="font-bold text-gray-900 mb-3 flex items-center justify-between">
          <span>Items Ordered</span>
          <span className="text-xs font-semibold text-gray-500">
            {items.length} product{items.length !== 1 ? 's' : ''}
          </span>
        </h3>
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="flex justify-between text-sm">
              <div>
                <span className="font-medium text-gray-900">{item.product_name}</span>
                <span className="text-gray-400">
                  {' '}
                  x {item.quantity} {item.unit}
                </span>
              </div>
              <span className="font-semibold text-gray-900">
                {formatCurrency(item.line_total)}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-3 border-t border-gray-100 pt-3 space-y-1.5 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-500">Items total</span>
            <span className="font-medium">{formatCurrency(order.items_total)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Delivery charge</span>
            <span className="font-medium">
              {order.delivery_charge === 0 ? 'FREE' : formatCurrency(order.delivery_charge)}
            </span>
          </div>
          {(order.convenience_fee ?? 0) > 0 && (
            <div className="flex justify-between">
              <span className="text-gray-500">Convenience fee</span>
              <span className="font-medium">{formatCurrency(order.convenience_fee ?? 0)}</span>
            </div>
          )}
          {(order.payment_platform_fee ?? 0) > 0 && (
            <div className="flex justify-between">
              <span className="text-gray-500">Payment platform fee</span>
              <span className="font-medium">{formatCurrency(order.payment_platform_fee ?? 0)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-gray-100 pt-1.5">
            <span className="font-bold text-gray-900">Total</span>
            <span className="text-lg font-extrabold text-emerald-600">
              {formatCurrency(order.grand_total)}
            </span>
          </div>
        </div>
      </div>

      {/* Store & delivery info */}
      <div className="card p-5 space-y-3">
        {store && (
          <div className="flex items-start gap-3">
            <StoreIcon className="h-5 w-5 text-emerald-600 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-gray-900">{store.name}</p>
              <p className="text-xs text-gray-400">
                {store.address}, {store.city}
              </p>
            </div>
          </div>
        )}
        <div className="flex items-start gap-3">
          <MapPin className="h-5 w-5 text-emerald-600 mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-gray-900">Delivery Address</p>
            <p className="text-xs text-gray-400">{order.customer_address}</p>
            {order.customer_pincode && (
              <p className="text-xs text-gray-400">Pincode: {order.customer_pincode}</p>
            )}
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Phone className="h-5 w-5 text-emerald-600 mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-gray-900">Recipient</p>
            <p className="text-xs text-gray-400">
              {order.customer_name} • {order.customer_phone}
            </p>
          </div>
        </div>
      </div>

      {/* Payment info */}
      <div className="card p-5">
        <h3 className="font-bold text-gray-900 mb-2">Payment Details</h3>
        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-500">Method</span>
            <span className="font-medium">
              {isRazorpayOrder(order) ? 'Razorpay (UPI / Card / NetBanking)' : 'Direct Store UPI'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">
              {isRazorpayOrder(order) ? 'Razorpay Payment ID' : 'UTR Number'}
            </span>
            <span className="font-mono text-xs font-semibold text-gray-900">
              {order.razorpay_payment_id || order.utr_number || 'Pending'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Status</span>
            <span className={`badge ${ORDER_STATUS_COLORS[order.status as OrderStatus]}`}>
              {order.status === 'pending' ? 'Awaiting Verification' : 'Verified'}
            </span>
          </div>
        </div>
      </div>

      {/* Reorder and Continue Shopping buttons */}
      <div className="space-y-2.5 pt-2">
        <button
          onClick={handleReorder}
          disabled={reordering}
          className="btn-primary w-full flex items-center justify-center gap-2 py-3.5 text-sm font-bold shadow-sm"
        >
          <RotateCcw className="h-4 w-4" />
          {reordering ? 'Adding to Cart...' : 'Reorder All Items from this Order'}
        </button>
        <Link
          to="/"
          className="btn-secondary w-full text-center text-xs py-2.5 flex items-center justify-center gap-1.5"
        >
          Continue Shopping
        </Link>
      </div>
    </div>
  );
}
