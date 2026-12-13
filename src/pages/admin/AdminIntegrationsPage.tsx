import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Plug,
  CreditCard,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Copy,
  Check,
  Database,
  Bell,
  Mail,
  Truck,
  ArrowRight,
  Lock,
  Loader2,
  Webhook,
  Receipt,
  Save,
  RotateCcw,
  Star,
} from 'lucide-react';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useToast } from '@/context/ToastContext';
import { formatCurrency } from '@/lib/format';
import {
  fetchServerPaymentProviders,
  fetchPaymentProvidersAdminConfig,
  savePaymentProvidersAdminConfig,
  getPaymentProvidersAdminConfig,
  testPaymentProviderConnection,
  PAYMENT_PROVIDER_LABELS,
  type PaymentProviderId,
  type ServerPaymentProviderStatus,
  type PaymentProvidersAdminConfig,
  type ProviderConnectionTestResult,
} from '@/lib/paymentProviders';
import {
  fetchCheckoutFeesConfigFromServer,
  saveCheckoutFeesConfig,
  getCheckoutFeesConfig,
  calculateCheckoutCharges,
  DEFAULT_CHECKOUT_FEES_CONFIG,
  type CheckoutFeesConfig,
} from '@/lib/checkoutFees';
import { getActiveSupabaseCredentials } from '@/lib/supabase';
import { SupabaseConnectionModal } from '@/components/SupabaseConnectionModal';

interface NotificationGatewayStatus {
  emailConfigured: boolean;
  emailProvider: string | null;
  whatsappConfigured: boolean;
  whatsappProvider: string | null;
}

const PROVIDER_VERIFICATION_DETAILS: Record<
  PaymentProviderId,
  { protocol: string; endpoint: string; webhookNote: string }
> = {
  razorpay: {
    protocol: 'HMAC-SHA256 + Timing-Safe',
    endpoint: '/api/verify-payment',
    webhookNote: 'Validates x-razorpay-signature header',
  },
  cashfree: {
    protocol: 'Cashfree PG API v2023-08-01 + HMAC',
    endpoint: '/api/payments/verify',
    webhookNote: 'Validates x-webhook-signature + timestamp',
  },
  stripe: {
    protocol: 'Stripe Session API + HMAC-SHA256',
    endpoint: '/api/payments/verify',
    webhookNote: 'Validates stripe-signature header',
  },
  phonepe: {
    protocol: 'SHA-256 X-VERIFY Checksum',
    endpoint: '/api/payments/verify',
    webhookNote: 'Server-signed status verification',
  },
  payu: {
    protocol: 'SHA-512 Hash Verification',
    endpoint: '/api/payments/verify',
    webhookNote: 'Server-signed verify_payment API',
  },
};

