import { useState, useMemo, useEffect, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ArrowRight,
  Loader2,
  AlertCircle,
  ExternalLink,
  Mail,
  MessageCircle,
  ShieldCheck,
  CreditCard,
  Lock,
  UserCheck,
  LogOut,
  KeyRound,
} from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useStore } from '@/context/StoreContext';
import { useToast } from '@/context/ToastContext';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { formatCurrency } from '@/lib/format';
import { markOrderVerified } from '@/lib/orderVerification';
import {
  notifyStoreManagerOnPayment,
  recordServerOrderNotifications,
  type ChannelDispatchOutcome,
  type PaymentNotificationDispatchResult,
} from '@/lib/emailService';
import { calculateDeliveryFee } from '@/lib/deliveryPricing';
import {
  calculateCheckoutCharges,
  getCheckoutFeesConfig,
  fetchCheckoutFeesConfigFromServer,
  CHECKOUT_FEES_EVENT,
  type CheckoutFeesConfig,
  type CheckoutChargesBreakdown,
} from '@/lib/checkoutFees';
import {
  openRazorpayCheckout,
  RazorpayCheckoutError,
  type RazorpayPaymentFailure,
} from '@/lib/razorpay';
import {
  fetchServerPaymentProviders,
  fetchPaymentProvidersAdminConfig,
  getPaymentProvidersAdminConfig,
  openCashfreeModalCheckout,
  PAYMENT_PROVIDERS_EVENT,
  PAYMENT_PROVIDER_LABELS,
  type PaymentProviderId,
  type ServerPaymentProviderStatus,
  type PaymentProvidersAdminConfig,
} from '@/lib/paymentProviders';
import {
  initiateCheckoutPayment,
  verifyCheckoutPayment,
  type VerifyCheckoutPaymentResult,
} from '@/lib/checkoutPayment';
import { GoogleSignInButton } from '@/components/GoogleSignInButton';

type AuthMode = 'signin' | 'signup' | 'otp';

