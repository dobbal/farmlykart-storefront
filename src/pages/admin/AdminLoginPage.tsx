import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ArrowRight, Loader2, Lock, Store as StoreIcon, ShieldCheck,
  Eye, EyeOff, Smartphone, Laptop, ChevronRight, AlertCircle
} from 'lucide-react';
import { supabase, getActiveSupabaseCredentials, waitForSupabaseSync } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useToast } from '@/context/ToastContext';
import type { Store } from '@/lib/types';

export function AdminLoginPage() {
  const navigate = useNavigate();
  const { login, isAuthenticated } = useAdminAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'admin' | 'store'>('admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [stores, setStores] = useState<Store[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/admin/dashboard');
      return;
    }

    let cancelled = false;
    const init = async () => {
      await waitForSupabaseSync();
      if (!cancelled) {
        await loadStoresList();
        try {
          const authRes = await fetch('/api/admin/auth', { cache: 'no-store' });
          if (authRes.ok) {
            const authData = await authRes.json().catch(() => null);
            if (!cancelled && authData?.needsInitialSetup) {
              setNeedsInitialSetup(true);
            }
          }
        } catch {
          // ignore
        }
      }
    };
    init();

    const handleConnected = () => {
      setConnectionError(null);
      loadStoresList();
    };
    window.addEventListener('farmlykart_supabase_connected', handleConnected);
    return () => {
      cancelled = true;
      window.removeEventListener('farmlykart_supabase_connected', handleConnected);
    };
  }, [isAuthenticated, navigate]);

  const loadStoresList = async () => {
    try {
      const creds = getActiveSupabaseCredentials();
      if (!creds.isConfigured) {
        setConnectionError(
          creds.keyIssue ||
            'Supabase credentials are not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Settings → Secrets.'
        );
        return;
      }

      // Security: Only select public metadata; never download passwords to client
      const { data: storeList, error } = await supabase
        .from('stores')
        .select('id, name, logo_url, city, state, is_active')
        .order('name');
      if (error) {
        setConnectionError(`Unable to reach Supabase (${error.message}). Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Settings → Secrets.`);
        return;
      }
      setConnectionError(null);
      const active = (storeList || []).filter((s: any) => s.is_active !== false);
      setStores(active as Store[]);
      if (active.length > 0) setSelectedStoreId((prev) => prev || active[0].id);
    } catch (err: any) {
      setConnectionError(`Unable to reach Supabase (${err?.message || 'network error'}). Check VITE_SUPABASE_URL in Settings → Secrets.`);
    }
  };

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const inputPass = password.trim();
    if (!inputPass) {
      showToast('Please enter your password', 'error');
      return;
    }

    if (tab === 'admin' && needsInitialSetup && inputPass.length < 6) {
      showToast('Initial admin password must be at least 6 characters', 'error');
      return;
    }

    if (tab === 'store') {
      const store = stores.find((s) => s.id === selectedStoreId);
      if (!store) {
        showToast('Please select a store first', 'error');
        return;
      }
    }

    setLoading(true);
    setConnectionError(null);

    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: tab === 'admin' ? 'admin' : 'store_manager',
          password: inputPass,
          ...(tab === 'store' ? { storeId: selectedStoreId } : {}),
          ...(tab === 'admin' && needsInitialSetup ? { setupClaim: true } : {}),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && typeof data?.token === 'string') {
        setNeedsInitialSetup(false);
        login(
          data.role === 'store_manager' ? 'store_manager' : 'admin',
          data.storeId || null,
          data.storeName || '',
          data.token
        );
        showToast(
          data.role === 'store_manager'
            ? `Welcome, ${data.storeName || 'Store Manager'}!`
            : 'Welcome back, Platform Admin!'
        );
        navigate('/admin/dashboard');
        return;
      }

      if (res.status >= 500) {
        const msg = data?.error || 'Could not reach database to verify credentials.';
        setConnectionError(msg);
        showToast(msg, 'error');
      } else {
        showToast(
          data?.error ||
            (tab === 'admin' ? 'Incorrect administrator password' : 'Incorrect store access password'),
          'error'
        );
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to reach authentication server.';
      setConnectionError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const selectedStore = stores.find((s) => s.id === selectedStoreId);

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-800 via-teal-900 to-slate-900 flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      {/* Top Device Banner */}
      <div className="mx-auto w-full max-w-md sm:max-w-lg mb-6">
        <div className="flex items-center justify-center gap-3 text-xs font-semibold text-emerald-200/90 bg-white/10 backdrop-blur-md px-4 py-2 rounded-full border border-white/10 shadow-xs">
          <span className="flex items-center gap-1">
            <Smartphone className="h-3.5 w-3.5 text-emerald-400" /> Mobile Ready
          </span>
          <span className="text-emerald-400/50">•</span>
          <span className="flex items-center gap-1">
            <Laptop className="h-3.5 w-3.5 text-emerald-400" /> Laptop & Desktop Ready
          </span>
        </div>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md lg:max-w-lg">
        {/* Header */}
        <div className="text-center mb-6">
          <Link to="/" className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500 text-white font-black text-2xl shadow-lg shadow-emerald-950/40 mb-3 hover:scale-105 transition-transform">
            F
          </Link>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            FarmlyKart Portal Login
          </h1>
          <p className="mt-1 text-sm text-emerald-100/80">
            Sign in as Platform Admin or Store Manager to manage inventory and orders
          </p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-white/20">
          {/* Dual Login Tabs */}
          <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-gray-100 mb-6">
            <button
              type="button"
              onClick={() => {
                setTab('admin');
                setPassword('');
              }}
              className={`flex items-center justify-center gap-2 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                tab === 'admin'
                  ? 'bg-white text-emerald-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Platform Admin</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('store');
                setPassword('');
              }}
              className={`flex items-center justify-center gap-2 py-3 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                tab === 'store'
                  ? 'bg-white text-emerald-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <StoreIcon className="h-4 w-4 text-emerald-600" />
              <span>Store Manager</span>
            </button>
          </div>

          {connectionError && (
            <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Supabase Connection Issue</p>
                <p className="text-amber-800 leading-relaxed">{connectionError}</p>
              </div>
            </div>
          )}

          {needsInitialSetup && tab === 'admin' && (
            <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">First-Time Admin Setup</p>
                <p className="text-emerald-800 leading-relaxed">
                  Choose a strong master admin password (at least 6 characters) to claim this instance, or set <code className="font-mono bg-emerald-100 px-1 rounded">ADMIN_PASSWORD</code> in server environment variables.
                </p>
              </div>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            {/* Store Selection for Store Managers */}
            {tab === 'store' && (
              <div className="animate-fade-in">
                <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block mb-1.5">
                  Select Your Cooperative / Store
                </label>
                <div className="relative">
                  <select
                    value={selectedStoreId}
                    onChange={(e) => setSelectedStoreId(e.target.value)}
                    className="input-field py-3 text-sm appearance-none bg-white pr-10"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.city || 'Store'})
                      </option>
                    ))}
                  </select>
                  <ChevronRight className="h-4 w-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none rotate-90" />
                </div>
                {selectedStore && (
                  <p className="mt-1 text-xs text-emerald-700 font-medium">
                    Managing: {selectedStore.name} ({selectedStore.city}, {selectedStore.state})
                  </p>
                )}
              </div>
            )}

            {/* Password input */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                  {tab === 'admin' ? 'Master Admin Password' : 'Store Access Password'}
                </label>
              </div>

              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-field pl-12 pr-12 py-3 text-sm"
                  placeholder={
                    tab === 'admin'
                      ? 'Enter administrative password'
                      : 'Enter store access password'
                  }
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Sign in button */}
            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full py-3.5 text-sm sm:text-base font-bold shadow-md hover:shadow-lg transition-all"
            >
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" /> Signing in...
                </>
              ) : (
                <>
                  Sign In to {tab === 'admin' ? 'Admin Panel' : 'Store Dashboard'} <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {/* Quick role feature summary */}
          <div className="mt-6 pt-5 border-t border-gray-100 text-xs text-gray-500 space-y-1.5">
            <p className="font-semibold text-gray-700">Supported Roles on Both Laptop & Mobile:</p>
            <ul className="list-disc list-inside space-y-0.5 text-gray-500 pl-1">
              <li><strong className="text-gray-700">Platform Admin:</strong> Create/edit stores, manage Razorpay &amp; API Integrations, Google Sheet sync, and analytics.</li>
              <li><strong className="text-gray-700">Store Manager:</strong> Process incoming orders, update stock, design WhatsApp promotional banners.</li>
            </ul>
          </div>
        </div>

        {/* Back link */}
        <div className="mt-6 text-center">
          <Link
            to="/"
            className="text-sm font-semibold text-emerald-200 hover:text-white transition-colors"
          >
            ← Back to Customer Storefront
          </Link>
        </div>
      </div>
    </div>
  );
}