export function AdminIntegrationsPage() {
  const { role } = useAdminAuth();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [serverProviders, setServerProviders] = useState<ServerPaymentProviderStatus[]>([]);
  const [providersConfig, setProvidersConfig] = useState<PaymentProvidersAdminConfig>(() =>
    getPaymentProvidersAdminConfig()
  );
  const [selectedProviderId, setSelectedProviderId] = useState<PaymentProviderId>('razorpay');
  const [savingProviders, setSavingProviders] = useState(false);
  const [testingProvider, setTestingProvider] = useState<PaymentProviderId | null>(null);
  const [providerTestResults, setProviderTestResults] = useState<
    Partial<Record<PaymentProviderId, ProviderConnectionTestResult>>
  >({});
  const [notifyStatus, setNotifyStatus] = useState<NotificationGatewayStatus | null>(null);
  const [copiedWebhookPath, setCopiedWebhookPath] = useState<string | null>(null);
  const [showSupabaseModal, setShowSupabaseModal] = useState(false);
  const [feesConfig, setFeesConfig] = useState<CheckoutFeesConfig>(() => getCheckoutFeesConfig());
  const [savingFees, setSavingFees] = useState(false);
  const [sampleOrderAmount, setSampleOrderAmount] = useState(500);

  const supabaseCreds = getActiveSupabaseCredentials();

  const loadStatuses = async () => {
    setLoading(true);
    try {
      const [providersList, adminProvidersCfg, notifyRes, loadedFees] = await Promise.all([
        fetchServerPaymentProviders(),
        fetchPaymentProvidersAdminConfig(),
        fetch('/api/notification-status', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetchCheckoutFeesConfigFromServer(),
      ]);
      setServerProviders(providersList);
      setProvidersConfig(adminProvidersCfg);
      setFeesConfig(loadedFees);
      if (notifyRes) {
        setNotifyStatus({
          emailConfigured: Boolean(notifyRes.emailConfigured),
          emailProvider: notifyRes.emailProvider || null,
          whatsappConfigured: Boolean(notifyRes.whatsappConfigured),
          whatsappProvider: notifyRes.whatsappProvider || null,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (role === 'admin') {
      loadStatuses();
    }
  }, [role]);

  // Platform Admin exclusive access
  if (role !== 'admin') {
    return <Navigate to="/admin/dashboard" replace />;
  }

  const activeProvider: ServerPaymentProviderStatus | undefined =
    serverProviders.find((p) => p.id === selectedProviderId) || serverProviders[0];
  const activeTestResult = providerTestResults[selectedProviderId] || null;
  const configuredCount = serverProviders.filter((p) => p.configured).length;
  const enabledCount = Object.values(providersConfig.providers).filter((p) => p.enabled).length;

  const handleTestProvider = async (providerId: PaymentProviderId) => {
    setTestingProvider(providerId);
    try {
      const result = await testPaymentProviderConnection(providerId);
      setProviderTestResults((prev) => ({ ...prev, [providerId]: result }));
      if (result.success) {
        showToast(result.message);
      } else {
        showToast(result.message, 'error');
      }
    } finally {
      setTestingProvider(null);
    }
  };

  const handleToggleProviderEnabled = (providerId: PaymentProviderId, enabled: boolean) => {
    setProvidersConfig((prev) => {
      const nextProviders = {
        ...prev.providers,
        [providerId]: { ...prev.providers[providerId], enabled },
      };
      let nextDefault = prev.defaultProvider;
      if (!enabled && prev.defaultProvider === providerId) {
        const fallback = (Object.keys(nextProviders) as PaymentProviderId[]).find(
          (id) => nextProviders[id].enabled
        );
        if (fallback) nextDefault = fallback;
      } else if (enabled && !Object.values(prev.providers).some((p) => p.enabled)) {
        nextDefault = providerId;
      }
      return { ...prev, defaultProvider: nextDefault, providers: nextProviders };
    });
  };

  const handleSetDefaultProvider = (providerId: PaymentProviderId) => {
    setProvidersConfig((prev) => ({
      ...prev,
      defaultProvider: providerId,
      providers: {
        ...prev.providers,
        [providerId]: { ...prev.providers[providerId], enabled: true },
      },
    }));
  };

  const handleSaveProvidersConfig = async () => {
    if (!Object.values(providersConfig.providers).some((p) => p.enabled)) {
      showToast('Please enable at least one payment provider for customer checkout.', 'error');
      return;
    }
    setSavingProviders(true);
    try {
      const saved = await savePaymentProvidersAdminConfig(providersConfig);
      setProvidersConfig(saved);
      showToast('Payment gateway settings saved and applied to checkout.');
    } catch {
      showToast('Could not save payment gateway settings. Please try again.', 'error');
    } finally {
      setSavingProviders(false);
    }
  };

  const handleCopyWebhook = (webhookPath: string, providerName: string) => {
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${webhookPath}` : webhookPath;
    navigator.clipboard?.writeText(fullUrl);
    setCopiedWebhookPath(webhookPath);
    showToast(`${providerName} Webhook URL copied`);
    setTimeout(() => setCopiedWebhookPath(null), 2000);
  };

  const handleSaveFees = async () => {
    setSavingFees(true);
    try {
      const saved = await saveCheckoutFeesConfig(feesConfig);
      setFeesConfig(saved);
      showToast('Checkout payment fee settings saved and applied for all users.');
    } catch {
      showToast('Could not save checkout fee settings. Please try again.', 'error');
    } finally {
      setSavingFees(false);
    }
  };

  const handleResetFees = async () => {
    setSavingFees(true);
    try {
      const reset = await saveCheckoutFeesConfig(DEFAULT_CHECKOUT_FEES_CONFIG);
      setFeesConfig(reset);
      showToast('Checkout fee settings reset to defaults.');
    } catch {
      showToast('Could not reset checkout fee settings.', 'error');
    } finally {
      setSavingFees(false);
    }
  };

  const sampleBillPreview = calculateCheckoutCharges({
    itemsTotal: Math.max(1, sampleOrderAmount || 0),
    storeDeliveryFee: 25,
    storeDeliveryLabel: 'Store Delivery Rule',
    storeAmountNeededForFreeDelivery: 0,
    config: feesConfig,
  });

  const supabaseHost = (() => {
    try {
      return supabaseCreds.url ? new URL(supabaseCreds.url).hostname : 'Not configured';
    } catch {
      return supabaseCreds.url || 'Not configured';
    }
  })();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800 mb-1.5">
            <Plug className="h-3 w-3 text-emerald-600" />
            <span>Platform Admin API Hub</span>
          </div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">
            API Integrations &amp; Payment Gateways
          </h1>
          <p className="text-xs text-gray-500 mt-0.5 max-w-2xl">
            Configure and verify Razorpay, Cashfree, Stripe, PhonePe, and PayU payment gateways alongside checkout fee rules, store manager alerts, database, Gmail, and courier APIs.
          </p>
        </div>

        <button
          type="button"
          onClick={loadStatuses}
          disabled={loading}
          className="btn-secondary text-xs sm:text-sm flex items-center gap-1.5 self-start sm:self-center"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh All Statuses</span>
        </button>
      </div>

      {/* Security notice banner */}
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
          <Lock className="h-4.5 w-4.5" />
        </div>
        <div className="text-xs text-emerald-950 space-y-0.5">
          <p className="font-extrabold">Server-Side API Key Protection Active</p>
          <p className="text-emerald-800 leading-relaxed">
            Private gateway API keys (<code className="font-mono bg-white px-1 py-0.5 rounded border border-emerald-200">RAZORPAY_KEY_SECRET</code>,{' '}
            <code className="font-mono bg-white px-1 py-0.5 rounded border border-emerald-200">CASHFREE_SECRET_KEY</code>,{' '}
            <code className="font-mono bg-white px-1 py-0.5 rounded border border-emerald-200">STRIPE_SECRET_KEY</code>,{' '}
            <code className="font-mono bg-white px-1 py-0.5 rounded border border-emerald-200">PHONEPE_SALT_KEY</code>,{' '}
            <code className="font-mono bg-white px-1 py-0.5 rounded border border-emerald-200">PAYU_MERCHANT_SALT</code>) are read exclusively on the server and never stored in browser code. Add them via <strong>Settings &rarr; Secrets</strong>, then test &amp; enable each gateway below.
          </p>
        </div>
      </div>

      {/* ================================================================= */}
      {/* 1. MULTI-PROVIDER PAYMENT GATEWAYS HUB                            */}
      {/* ================================================================= */}
      <div className="card p-6 border-2 border-emerald-200 shadow-sm space-y-5 bg-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-md">
              <CreditCard className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black text-gray-900">Payment Gateway Providers</h2>
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
                  {configuredCount} of {serverProviders.length || 5} Configured
                </span>
                <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-extrabold text-indigo-800">
                  {enabledCount} Enabled at Checkout
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Select any payment provider below to inspect its API key status, test live server authentication, copy its webhook URL, and toggle it on or off for customers.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveProvidersConfig}
            disabled={savingProviders}
            className="btn-primary text-xs sm:text-sm py-2.5 px-4 shrink-0 flex items-center justify-center gap-2 shadow-sm"
          >
            {savingProviders ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Saving Gateways...</span>
              </>
            ) : (
              <>
                <Save className="h-4 w-4" />
                <span>Save Gateway Settings</span>
              </>
            )}
          </button>
        </div>

        {/* Provider Selector Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {(serverProviders.length > 0
            ? serverProviders
            : ([
                { id: 'razorpay', name: 'Razorpay', configured: false, mode: null },
                { id: 'cashfree', name: 'Cashfree Payments', configured: false, mode: null },
                { id: 'stripe', name: 'Stripe', configured: false, mode: null },
                { id: 'phonepe', name: 'PhonePe PG', configured: false, mode: null },
                { id: 'payu', name: 'PayU India', configured: false, mode: null },
              ] as Pick<ServerPaymentProviderStatus, 'id' | 'name' | 'configured' | 'mode'>[])
          ).map((prov) => {
            const isSelected = selectedProviderId === prov.id;
            const isEnabled = Boolean(providersConfig.providers[prov.id]?.enabled);
            const isDefault = providersConfig.defaultProvider === prov.id;
            return (
              <button
                key={prov.id}
                type="button"
                onClick={() => setSelectedProviderId(prov.id)}
                className={`text-left rounded-2xl border p-3 transition-all ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/20 shadow-xs'
                    : 'border-gray-200 bg-gray-50/60 hover:bg-gray-100/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-extrabold text-gray-900 truncate">
                    {prov.name}
                  </span>
                  <span
                    className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                      prov.configured ? 'bg-emerald-500' : 'bg-amber-400'
                    }`}
                    title={prov.configured ? 'Server API keys configured' : 'API secrets required'}
                  />
                </div>
                <div className="mt-2 flex items-center gap-1 flex-wrap">
                  {isDefault && (
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white uppercase">
                      <Star className="h-2.5 w-2.5 fill-current" /> Primary
                    </span>
                  )}
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      isEnabled
                        ? 'bg-indigo-100 text-indigo-800'
                        : 'bg-gray-200 text-gray-600'
                    }`}
                  >
                    {isEnabled ? 'Enabled' : 'Off'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Provider Detail Panel */}
        {activeProvider && (
          <div className="rounded-2xl border border-gray-200 bg-gray-50/40 p-5 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-gray-200/80">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-black text-gray-900">{activeProvider.name}</h3>
                  {activeProvider.configured ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" />
                      Connected ({activeProvider.mode === 'live' ? 'Live Mode' : activeProvider.mode === 'sandbox' ? 'Sandbox Mode' : 'Test Mode'})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-900">
                      <AlertCircle className="h-3 w-3" />
                      Server API Keys Required
                    </span>
                  )}
                  {providersConfig.defaultProvider === activeProvider.id && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-extrabold text-indigo-800">
                      <Star className="h-3 w-3 fill-current" />
                      Primary Checkout Gateway
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-1">{activeProvider.tagline}</p>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                <label className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 cursor-pointer">
                  <span className="text-xs font-bold text-gray-700">Enable at Checkout</span>
                  <input
                    type="checkbox"
                    checked={Boolean(providersConfig.providers[activeProvider.id]?.enabled)}
                    onChange={(e) =>
                      handleToggleProviderEnabled(activeProvider.id, e.target.checked)
                    }
                    className="h-4 w-4 accent-emerald-600 rounded"
                  />
                </label>

                {providersConfig.defaultProvider !== activeProvider.id && (
                  <button
                    type="button"
                    onClick={() => handleSetDefaultProvider(activeProvider.id)}
                    className="btn-secondary text-xs py-2 px-3 flex items-center gap-1.5"
                  >
                    <Star className="h-3.5 w-3.5 text-amber-500" />
                    <span>Set as Primary</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleTestProvider(activeProvider.id)}
                  disabled={testingProvider === activeProvider.id}
                  className="btn-primary text-xs py-2 px-3.5 flex items-center gap-1.5 shadow-xs"
                >
                  {testingProvider === activeProvider.id ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Testing API...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Test Live {PAYMENT_PROVIDER_LABELS[activeProvider.id]} Connection</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Live Connection Test Result Banner */}
            {activeTestResult && (
              <div
                className={`rounded-2xl p-4 border text-xs flex items-start gap-2.5 animate-fade-in ${
                  activeTestResult.success
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-rose-50 border-rose-200 text-rose-950'
                }`}
              >
                {activeTestResult.success ? (
                  <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4.5 w-4.5 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <p className="font-extrabold">
                    {activeTestResult.success
                      ? `${activeProvider.name} API Authentication Verified`
                      : `${activeProvider.name} API Connection Check Failed`}
                  </p>
                  <p className="opacity-90 leading-relaxed">{activeTestResult.message}</p>
                </div>
              </div>
            )}

            {/* Provider Configuration Details Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Active Key / Merchant ID
                </p>
                <p className="font-mono text-xs font-extrabold text-gray-900">
                  {activeProvider.keyPreview || 'Not configured'}
                </p>
                <p className="text-[11px] text-gray-500">
                  {activeProvider.configured
                    ? `Environment: ${activeProvider.mode === 'live' ? 'Production Live' : 'Sandbox / Test'}`
                    : 'Add required API keys in Settings → Secrets'}
                </p>
              </div>

              <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Server Verification
                </p>
                <p className="text-xs font-extrabold text-emerald-800 flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  {PROVIDER_VERIFICATION_DETAILS[activeProvider.id].protocol}
                </p>
                <p className="text-[11px] text-gray-500">
                  Verified on{' '}
                  <code className="font-mono">
                    {PROVIDER_VERIFICATION_DETAILS[activeProvider.id].endpoint}
                  </code>
                </p>
              </div>

              <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  Webhook Security
                </p>
                <p className="text-xs font-extrabold text-gray-900 flex items-center gap-1.5">
                  <Webhook className="h-3.5 w-3.5 text-indigo-600" />
                  {activeProvider.webhookConfigured ? 'Secret Configured' : 'Optional (Not Set)'}
                </p>
                <p className="text-[11px] text-gray-500">
                  {PROVIDER_VERIFICATION_DETAILS[activeProvider.id].webhookNote}
                </p>
              </div>
            </div>

            {/* Webhook URL & Server Secrets Checklist */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-2">
                <p className="text-xs font-extrabold text-gray-900 flex items-center gap-1.5">
                  <Webhook className="h-4 w-4 text-emerald-600" />
                  {activeProvider.name} Webhook Endpoint URL
                </p>
                <p className="text-[11px] text-gray-500">
                  Register this server endpoint in your {activeProvider.name} Merchant Dashboard for real-time payment event verification:
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-xl bg-gray-100 border border-gray-200 px-3 py-2 text-[11px] font-mono text-gray-800">
                    {typeof window !== 'undefined'
                      ? `${window.location.origin}${activeProvider.webhookPath}`
                      : activeProvider.webhookPath}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyWebhook(activeProvider.webhookPath, activeProvider.name)
                    }
                    className="btn-secondary text-xs py-2 px-3 shrink-0 flex items-center gap-1"
                  >
                    {copiedWebhookPath === activeProvider.webhookPath ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {copiedWebhookPath === activeProvider.webhookPath ? 'Copied' : 'Copy'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-2">
                <p className="text-xs font-extrabold text-gray-900">
                  Required Server API Keys (Settings &rarr; Secrets)
                </p>
                <ul className="space-y-1.5 text-[11px] text-gray-600">
                  {activeProvider.envChecklist.map((item) => (
                    <li key={item.key} className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <code className="font-mono font-bold text-gray-900">{item.key}</code>
                        <p className="text-[10px] text-gray-400 truncate">{item.description}</p>
                      </div>
                      <span
                        className={`shrink-0 font-bold ${
                          item.isSet
                            ? 'text-emerald-700'
                            : item.required
                              ? 'text-amber-700'
                              : 'text-gray-400'
                        }`}
                      >
                        {item.isSet
                          ? item.isSecret
                            ? '✓ Set (Server-Only)'
                            : '✓ Set'
                          : item.required
                            ? 'Required'
                            : 'Optional'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* 1B. CHECKOUT PAYMENT COSTS (ADMIN-DECIDED FEE CONTROLS)           */}
      {/* ================================================================= */}
      <div className="card p-6 border-2 border-indigo-200 shadow-sm space-y-5 bg-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-700 text-white shadow-md">
              <Receipt className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black text-gray-900">Checkout Payment Costs</h2>
                <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-indigo-800">
                  Admin Decided
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-1 max-w-2xl">
                Decide whether customer checkout payments include Delivery Cost, Convenience Cost, and Payment Platform Cost (e.g., Razorpay gateway fee). Saved rules apply globally across Cart &amp; Checkout.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetFees}
              disabled={savingFees}
              className="btn-secondary text-xs py-2.5 px-3.5 flex items-center gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              onClick={handleSaveFees}
              disabled={savingFees}
              className="btn-primary text-xs sm:text-sm py-2.5 px-4 flex items-center gap-1.5 shadow-sm"
            >
              {savingFees ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  <span>Save Fee Settings</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 3 Configurable Cost Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Card 1: Delivery Cost */}
          <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 space-y-3.5 flex flex-col">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-gray-900">1. Delivery Cost</p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Charge store delivery or a platform-wide flat fee
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={feesConfig.includeDeliveryCost}
                  onChange={(e) =>
                    setFeesConfig((prev) => ({ ...prev, includeDeliveryCost: e.target.checked }))
                  }
                  className="sr-only peer"
                />
                <div className="w-10 h-5.5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:bg-emerald-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:after:translate-x-4.5" />
              </label>
            </div>

            {feesConfig.includeDeliveryCost ? (
              <div className="space-y-3 pt-1 border-t border-gray-200/80">
                <div>
                  <label className="text-[11px] font-bold text-gray-700 block mb-1">
                    Delivery Pricing Source
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setFeesConfig((prev) => ({ ...prev, deliveryCostMode: 'store_rules' }))
                      }
                      className={`rounded-xl px-2.5 py-2 text-[11px] font-bold border transition-colors ${
                        feesConfig.deliveryCostMode === 'store_rules'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      Store Rules
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFeesConfig((prev) => ({ ...prev, deliveryCostMode: 'platform_flat' }))
                      }
                      className={`rounded-xl px-2.5 py-2 text-[11px] font-bold border transition-colors ${
                        feesConfig.deliveryCostMode === 'platform_flat'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      Platform Flat
                    </button>
                  </div>
                </div>

                {feesConfig.deliveryCostMode === 'platform_flat' ? (
                  <div className="space-y-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-gray-700 block mb-1">
                        Platform Delivery Fee (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step="1"
                        value={feesConfig.platformDeliveryFee}
                        onChange={(e) =>
                          setFeesConfig((prev) => ({
                            ...prev,
                            platformDeliveryFee: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="input-field text-xs py-2"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-gray-700 block mb-1">
                        Free Delivery Above (₹, 0 = always charge)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        step="10"
                        value={feesConfig.platformFreeDeliveryAbove}
                        onChange={(e) =>
                          setFeesConfig((prev) => ({
                            ...prev,
                            platformFreeDeliveryAbove: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="input-field text-xs py-2"
                      />
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-gray-500 bg-white rounded-xl p-2.5 border border-gray-200 leading-relaxed">
                    Uses each store&rsquo;s delivery tiers &amp; free-delivery thresholds configured in Store Management.
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5 text-[11px] text-emerald-800 font-semibold">
                Delivery cost is disabled (FREE ₹0 across all checkouts).
              </div>
            )}
          </div>

          {/* Card 2: Convenience Cost */}
          <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 space-y-3.5 flex flex-col">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-gray-900">2. Convenience Cost</p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Platform handling / order processing fee
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={feesConfig.includeConvenienceCost}
                  onChange={(e) =>
                    setFeesConfig((prev) => ({ ...prev, includeConvenienceCost: e.target.checked }))
                  }
                  className="sr-only peer"
                />
                <div className="w-10 h-5.5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:bg-indigo-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:after:translate-x-4.5" />
              </label>
            </div>

            {feesConfig.includeConvenienceCost ? (
              <div className="space-y-2.5 pt-1 border-t border-gray-200/80">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setFeesConfig((prev) => ({ ...prev, convenienceFeeType: 'fixed' }))
                    }
                    className={`rounded-xl px-2.5 py-2 text-[11px] font-bold border transition-colors ${
                      feesConfig.convenienceFeeType === 'fixed'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    Fixed (₹)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFeesConfig((prev) => ({
                        ...prev,
                        convenienceFeeType: 'percentage',
                        convenienceFeeValue: Math.min(prev.convenienceFeeValue, 25),
                      }))
                    }
                    className={`rounded-xl px-2.5 py-2 text-[11px] font-bold border transition-colors ${
                      feesConfig.convenienceFeeType === 'percentage'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    Percentage (%)
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-gray-700 block mb-1">
                      {feesConfig.convenienceFeeType === 'percentage' ? 'Rate (%)' : 'Amount (₹)'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={feesConfig.convenienceFeeType === 'percentage' ? 25 : 10000}
                      step="0.5"
                      value={feesConfig.convenienceFeeValue}
                      onChange={(e) =>
                        setFeesConfig((prev) => ({
                          ...prev,
                          convenienceFeeValue: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="input-field text-xs py-2"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-700 block mb-1">
                      Waive Above (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      step="10"
                      value={feesConfig.waiveConvenienceAbove}
                      onChange={(e) =>
                        setFeesConfig((prev) => ({
                          ...prev,
                          waiveConvenienceAbove: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      placeholder="0 = never"
                      className="input-field text-xs py-2"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-700 block mb-1">
                    Checkout Display Label
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={feesConfig.convenienceFeeLabel}
                    onChange={(e) =>
                      setFeesConfig((prev) => ({ ...prev, convenienceFeeLabel: e.target.value }))
                    }
                    placeholder="Convenience Fee"
                    className="input-field text-xs py-2"
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-gray-100 border border-gray-200 p-2.5 text-[11px] text-gray-600">
                Convenience cost is currently <strong>OFF</strong> (not added to customer bills).
              </div>
            )}
          </div>

          {/* Card 3: Payment Platform Cost */}
          <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 space-y-3.5 flex flex-col">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-gray-900">3. Payment Platform Cost</p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Razorpay gateway processing surcharge
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={feesConfig.includePaymentPlatformCost}
                  onChange={(e) =>
                    setFeesConfig((prev) => ({
                      ...prev,
                      includePaymentPlatformCost: e.target.checked,
                    }))
                  }
                  className="sr-only peer"
                />
                <div className="w-10 h-5.5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:bg-violet-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:after:translate-x-4.5" />
              </label>
            </div>

            {feesConfig.includePaymentPlatformCost ? (
              <div className="space-y-2.5 pt-1 border-t border-gray-200/80">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setFeesConfig((prev) => ({
                        ...prev,
                        paymentPlatformFeeType: 'percentage',
                        paymentPlatformFeeValue: Math.min(prev.paymentPlatformFeeValue, 15),
                      }))
                    }
                    className={`rounded-xl px-2.5 py-2 text-[11px] font-bold border transition-colors ${
                      feesConfig.paymentPlatformFeeType === 'percentage'
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    Percentage (%)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFeesConfig((prev) => ({ ...prev, paymentPlatformFeeType: 'fixed' }))
                    }
                    className={`rounded-xl px-2.5 py-2 text-[11px] font-bold border transition-colors ${
                      feesConfig.paymentPlatformFeeType === 'fixed'
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    Fixed (₹)
                  </button>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-700 block mb-1">
                    {feesConfig.paymentPlatformFeeType === 'percentage'
                      ? 'Gateway Rate (% of subtotal + delivery + convenience)'
                      : 'Fixed Platform Charge (₹)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={feesConfig.paymentPlatformFeeType === 'percentage' ? 15 : 10000}
                    step="0.1"
                    value={feesConfig.paymentPlatformFeeValue}
                    onChange={(e) =>
                      setFeesConfig((prev) => ({
                        ...prev,
                        paymentPlatformFeeValue: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="input-field text-xs py-2"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-gray-700 block mb-1">
                    Checkout Display Label
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={feesConfig.paymentPlatformFeeLabel}
                    onChange={(e) =>
                      setFeesConfig((prev) => ({
                        ...prev,
                        paymentPlatformFeeLabel: e.target.value,
                      }))
                    }
                    placeholder="Payment Platform Fee"
                    className="input-field text-xs py-2"
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-gray-100 border border-gray-200 p-2.5 text-[11px] text-gray-600">
                Payment platform cost is currently <strong>OFF</strong> (absorbed by platform).
              </div>
            )}
          </div>
        </div>

        {/* Live Sample Bill Preview */}
        <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-indigo-200/70">
            <div>
              <p className="text-xs font-extrabold text-indigo-950">Live Customer Checkout Bill Preview</p>
              <p className="text-[11px] text-indigo-700">
                Previewing how a sample order (with ₹25 store delivery rule) will appear on Cart &amp; Razorpay Checkout
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="text-[11px] font-bold text-indigo-900">Sample Cart (₹):</label>
              <input
                type="number"
                min={10}
                max={50000}
                step="50"
                value={sampleOrderAmount}
                onChange={(e) => setSampleOrderAmount(Math.max(1, Number(e.target.value) || 0))}
                className="w-24 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-xs font-bold text-gray-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 text-xs">
            <div className="rounded-xl bg-white border border-indigo-100 p-2.5">
              <p className="text-[10px] font-bold uppercase text-gray-400">Items Subtotal</p>
              <p className="font-extrabold text-gray-900 mt-0.5">
                {formatCurrency(sampleBillPreview.itemsTotal)}
              </p>
            </div>
            <div className="rounded-xl bg-white border border-indigo-100 p-2.5">
              <p className="text-[10px] font-bold uppercase text-gray-400">Delivery Cost</p>
              <p className="font-extrabold text-gray-900 mt-0.5">
                {sampleBillPreview.deliveryFee === 0 ? (
                  <span className="text-emerald-600">FREE</span>
                ) : (
                  formatCurrency(sampleBillPreview.deliveryFee)
                )}
              </p>
            </div>
            <div className="rounded-xl bg-white border border-indigo-100 p-2.5">
              <p className="text-[10px] font-bold uppercase text-gray-400 truncate">
                {sampleBillPreview.convenienceLabel}
              </p>
              <p className="font-extrabold text-gray-900 mt-0.5">
                {!sampleBillPreview.isConvenienceIncluded ? (
                  <span className="text-gray-400">OFF</span>
                ) : sampleBillPreview.convenienceWaived ? (
                  <span className="text-emerald-600">FREE (Waived)</span>
                ) : (
                  formatCurrency(sampleBillPreview.convenienceFee)
                )}
              </p>
            </div>
            <div className="rounded-xl bg-white border border-indigo-100 p-2.5">
              <p className="text-[10px] font-bold uppercase text-gray-400 truncate">
                {sampleBillPreview.paymentPlatformLabel}
              </p>
              <p className="font-extrabold text-gray-900 mt-0.5">
                {!sampleBillPreview.isPaymentPlatformIncluded ? (
                  <span className="text-gray-400">OFF</span>
                ) : (
                  formatCurrency(sampleBillPreview.paymentPlatformFee)
                )}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-600 text-white p-2.5 col-span-2 sm:col-span-1">
              <p className="text-[10px] font-bold uppercase text-emerald-100">Razorpay Total</p>
              <p className="font-black text-base mt-0.5">
                {formatCurrency(sampleBillPreview.grandTotal)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* 2. OTHER PLATFORM API INTEGRATIONS GRID                           */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Automatic Store Manager Notification APIs */}
        <div className="card p-5 space-y-3 border border-gray-200 bg-white">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <Bell className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-gray-900">Store Manager Alert APIs</h3>
                <p className="text-[11px] text-gray-500">Auto WhatsApp &amp; Email on Razorpay payment</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
              <p className="text-[10px] font-bold uppercase text-gray-400">WhatsApp API</p>
              <p className="font-extrabold text-gray-900 mt-0.5 capitalize">
                {notifyStatus?.whatsappConfigured
                  ? notifyStatus.whatsappProvider?.replace('_', ' ')
                  : 'Not Configured'}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5">Meta Cloud / Twilio / Webhook</p>
            </div>
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
              <p className="text-[10px] font-bold uppercase text-gray-400">Email API</p>
              <p className="font-extrabold text-gray-900 mt-0.5 capitalize">
                {notifyStatus?.emailConfigured ? notifyStatus.emailProvider : 'Not Configured'}
              </p>
              <p className="text-[10px] text-gray-500 mt-0.5">Resend / Brevo / Webhook</p>
            </div>
          </div>
        </div>

        {/* Supabase Database API */}
        <div className="card p-5 space-y-3 border border-gray-200 bg-white">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <Database className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-gray-900">Supabase Cloud Database API</h3>
                <p className="text-[11px] text-gray-500">Stores, products, orders &amp; banner sync</p>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                supabaseCreds.isConfigured
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {supabaseCreds.isConfigured ? 'Connected' : 'Not Connected'}
            </span>
          </div>

          <p className="font-mono text-[11px] text-gray-600 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 truncate">
            {supabaseHost}
          </p>

          <button
            type="button"
            onClick={() => setShowSupabaseModal(true)}
            className="btn-secondary w-full text-xs py-2 flex items-center justify-center gap-1.5"
          >
            <Database className="h-3.5 w-3.5" />
            <span>Manage Supabase Connection</span>
          </button>
        </div>

        {/* Google Gmail Workspace API */}
        <div className="card p-5 space-y-3 border border-gray-200 bg-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">Google Gmail Workspace API</h3>
              <p className="text-[11px] text-gray-500">Read inbox &amp; email order updates via OAuth</p>
            </div>
          </div>
          <Link
            to="/admin/gmail"
            className="btn-secondary w-full text-xs py-2 flex items-center justify-center gap-1.5"
          >
            <span>Open Gmail Integration</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Delivery Aggregator API */}
        <div className="card p-5 space-y-3 border border-gray-200 bg-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">Courier &amp; Delivery Partner APIs</h3>
              <p className="text-[11px] text-gray-500">Losung360 ShipMaxx &amp; per-store courier setup</p>
            </div>
          </div>
          <Link
            to="/admin/stores"
            className="btn-secondary w-full text-xs py-2 flex items-center justify-center gap-1.5"
          >
            <span>Configure Per-Store Delivery APIs</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <SupabaseConnectionModal
        isOpen={showSupabaseModal}
        onClose={() => setShowSupabaseModal(false)}
      />
    </div>
  );
}

export default AdminIntegrationsPage;