export function CheckoutPage() {
  const { items, itemsTotal, clearCart } = useCart();
  const { selectedStore } = useStore();
  const { showToast } = useToast();
  const {
    user,
    loading: authLoading,
    isGoogleAuthAvailable,
    signInWithGoogle,
    signInWithPassword,
    signUp,
    signInWithOtp,
    verifyEmailOtp,
    signOut,
    getAuthCredentials,
  } = useCustomerAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<'details' | 'payment' | 'confirmed'>('details');
  const [orderId, setOrderId] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [notificationResult, setNotificationResult] = useState<PaymentNotificationDispatchResult | null>(null);
  const [customerNotifications, setCustomerNotifications] = useState<{
    email: ChannelDispatchOutcome;
    whatsapp: ChannelDispatchOutcome;
  } | null>(null);
  const [confirmedDeliveryOtp, setConfirmedDeliveryOtp] = useState('');

  // Customer Sign-In / Sign-Up state
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authFullName, setAuthFullName] = useState('');
  const [authOtpCode, setAuthOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const minOrder = selectedStore?.min_order_value ?? 0;

  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    pincode: '',
    notes: '',
  });

  // Prefill email and full name once customer signs in
  useEffect(() => {
    if (!user) return;
    setForm((prev) => ({
      ...prev,
      email: prev.email || user.email || '',
      name: prev.name || user.fullName || '',
    }));
  }, [user]);

  // Multi-provider payment gateway state (controlled by Platform Admin)
  const [serverProviders, setServerProviders] = useState<ServerPaymentProviderStatus[]>([]);
  const [providersLoaded, setProvidersLoaded] = useState(false);
  const [providersConfig, setProvidersConfig] = useState<PaymentProvidersAdminConfig>(() =>
    getPaymentProvidersAdminConfig()
  );
  const [selectedProvider, setSelectedProvider] = useState<PaymentProviderId>('razorpay');
  const [gatewayPaying, setGatewayPaying] = useState(false);
  const [paymentFailure, setPaymentFailure] = useState<{
    message: string;
    code?: string;
    reason?: string;
    paymentId?: string;
    orderId?: string;
  } | null>(null);
  const [confirmedPaymentRef, setConfirmedPaymentRef] = useState('');
  const [confirmedProvider, setConfirmedProvider] = useState<PaymentProviderId>('razorpay');
  const [feesConfig, setFeesConfig] = useState<CheckoutFeesConfig>(() => getCheckoutFeesConfig());
  const [confirmedTotals, setConfirmedTotals] = useState<CheckoutChargesBreakdown | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchServerPaymentProviders(),
      fetchPaymentProvidersAdminConfig(),
      fetchCheckoutFeesConfigFromServer(),
    ]).then(([srvProviders, adminCfg, feeCfg]) => {
      if (!active) return;
      setServerProviders(srvProviders);
      setProvidersConfig(adminCfg);
      setFeesConfig(feeCfg);
      setProvidersLoaded(true);

      const enabledList = srvProviders.filter((p) => adminCfg.providers[p.id]?.enabled);
      const defaultEnabled = enabledList.find((p) => p.id === adminCfg.defaultProvider);
      const configuredDefault = defaultEnabled?.configured
        ? defaultEnabled
        : enabledList.find((p) => p.configured);
      if (configuredDefault) {
        setSelectedProvider(configuredDefault.id);
      } else if (defaultEnabled) {
        setSelectedProvider(defaultEnabled.id);
      } else if (enabledList[0]) {
        setSelectedProvider(enabledList[0].id);
      }
    });

    const onFeesUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ config?: CheckoutFeesConfig }>).detail;
      setFeesConfig(detail?.config || getCheckoutFeesConfig());
    };
    const onProvidersUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ config?: PaymentProvidersAdminConfig }>).detail;
      if (detail?.config) setProvidersConfig(detail.config);
    };
    window.addEventListener(CHECKOUT_FEES_EVENT, onFeesUpdated);
    window.addEventListener(PAYMENT_PROVIDERS_EVENT, onProvidersUpdated);
    return () => {
      active = false;
      window.removeEventListener(CHECKOUT_FEES_EVENT, onFeesUpdated);
      window.removeEventListener(PAYMENT_PROVIDERS_EVENT, onProvidersUpdated);
    };
  }, []);

  const enabledProviders = useMemo(() => {
    const list = serverProviders.filter((p) => providersConfig.providers[p.id]?.enabled);
    return list.sort((a, b) => {
      if (a.id === providersConfig.defaultProvider) return -1;
      if (b.id === providersConfig.defaultProvider) return 1;
      return 0;
    });
  }, [serverProviders, providersConfig]);

  const activeProviderStatus = useMemo(() => {
    return (
      enabledProviders.find((p) => p.id === selectedProvider) ||
      enabledProviders[0] ||
      serverProviders.find((p) => p.id === selectedProvider) ||
      null
    );
  }, [enabledProviders, serverProviders, selectedProvider]);

  // Delivery pricing preview (authoritative pricing is enforced server-side by the payment function)
  const deliveryBreakdown = useMemo(() => {
    return calculateDeliveryFee(items, selectedStore);
  }, [items, selectedStore]);

  const charges = useMemo(() => {
    return calculateCheckoutCharges({
      itemsTotal,
      storeDeliveryFee: deliveryBreakdown.totalDeliveryFee,
      storeDeliveryLabel: deliveryBreakdown.appliedRuleLabel,
      storeAmountNeededForFreeDelivery: deliveryBreakdown.amountNeededForFreeDelivery,
      config: feesConfig,
    });
  }, [itemsTotal, deliveryBreakdown, feesConfig]);

  const deliveryCharge = charges.deliveryFee;
  const convenienceFee = charges.convenienceFee;
  const paymentPlatformFee = charges.paymentPlatformFee;
  const grandTotal = charges.grandTotal;
  const belowMinOrder = minOrder > 0 && itemsTotal < minOrder;

  const handleGoogleCustomerSignIn = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setGoogleSigningIn(true);
    try {
      const { error } = await signInWithGoogle();
      if (error) {
        setAuthError(error);
        return;
      }
      showToast('Signed in with Google! You can now complete checkout.');
    } finally {
      setGoogleSigningIn(false);
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);

    const cleanEmail = authEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setAuthError('Please enter your email address.');
      return;
    }

    setAuthSubmitting(true);
    try {
      if (authMode === 'signin') {
        if (!authPassword) {
          setAuthError('Please enter your password.');
          return;
        }
        const { error } = await signInWithPassword(cleanEmail, authPassword);
        if (error) {
          setAuthError(error);
          return;
        }
        showToast('Signed in! You can now complete checkout.');
      } else if (authMode === 'signup') {
        if (authPassword.length < 6) {
          setAuthError('Password must be at least 6 characters.');
          return;
        }
        const { error, needsEmailConfirmation } = await signUp(
          cleanEmail,
          authPassword,
          authFullName
        );
        if (error) {
          setAuthError(error);
          return;
        }
        if (needsEmailConfirmation) {
          setAuthNotice(
            `Account created! Check ${cleanEmail} for your confirmation link, then return here to sign in.`
          );
          setAuthMode('signin');
          setAuthPassword('');
        } else {
          showToast('Account created and signed in!');
        }
      } else if (authMode === 'otp') {
        if (!otpSent) {
          const { error } = await signInWithOtp(cleanEmail);
          if (error) {
            setAuthError(error);
            return;
          }
          setOtpSent(true);
          setAuthNotice(
            `We sent a sign-in link and verification code to ${cleanEmail}. Click the link or enter the code below.`
          );
        } else {
          if (!authOtpCode.trim()) {
            setAuthError('Enter the verification code sent to your email.');
            return;
          }
          const { error } = await verifyEmailOtp(cleanEmail, authOtpCode);
          if (error) {
            setAuthError(error);
            return;
          }
          showToast('Email verified! You are signed in.');
        }
      }
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleDetailsSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      showToast('Please sign in first to continue to checkout.', 'error');
      return;
    }
    if (!form.name || !form.phone) {
      showToast('Please fill all required fields', 'error');
      return;
    }
    if (!form.address.trim()) {
      showToast('Please enter a delivery address', 'error');
      return;
    }
    if (belowMinOrder) {
      showToast(
        `Minimum order value is ${formatCurrency(minOrder)}. Please add more items.`,
        'error'
      );
      return;
    }
    setStep('payment');
  };

  // Finalize UI state after the server-side payment function has verified payment and saved the order
  const finalizeVerifiedOrder = async (
    result: VerifyCheckoutPaymentResult,
    activeForm: typeof form
  ) => {
    setOrderId(result.orderId);
    setOrderNumber(result.orderNumber);
    setConfirmedPaymentRef(result.paymentId);
    setConfirmedProvider(result.provider);
    setConfirmedDeliveryOtp(String(result.order?.delivery_otp || ''));

    if (selectedStore) {
      const notifyParams = {
        order: {
          ...result.order,
          order_number: result.orderNumber,
          customer_name: activeForm.name,
          customer_phone: activeForm.phone,
          customer_address: activeForm.address,
          customer_pincode: activeForm.pincode,
          items_total: result.breakdown.itemsTotal,
          delivery_charge: result.breakdown.deliveryFee,
          convenience_fee: result.breakdown.convenienceFee,
          payment_platform_fee: result.breakdown.paymentPlatformFee,
          grand_total: result.breakdown.grandTotal,
          utr_number: result.paymentId,
          payment_method: result.provider,
          notes: activeForm.notes.trim(),
        },
        store: selectedStore,
        items,
        utr: result.paymentId,
        isPickup: false,
      };

      if (result.notifications?.dispatchedByServer) {
        const recorded = recordServerOrderNotifications(notifyParams, result.notifications);
        setNotificationResult(recorded.storeManager);
        setCustomerNotifications(recorded.customer);
      } else {
        try {
          const notifyRes = await notifyStoreManagerOnPayment(notifyParams);
          setNotificationResult(notifyRes);
        } catch (err) {
          console.warn('Could not dispatch store manager WhatsApp/email notification:', err);
        }
      }
    }

    try {
      const myOrdersRaw = localStorage.getItem('farmlykart_my_order_ids');
      const myOrders: string[] = myOrdersRaw ? JSON.parse(myOrdersRaw) : [];
      if (!myOrders.includes(result.orderId)) myOrders.unshift(result.orderId);
      if (!myOrders.includes(result.orderNumber)) myOrders.unshift(result.orderNumber);
      localStorage.setItem('farmlykart_my_order_ids', JSON.stringify(myOrders));
      markOrderVerified(result.orderId, activeForm.phone);
      markOrderVerified(result.orderNumber, activeForm.phone);
      window.dispatchEvent(new CustomEvent('farmlykart_orders_updated'));
    } catch {
      // ignore
    }

    setConfirmedTotals(result.breakdown);
    clearCart();
    setStep('confirmed');
  };

  // Handle return callback from hosted gateways (Stripe, PhonePe, PayU, Cashfree redirect)
  useEffect(() => {
    if (!selectedStore || !user || items.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment_cancelled') === '1') {
      showToast('Payment was cancelled. You can choose a gateway and try again.');
      window.history.replaceState({}, '', '/checkout');
      return;
    }

    const returnProvider = params.get('payment_provider') as PaymentProviderId | null;
    if (!returnProvider) return;

    const pendingRaw = sessionStorage.getItem('farmlykart_pending_gateway_checkout');
    if (!pendingRaw) return;

    let pending: {
      checkoutToken: string;
      provider: PaymentProviderId;
      form: typeof form;
    } | null = null;
    try {
      pending = JSON.parse(pendingRaw);
    } catch {
      pending = null;
    }
    if (!pending?.checkoutToken) return;

    const sessionId = params.get('session_id') || undefined;
    const orderIdParam = params.get('order_id') || params.get('txnid') || undefined;
    const merchantTxId = params.get('merchant_tx_id') || undefined;

    setStep('payment');
    setGatewayPaying(true);

    getAuthCredentials()
      .then(async (authCreds) => {
        if (!authCreds?.token) {
          throw new Error('Please sign in again to finalize your order.');
        }
        const result = await verifyCheckoutPayment({
          accessToken: authCreds.token,
          authProvider: authCreds.provider,
          checkoutToken: pending!.checkoutToken,
          sessionId,
          orderId: orderIdParam,
          merchantTransactionId: merchantTxId,
        });
        sessionStorage.removeItem('farmlykart_pending_gateway_checkout');
        window.history.replaceState({}, '', '/checkout');
        setForm(pending!.form);
        await finalizeVerifiedOrder(result, pending!.form);
        showToast(
          `Payment verified via ${PAYMENT_PROVIDER_LABELS[returnProvider]}! Order confirmed.`
        );
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Payment verification failed.';
        showToast(msg, 'error');
        window.history.replaceState({}, '', '/checkout');
      })
      .finally(() => {
        setGatewayPaying(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStore?.id, user?.id]);

  const handleGatewayPayment = async () => {
    if (!selectedStore) return;
    if (!user) {
      showToast('Please sign in to proceed with payment.', 'error');
      return;
    }

    const provider = activeProviderStatus?.id || selectedProvider;
    const providerLabel = PAYMENT_PROVIDER_LABELS[provider];

    if (!activeProviderStatus?.configured) {
      showToast(`${providerLabel} is not configured on the server yet.`, 'error');
      return;
    }

    const authCreds = await getAuthCredentials();
    if (!authCreds?.token) {
      showToast('Your sign-in session expired. Please sign in again.', 'error');
      return;
    }

    setGatewayPaying(true);
    setPaymentFailure(null);
    try {
      // Step 1: Send checkout request to the server-side payment function
      // Server validates user token, computes authoritative prices/fees, and creates the gateway order
      const initiated = await initiateCheckoutPayment({
        accessToken: authCreds.token,
        authProvider: authCreds.provider,
        provider,
        storeId: selectedStore.id,
        items: items.map((item) => ({
          productId: item.product.id,
          quantity: item.quantity,
        })),
        delivery: {
          name: form.name,
          phone: form.phone,
          email: form.email || user.email || undefined,
          address: form.address,
          pincode: form.pincode,
          notes: form.notes,
        },
        returnUrl: `${window.location.origin}/checkout`,
      });

      // 1. Razorpay Standard Web Checkout
      if (provider === 'razorpay') {
        if (!initiated.gatewayOrder.keyId || !initiated.gatewayOrder.orderId) {
          throw new Error('Payment function did not return Razorpay order credentials.');
        }

        const checkoutResult = await openRazorpayCheckout({
          keyId: initiated.gatewayOrder.keyId,
          orderId: initiated.gatewayOrder.orderId,
          amountPaise: initiated.gatewayOrder.amountPaise,
          currency: initiated.gatewayOrder.currency,
          businessName: `FarmlyKart • ${selectedStore.name}`,
          description: `Order #${initiated.orderNumber}`,
          image: selectedStore.logo_url || undefined,
          customerName: form.name,
          customerPhone: form.phone,
          customerEmail: form.email || user.email || undefined,
          notes: {
            order_number: initiated.orderNumber,
            store_name: selectedStore.name,
            address: form.address.slice(0, 120),
          },
          onPaymentFailed: (failure: RazorpayPaymentFailure) => {
            setPaymentFailure({
              message: failure.description || failure.reason || 'Payment failed in Razorpay.',
              code: failure.code,
              reason: failure.reason,
              paymentId: failure.metadata?.payment_id,
              orderId: failure.metadata?.order_id || initiated.gatewayOrder.orderId,
            });
          },
        });

        setPaymentFailure(null);

        // Step 2: Send gateway payment proof back to the payment function to verify & create order on server
        const freshCreds = (await getAuthCredentials()) || authCreds;
        const verifiedResult = await verifyCheckoutPayment({
          accessToken: freshCreds.token,
          authProvider: freshCreds.provider,
          checkoutToken: initiated.checkoutToken,
          razorpay_order_id: checkoutResult.razorpay_order_id,
          razorpay_payment_id: checkoutResult.razorpay_payment_id,
          razorpay_signature: checkoutResult.razorpay_signature,
        });

        await finalizeVerifiedOrder(verifiedResult, form);
        showToast('Payment verified via Razorpay! Your order is confirmed.');
        return;
      }

      // 2. Cashfree Drop-in Modal Checkout
      if (provider === 'cashfree') {
        if (!initiated.gatewayOrder.paymentSessionId) {
          throw new Error('Cashfree did not return a payment session ID.');
        }

        await openCashfreeModalCheckout({
          paymentSessionId: initiated.gatewayOrder.paymentSessionId,
          mode:
            initiated.gatewayOrder.mode === 'production' || initiated.gatewayOrder.mode === 'live'
              ? 'production'
              : 'sandbox',
        });

        const freshCreds = (await getAuthCredentials()) || authCreds;
        const verifiedResult = await verifyCheckoutPayment({
          accessToken: freshCreds.token,
          authProvider: freshCreds.provider,
          checkoutToken: initiated.checkoutToken,
          orderId: initiated.gatewayOrder.orderId,
        });

        await finalizeVerifiedOrder(verifiedResult, form);
        showToast('Payment verified via Cashfree! Your order is confirmed.');
        return;
      }

      // 3. Hosted Redirect Gateways (Stripe, PhonePe, PayU)
      sessionStorage.setItem(
        'farmlykart_pending_gateway_checkout',
        JSON.stringify({
          checkoutToken: initiated.checkoutToken,
          provider,
          form,
        })
      );

      if ((provider === 'stripe' || provider === 'phonepe') && initiated.gatewayOrder.checkoutUrl) {
        window.location.assign(initiated.gatewayOrder.checkoutUrl);
        return;
      }

      if (
        provider === 'payu' &&
        initiated.gatewayOrder.payuActionUrl &&
        initiated.gatewayOrder.payuFields
      ) {
        const payuForm = document.createElement('form');
        payuForm.method = 'POST';
        payuForm.action = initiated.gatewayOrder.payuActionUrl;
        Object.entries(initiated.gatewayOrder.payuFields).forEach(([k, v]) => {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = k;
          input.value = v;
          payuForm.appendChild(input);
        });
        document.body.appendChild(payuForm);
        payuForm.submit();
        return;
      }

      throw new Error(`Could not launch ${providerLabel} checkout.`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : `${providerLabel} payment could not be completed.`;
      if (msg === 'PAYMENT_CANCELLED') {
        showToast(`${providerLabel} payment window closed. Click Pay to retry.`);
      } else if (err instanceof RazorpayCheckoutError) {
        setPaymentFailure({
          message: msg,
          code: err.failure?.code,
          reason: err.failure?.reason,
          paymentId: err.failure?.metadata?.payment_id,
          orderId: err.failure?.metadata?.order_id,
        });
        showToast(msg, 'error');
      } else {
        setPaymentFailure({ message: msg });
        showToast(msg, 'error');
      }
    } finally {
      setGatewayPaying(false);
    }
  };

  useEffect(() => {
    if (items.length === 0 && step !== 'confirmed') {
      navigate('/cart', { replace: true });
    }
  }, [items.length, step, navigate]);

  if (items.length === 0 && step !== 'confirmed') {
    return null;
  }

  return (
    <div className="mx-auto max-w-md px-4 py-5">
      {step !== 'confirmed' && (
        <button
          onClick={() => (step === 'details' ? navigate(-1) : setStep('details'))}
          className="mb-4 flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-gray-700 animate-fade-in"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
      )}

      {/* Progress steps */}
      <div className="mb-6 flex items-center gap-2">
        {[
          { key: 'details', label: 'Details' },
          { key: 'payment', label: 'Payment' },
          { key: 'confirmed', label: 'Confirmed' },
        ].map((s, i) => (
          <div key={s.key} className="flex items-center gap-2">
            <div
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                step === s.key || (step === 'confirmed' && s.key === 'payment')
                  ? 'bg-emerald-600 text-white'
                  : 'bg-gray-100 text-gray-400'
              }`}
            >
              {i + 1}
            </div>
            <span
              className={`text-xs font-medium ${
                step === s.key ? 'text-emerald-600' : 'text-gray-400'
              }`}
            >
              {s.label}
            </span>
            {i < 2 && <div className="h-px w-6 bg-gray-200" />}
          </div>
        ))}
      </div>

      {/* Customer Sign-In Gate (Required before checkout & payment) */}
      {step !== 'confirmed' && authLoading && (
        <div className="card p-6 flex items-center justify-center gap-2.5 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
          <span>Checking your account session...</span>
        </div>
      )}

      {step !== 'confirmed' && !authLoading && !user && (
        <div className="card p-5 space-y-4 border-emerald-200 animate-fade-in">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-extrabold text-gray-900 text-base">
                Sign in to Complete Checkout
              </h2>
              <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                Sign in with your customer account so your order and payment are securely verified on our server.
              </p>
            </div>
          </div>

          {/* Primary Google / Gmail Sign-In */}
          {isGoogleAuthAvailable && (
            <div className="space-y-3">
              <GoogleSignInButton
                onClick={handleGoogleCustomerSignIn}
                loading={googleSigningIn}
                label="Continue with Google / Gmail"
                className="w-full py-3"
              />
              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-gray-200" />
                <span className="mx-3 shrink-0 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  or continue with email
                </span>
                <div className="flex-grow border-t border-gray-200" />
              </div>
            </div>
          )}

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-gray-100 p-1">
            {(
              [
                { id: 'signin', label: 'Sign In' },
                { id: 'signup', label: 'Create Account' },
                { id: 'otp', label: 'Email Code' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setAuthMode(tab.id);
                  setAuthError(null);
                  setAuthNotice(null);
                  setOtpSent(false);
                }}
                className={`rounded-lg py-2 text-xs font-bold transition-all ${
                  authMode === tab.id
                    ? 'bg-white text-emerald-700 shadow-2xs'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3">
            {authMode === 'signup' && (
              <div>
                <label className="text-xs font-bold text-gray-700">Full Name</label>
                <input
                  type="text"
                  value={authFullName}
                  onChange={(e) => setAuthFullName(e.target.value)}
                  className="input-field mt-1"
                  placeholder="Your full name"
                  autoComplete="name"
                />
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-gray-700">Email Address *</label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                className="input-field mt-1"
                placeholder="you@example.com"
                autoComplete="email"
              />
            </div>

            {authMode !== 'otp' && (
              <div>
                <label className="text-xs font-bold text-gray-700">Password *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  className="input-field mt-1"
                  placeholder={authMode === 'signup' ? 'Create a password (min 6 chars)' : 'Enter your password'}
                  autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                />
              </div>
            )}

            {authMode === 'otp' && otpSent && (
              <div>
                <label className="text-xs font-bold text-gray-700">Verification Code *</label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={authOtpCode}
                  onChange={(e) => setAuthOtpCode(e.target.value.replace(/\s+/g, ''))}
                  className="input-field mt-1 font-mono tracking-widest"
                  placeholder="Enter 6-digit code"
                />
              </div>
            )}

            {authError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                <span className="leading-relaxed">{authError}</span>
              </div>
            )}

            {authNotice && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                <span className="leading-relaxed">{authNotice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="btn-primary w-full py-3 text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {authSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Please wait...
                </>
              ) : authMode === 'signin' ? (
                <>
                  <Lock className="h-4 w-4" /> Sign In &amp; Continue
                </>
              ) : authMode === 'signup' ? (
                <>
                  <UserCheck className="h-4 w-4" /> Create Account &amp; Continue
                </>
              ) : otpSent ? (
                <>
                  <CheckCircle2 className="h-4 w-4" /> Verify Code &amp; Sign In
                </>
              ) : (
                <>
                  <Mail className="h-4 w-4" /> Send Verification Code
                </>
              )}
            </button>
          </form>

          {/* Compact Order Total Reminder */}
          <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
            <span>
              {items.length} item{items.length !== 1 ? 's' : ''} in cart
            </span>
            <span className="font-bold text-gray-900">
              Total: {formatCurrency(grandTotal)}
            </span>
          </div>
        </div>
      )}

      {/* Signed-In Customer Banner */}
      {step !== 'confirmed' && !authLoading && user && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-emerald-50/80 border border-emerald-200 px-3.5 py-2.5 text-xs">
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
            onClick={async () => {
              await signOut();
              setStep('details');
              showToast('Signed out.');
            }}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      )}

      {/* Step 1: Delivery Details */}
      {step === 'details' && !authLoading && user && (
        <form onSubmit={handleDetailsSubmit} className="space-y-4 animate-fade-in">
          {belowMinOrder && (
            <div className="card p-4 border-amber-200 bg-amber-50/50 animate-fade-in">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-amber-800">Minimum order not met</p>
                  <p className="text-xs text-amber-600 mt-0.5">
                    Add {formatCurrency(minOrder - itemsTotal)} more to reach the minimum order value of {formatCurrency(minOrder)}.
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="card p-5">
            <h2 className="font-bold text-gray-900 mb-4">Delivery Address &amp; Details</h2>
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700">Full Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="input-field mt-1"
                  placeholder="Enter your name"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Phone Number *</label>
                <input
                  type="tel"
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="input-field mt-1"
                  placeholder="10-digit mobile number"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Email (for receipt)</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="input-field mt-1"
                  placeholder="you@example.com"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Delivery Address *</label>
                <textarea
                  required
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="input-field mt-1"
                  rows={3}
                  placeholder="Flat/House no, building/society name, street, landmark..."
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Pincode</label>
                <input
                  type="text"
                  value={form.pincode}
                  onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                  className="input-field mt-1"
                  placeholder="6-digit pincode"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Order Notes (optional)</label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="input-field mt-1"
                  placeholder="Special instructions (e.g., ring bell twice, leave at door)..."
                />
              </div>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="font-bold text-gray-900 mb-3">Order Summary</h2>
            <div className="space-y-2 text-sm">
              {items.map((item) => (
                <div key={item.product.id} className="flex justify-between">
                  <span className="text-gray-600">
                    {item.product.name} x {item.quantity}
                  </span>
                  <span className="font-medium text-gray-900">
                    {formatCurrency(item.product.price * item.quantity)}
                  </span>
                </div>
              ))}
              <div className="border-t border-gray-100 pt-2 flex justify-between items-start">
                <div>
                  <span className="text-gray-600 block">Delivery</span>
                  {charges.deliveryLabel && (
                    <span className="text-[11px] text-emerald-700 block font-medium">
                      {charges.deliveryLabel}
                    </span>
                  )}
                </div>
                <span className="font-medium text-gray-900">
                  {deliveryCharge === 0 ? (
                    <span className="text-emerald-600 font-bold">FREE</span>
                  ) : (
                    formatCurrency(deliveryCharge)
                  )}
                </span>
              </div>
              {charges.isDeliveryIncluded && deliveryCharge > 0 && charges.amountNeededForFreeDelivery > 0 && (
                <div className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800 font-medium flex items-center justify-between">
                  <span>Add {formatCurrency(charges.amountNeededForFreeDelivery)} more for FREE delivery</span>
                </div>
              )}
              {charges.isConvenienceIncluded && (
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">{charges.convenienceLabel}</span>
                  <span className="font-medium text-gray-900">
                    {charges.convenienceWaived || convenienceFee === 0 ? (
                      <span className="text-emerald-600 font-bold">
                        {charges.convenienceWaived ? 'FREE (Waived)' : 'FREE'}
                      </span>
                    ) : (
                      formatCurrency(convenienceFee)
                    )}
                  </span>
                </div>
              )}
              {charges.isPaymentPlatformIncluded && paymentPlatformFee > 0 && (
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">{charges.paymentPlatformLabel}</span>
                  <span className="font-medium text-gray-900">
                    {formatCurrency(paymentPlatformFee)}
                  </span>
                </div>
              )}
              <div className="border-t border-gray-100 pt-2 flex justify-between">
                <span className="font-bold text-gray-900">Total</span>
                <span className="text-lg font-extrabold text-emerald-600">
                  {formatCurrency(grandTotal)}
                </span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={belowMinOrder}
            className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {belowMinOrder
              ? `Minimum order: ${formatCurrency(minOrder)}`
              : <>Continue to Payment <ArrowRight className="h-4 w-4" /></>}
          </button>
        </form>
      )}

      {/* Step 2: Multi-Provider Payment Checkout (Admin-Configured, Server-Verified) */}
      {step === 'payment' && !authLoading && user && (
        <div className="space-y-4 animate-fade-in">
          {/* Payment Provider Selector when Admin enables multiple gateways */}
          {enabledProviders.length > 1 && (
            <div className="card p-4 space-y-2.5">
              <p className="text-xs font-extrabold uppercase tracking-wider text-gray-500">
                Select Payment Gateway
              </p>
              <div className="grid grid-cols-1 gap-2">
                {enabledProviders.map((prov) => {
                  const isSelected = (activeProviderStatus?.id || selectedProvider) === prov.id;
                  return (
                    <button
                      key={prov.id}
                      type="button"
                      onClick={() => setSelectedProvider(prov.id)}
                      className={`w-full text-left rounded-xl border p-3 transition-all flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/20'
                          : 'border-gray-200 bg-white hover:bg-gray-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-extrabold text-gray-900">{prov.name}</span>
                          {prov.id === providersConfig.defaultProvider && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              Recommended
                            </span>
                          )}
                          {prov.mode && prov.mode !== 'live' && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 capitalize">
                              {prov.mode}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-gray-500 truncate mt-0.5">
                          {prov.supportedMethods.join(' • ')}
                        </p>
                      </div>
                      <span
                        className={`h-4 w-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                          isSelected ? 'border-emerald-600 bg-emerald-600' : 'border-gray-300'
                        }`}
                      >
                        {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Active Payment Method Summary */}
          <div className="card p-4 border-emerald-200 bg-emerald-50/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <CreditCard className="h-4.5 w-4.5" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-extrabold text-gray-900">
                      {activeProviderStatus?.name || PAYMENT_PROVIDER_LABELS[selectedProvider]} Secure Checkout
                    </span>
                    {activeProviderStatus?.mode && activeProviderStatus.mode !== 'live' && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 capitalize">
                        {activeProviderStatus.mode} Mode
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-500">
                    {activeProviderStatus?.supportedMethods.join(', ') ||
                      'UPI (GPay, PhonePe, Paytm), Cards, NetBanking & Wallets'}
                  </p>
                </div>
              </div>
              <span className="text-sm font-black text-emerald-700">{formatCurrency(grandTotal)}</span>
            </div>
          </div>

          {/* Payment Gateway Hero Card */}
          <div className="rounded-3xl border-2 border-emerald-500 bg-gradient-to-br from-emerald-900 via-teal-950 to-slate-950 text-white p-5 sm:p-6 shadow-xl relative overflow-hidden">
            <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-emerald-500/20 blur-2xl pointer-events-none" />
            <div className="relative z-10 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-emerald-200 text-xs font-bold">
                  <Lock className="h-3.5 w-3.5 text-emerald-300" />
                  <span>
                    Powered by {activeProviderStatus?.name || PAYMENT_PROVIDER_LABELS[selectedProvider]}
                  </span>
                </div>
                <div className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300 bg-white/10 px-2.5 py-1 rounded-full">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Server Verified</span>
                </div>
              </div>

              <div>
                <p className="text-xs text-emerald-200/90 font-medium">Total Payable Amount</p>
                <h2 className="text-3xl font-black text-white mt-0.5">
                  {formatCurrency(grandTotal)}
                </h2>
                <div className="mt-2.5 rounded-xl bg-white/10 px-3 py-2 space-y-1 text-[11px] text-emerald-100/90">
                  <div className="flex justify-between">
                    <span>Items Subtotal</span>
                    <span className="font-semibold text-white">{formatCurrency(itemsTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery Cost</span>
                    <span className="font-semibold text-white">
                      {deliveryCharge === 0 ? 'FREE' : formatCurrency(deliveryCharge)}
                    </span>
                  </div>
                  {charges.isConvenienceIncluded && (
                    <div className="flex justify-between">
                      <span>{charges.convenienceLabel}</span>
                      <span className="font-semibold text-white">
                        {charges.convenienceWaived || convenienceFee === 0
                          ? 'FREE'
                          : formatCurrency(convenienceFee)}
                      </span>
                    </div>
                  )}
                  {charges.isPaymentPlatformIncluded && paymentPlatformFee > 0 && (
                    <div className="flex justify-between">
                      <span>{charges.paymentPlatformLabel}</span>
                      <span className="font-semibold text-white">
                        {formatCurrency(paymentPlatformFee)}
                      </span>
                    </div>
                  )}
                </div>
                <p className="text-xs text-emerald-100/80 mt-2 leading-relaxed">
                  Complete your payment securely through{' '}
                  {activeProviderStatus?.name || PAYMENT_PROVIDER_LABELS[selectedProvider]}. Your order is created and verified directly by our payment server.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] font-semibold text-white/90">
                {(activeProviderStatus?.supportedMethods || [
                  'UPI & QR Apps',
                  'Credit / Debit Cards',
                  'NetBanking',
                  'Instant Confirmation',
                ])
                  .slice(0, 4)
                  .map((method) => (
                    <div key={method} className="rounded-xl bg-white/10 px-3 py-2 flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                      <span className="truncate">{method}</span>
                    </div>
                  ))}
              </div>
            </div>
          </div>

          {paymentFailure && (
            <div className="card p-4 border-red-200 bg-red-50/80 space-y-1.5 animate-fade-in">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-4.5 w-4.5 text-red-600 shrink-0 mt-0.5" />
                <div className="text-xs text-red-900 space-y-1 min-w-0">
                  <p className="font-extrabold">Payment Failed</p>
                  <p className="text-red-800 leading-relaxed">{paymentFailure.message}</p>
                  {(paymentFailure.code || paymentFailure.paymentId) && (
                    <p className="font-mono text-[10px] text-red-700/90 break-all">
                      {paymentFailure.code ? `Code: ${paymentFailure.code}` : ''}
                      {paymentFailure.code && paymentFailure.paymentId ? ' · ' : ''}
                      {paymentFailure.paymentId ? `Ref: ${paymentFailure.paymentId}` : ''}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {providersLoaded && activeProviderStatus && !activeProviderStatus.configured ? (
            <div className="card p-5 border-amber-200 bg-amber-50/70 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 space-y-1.5">
                  <p className="font-extrabold text-sm">
                    {activeProviderStatus.name} Gateway Not Configured Yet
                  </p>
                  <p className="text-amber-800 leading-relaxed">
                    Platform Admins should add the required API keys (
                    {activeProviderStatus.envChecklist
                      .filter((i) => i.required)
                      .map((i) => i.key)
                      .join(', ')}
                    ) in server <strong>Settings &rarr; Secrets</strong> and test the connection in{' '}
                    <strong>Admin Portal &rarr; API Integrations</strong>.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="card p-5 space-y-3 border-emerald-200">
              <button
                type="button"
                onClick={handleGatewayPayment}
                disabled={gatewayPaying || !providersLoaded}
                className="btn-primary w-full py-4 text-sm font-extrabold shadow-lg hover:shadow-xl transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {gatewayPaying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Processing{' '}
                    {activeProviderStatus?.name || PAYMENT_PROVIDER_LABELS[selectedProvider]} Payment...
                  </>
                ) : !providersLoaded ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Checking Payment Gateways...
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" />
                    <span>
                      Pay {formatCurrency(grandTotal)} with{' '}
                      {activeProviderStatus?.name || PAYMENT_PROVIDER_LABELS[selectedProvider]}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <p className="text-[11px] text-center text-gray-400 leading-relaxed">
                By paying, you agree to our{' '}
                <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline font-semibold">Terms</a>,{' '}
                <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline font-semibold">Privacy</a> &amp;{' '}
                <a href="/returns" target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline font-semibold">Returns Policy</a>.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Step 3: Verified Confirmation */}
      {step === 'confirmed' && (
        <div className="text-center animate-fade-in py-8">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100">
            <Check className="h-10 w-10 text-emerald-600" />
          </div>
          <h2 className="mt-4 text-2xl font-extrabold text-gray-900">
            Payment Verified &amp; Order Confirmed!
          </h2>
          <p className="mt-2 text-sm text-gray-500">
            Your {PAYMENT_PROVIDER_LABELS[confirmedProvider]} payment was verified automatically and your order has been sent to the store for packing.
          </p>

          <div className="card mt-6 p-5 text-left">
            <div className="flex justify-between items-center mb-3">
              <span className="text-sm text-gray-500">Order Number</span>
              <span className="font-bold text-gray-900">{orderNumber}</span>
            </div>
            <div className="flex justify-between items-center mb-3">
              <span className="text-sm text-gray-500">Payment Gateway</span>
              <span className="text-xs font-bold text-gray-900">
                {PAYMENT_PROVIDER_LABELS[confirmedProvider]} Secure Pay
              </span>
            </div>
            {confirmedPaymentRef && (
              <div className="flex justify-between items-center mb-3">
                <span className="text-sm text-gray-500">Payment Reference ID</span>
                <span className="font-mono text-xs font-bold text-gray-900">{confirmedPaymentRef}</span>
              </div>
            )}
            <div className="flex justify-between items-center mb-3">
              <span className="text-sm text-gray-500">Fulfillment</span>
              <span className="font-medium text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded text-xs font-bold">
                🚚 Home Delivery (Direct from Farm)
              </span>
            </div>
            {confirmedTotals && (
              <div className="mb-3 rounded-xl bg-gray-50 border border-gray-100 p-3 space-y-1 text-xs">
                <div className="flex justify-between text-gray-600">
                  <span>Items Subtotal</span>
                  <span className="font-medium text-gray-900">{formatCurrency(confirmedTotals.itemsTotal)}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>Delivery Cost</span>
                  <span className="font-medium text-gray-900">
                    {confirmedTotals.deliveryFee === 0 ? 'FREE' : formatCurrency(confirmedTotals.deliveryFee)}
                  </span>
                </div>
                {confirmedTotals.convenienceFee > 0 && (
                  <div className="flex justify-between text-gray-600">
                    <span>{confirmedTotals.convenienceLabel}</span>
                    <span className="font-medium text-gray-900">{formatCurrency(confirmedTotals.convenienceFee)}</span>
                  </div>
                )}
                {confirmedTotals.paymentPlatformFee > 0 && (
                  <div className="flex justify-between text-gray-600">
                    <span>{confirmedTotals.paymentPlatformLabel}</span>
                    <span className="font-medium text-gray-900">{formatCurrency(confirmedTotals.paymentPlatformFee)}</span>
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-between items-center mb-3">
              <span className="text-sm text-gray-500">Amount Paid</span>
              <span className="font-bold text-emerald-600">
                {formatCurrency(confirmedTotals?.grandTotal ?? grandTotal)}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-500">Status</span>
              <span className="badge bg-emerald-50 text-emerald-700 border-emerald-200">
                Paid &amp; Verified via {PAYMENT_PROVIDER_LABELS[confirmedProvider]}
              </span>
            </div>

            {confirmedDeliveryOtp && (
              <div className="flex justify-between items-center">
                <span className="text-sm text-gray-500">Delivery OTP</span>
                <span className="font-mono font-bold text-sm tracking-widest text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
                  {confirmedDeliveryOtp}
                </span>
              </div>
            )}

            {/* Automatic Customer & Store Manager Notification Status (WhatsApp & Email) */}
            <div className="mt-4 pt-3 border-t border-gray-100 space-y-2.5">
              {/* Customer Automatic Receipt (Email & WhatsApp) */}
              {customerNotifications && (
                <div className="rounded-xl bg-teal-50/70 p-3 text-teal-950 border border-teal-200/80 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-xs font-bold text-teal-950 flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                      Your Order Confirmation Receipt
                    </p>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        customerNotifications.email.status === 'sent' || customerNotifications.whatsapp.status === 'sent'
                          ? 'bg-teal-600 text-white'
                          : 'bg-teal-100 text-teal-800'
                      }`}
                    >
                      {customerNotifications.email.status === 'sent' || customerNotifications.whatsapp.status === 'sent'
                        ? 'Auto-Sent'
                        : 'Saved on Account'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                    <div className="flex items-center gap-1.5 text-teal-900">
                      <Mail className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                      <span className="truncate">
                        {customerNotifications.email.status === 'sent'
                          ? `Email sent to ${customerNotifications.email.recipient}`
                          : customerNotifications.email.recipient
                            ? `Email queued for ${customerNotifications.email.recipient}`
                            : 'No email provided'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-teal-900">
                      <MessageCircle className="h-3.5 w-3.5 text-[#25D366] shrink-0" />
                      <span className="truncate">
                        {customerNotifications.whatsapp.status === 'sent'
                          ? `WhatsApp sent to +${customerNotifications.whatsapp.recipient}`
                          : customerNotifications.whatsapp.recipient
                            ? `WhatsApp ready for +${customerNotifications.whatsapp.recipient}`
                            : 'No phone provided'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* WhatsApp Alert to Store Manager */}
              <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50/80 p-3 text-emerald-950 border border-emerald-200/80">
                <MessageCircle className="h-4 w-4 text-[#25D366] shrink-0 mt-0.5" />
                <div className="text-xs flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="font-bold text-emerald-950">Store Manager WhatsApp Alert</p>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        notificationResult?.whatsapp.status === 'sent'
                          ? 'bg-emerald-600 text-white'
                          : notificationResult?.whatsapp.status === 'disabled'
                            ? 'bg-gray-200 text-gray-600'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {notificationResult?.whatsapp.status === 'sent'
                        ? 'Auto-Sent'
                        : notificationResult?.whatsapp.status === 'disabled'
                          ? 'Disabled'
                          : 'Logged & Ready'}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-800 mt-0.5 leading-relaxed">
                    {notificationResult?.whatsapp.status === 'sent' ? (
                      <>
                        Payment receipt automatically sent to store WhatsApp{' '}
                        <span className="font-semibold underline">+{notificationResult.recipientWhatsApp}</span>.
                      </>
                    ) : (
                      <>
                        Order payment alert logged for{' '}
                        <span className="font-semibold">
                          {notificationResult?.recipientWhatsApp
                            ? `+${notificationResult.recipientWhatsApp}`
                            : selectedStore?.manager_name || `${selectedStore?.name} Manager`}
                        </span>
                        . The store will send delivery updates to <span className="font-semibold underline">{form.phone}</span>.
                      </>
                    )}
                  </p>
                  {notificationResult?.whatsappFallbackUrl && notificationResult.whatsapp.status !== 'sent' && (
                    <a
                      href={notificationResult.whatsappFallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-[#1fb857] transition-colors"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Send Order Confirmation on Store WhatsApp
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>

              {/* Email Alert to Store Manager */}
              <div className="flex items-start gap-2.5 rounded-xl bg-blue-50/60 p-3 text-blue-900 border border-blue-200/70">
                <Mail className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                <div className="text-xs flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="font-bold text-blue-900">Store Manager Email Alert</p>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        notificationResult?.email.status === 'sent'
                          ? 'bg-blue-600 text-white'
                          : notificationResult?.email.status === 'disabled'
                            ? 'bg-gray-200 text-gray-600'
                            : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {notificationResult?.email.status === 'sent'
                        ? 'Auto-Sent'
                        : notificationResult?.email.status === 'disabled'
                          ? 'Disabled'
                          : 'Logged'}
                    </span>
                  </div>
                  <p className="text-[11px] text-blue-700 mt-0.5 leading-relaxed">
                    {notificationResult?.email.status === 'sent' ? (
                      <>
                        Payment confirmation &amp; packing slip automatically emailed to{' '}
                        <span className="font-semibold underline">{notificationResult.recipientEmail}</span>.
                      </>
                    ) : (
                      <>
                        Payment confirmation &amp; packing slip recorded for{' '}
                        <span className="font-semibold underline">
                          {notificationResult?.recipientEmail || selectedStore?.store_email || `${selectedStore?.name} Store Manager`}
                        </span>.
                      </>
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex gap-3">
            <button
              onClick={() => navigate(`/track/${orderId}`)}
              className="btn-primary flex-1"
            >
              Track Order
            </button>
            <button
              onClick={() => navigate('/')}
              className="btn-secondary flex-1"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
