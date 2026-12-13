import { useEffect, useState, Suspense } from 'react';
import { Outlet, NavLink, useNavigate, Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Package, Store as StoreIcon, BarChart3, LogOut,
  ShoppingCart, Megaphone, ExternalLink, ShieldCheck, ChevronRight,
  Laptop, X, Database, Globe, KeyRound, Mail, Plug
} from 'lucide-react';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useStore } from '@/context/StoreContext';
import { useToast } from '@/context/ToastContext';
import { supabase, getActiveSupabaseCredentials } from '@/lib/supabase';
import { SupabaseConnectionModal } from '@/components/SupabaseConnectionModal';
import { WebsiteLogoModal } from '@/components/WebsiteLogoModal';
import { AdminSecurityModal } from '@/components/AdminSecurityModal';
import { getWebsiteLogo } from '@/lib/branding';

export function AdminLayout() {
  const { isAuthenticated, role, logout, storeId, storeName } = useAdminAuth();
  const { setSelectedStore } = useStore();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showSupabaseModal, setShowSupabaseModal] = useState(false);
  const [showLogoModal, setShowLogoModal] = useState(false);
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string>(getWebsiteLogo());
  const creds = getActiveSupabaseCredentials();

  useEffect(() => {
    const onLogoUpdated = (e: any) => {
      if (e.detail?.logoUrl) setLogoUrl(e.detail.logoUrl);
    };
    window.addEventListener('farmlykart_website_logo_updated', onLogoUpdated);
    return () => window.removeEventListener('farmlykart_website_logo_updated', onLogoUpdated);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) navigate('/admin/login', { replace: true });
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    if (storeId) {
      supabase.from('stores').select('*').eq('id', storeId).maybeSingle().then(({ data }) => {
        if (data) setSelectedStore(data);
      });
    }
  }, [storeId, setSelectedStore]);

  const performLogout = () => {
    setShowLogoutConfirm(false);
    logout();
    showToast('Signed out of admin portal');
    navigate('/admin/login', { replace: true });
  };

  if (!isAuthenticated) return null;

  const navItems = [
    { path: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/admin/orders', label: 'Orders', icon: ShoppingCart },
    { path: '/admin/products', label: 'Products & Sheets', icon: Package },
    { path: '/admin/banners', label: 'Banners & Hero Slides', icon: Megaphone },
    ...(role === 'admin' ? [{ path: '/admin/stores', label: 'Stores', icon: StoreIcon }] : []),
    ...(role === 'admin' ? [{ path: '/admin/integrations', label: 'API Integrations', icon: Plug }] : []),
    { path: '/admin/reports', label: 'Reports', icon: BarChart3 },
    { path: '/admin/gmail', label: 'Gmail', icon: Mail },
  ];

  const currentNav = navItems.find((n) => location.pathname === n.path || location.pathname.startsWith(`${n.path}/`));

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col md:flex-row">
      {/* ======================================================== */}
      {/* DESKTOP / LAPTOP SIDEBAR (visible on >= md)             */}
      {/* ======================================================== */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 z-30 bg-white border-r border-gray-200 shadow-xs">
        {/* Brand header */}
        <div className="p-5 border-b border-gray-100 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white font-extrabold shadow-sm transition-transform group-hover:scale-105 overflow-hidden p-1">
              <img
                src={logoUrl}
                alt="FarmlyKart Logo"
                className="h-full w-full object-contain"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
            <div>
              <div className="text-base font-black text-gray-900 tracking-tight">
                Farmly<span className="text-emerald-600">Kart</span>
              </div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                {role === 'admin' ? 'Platform Admin' : 'Store Portal'}
              </p>
            </div>
          </Link>
        </div>

        {/* User Role Card */}
        <div className="px-4 py-3 border-b border-gray-100 bg-emerald-50/50">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white shrink-0">
              {role === 'admin' ? <ShieldCheck className="h-4 w-4" /> : <StoreIcon className="h-4 w-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-block px-1.5 py-0.2 rounded text-[10px] font-extrabold uppercase bg-emerald-200/70 text-emerald-900 mb-0.5">
                {role === 'admin' ? 'Master Admin' : 'Store Manager'}
              </span>
              <p className="text-xs font-bold text-gray-900 truncate">
                {role === 'store_manager' && storeName ? storeName : 'All Cooperative Stores'}
              </p>
            </div>
          </div>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                  }`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-gray-100 space-y-2 bg-gray-50/80">
          <button
            type="button"
            onClick={() => setShowSecurityModal(true)}
            className="flex items-center justify-between w-full px-3 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 hover:text-emerald-700 transition cursor-pointer shadow-2xs"
          >
            <span className="flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-emerald-600" /> Security & Email
            </span>
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          </button>

          <Link
            to="/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between w-full px-3 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 hover:text-emerald-700 transition"
          >
            <span className="flex items-center gap-1.5">
              <StoreIcon className="h-3.5 w-3.5 text-emerald-600" /> View Storefront
            </span>
            <ExternalLink className="h-3 w-3 text-gray-400" />
          </Link>

          <button
            type="button"
            onClick={() => setShowLogoutConfirm(true)}
            className="flex items-center justify-center gap-2 w-full px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 border border-rose-100 rounded-xl transition cursor-pointer active:scale-95"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* ======================================================== */}
      {/* MOBILE HEADER (visible on < md)                          */}
      {/* ======================================================== */}
      <header className="md:hidden sticky top-0 z-30 bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white font-extrabold text-sm shrink-0 overflow-hidden p-0.5">
            <img
              src={logoUrl}
              alt="Logo"
              className="h-full w-full object-contain"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-gray-900 truncate">
              {role === 'store_manager' && storeName ? storeName : 'Platform Admin'}
            </p>
            <span className="text-[10px] text-emerald-700 font-semibold block capitalize">
              {role?.replace('_', ' ')}
            </span>
          </div>
        </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowSecurityModal(true)}
              className="p-1.5 text-xs font-semibold rounded-lg border border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50 transition"
              title="Admin Security & Linked Recovery Email"
            >
              <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
            </button>
            <button
              type="button"
              onClick={() => setShowLogoModal(true)}
              className="p-1.5 text-xs font-semibold rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition"
              title="Change Website Logo & Search Tab Icon"
            >
              <Globe className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowSupabaseModal(true)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border transition ${
                creds.isConfigured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
              title="Supabase Database Settings"
            >
              <Database className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Database:</span>
              <span className="font-bold">{creds.isConfigured ? 'Connected' : 'Not Connected'}</span>
            </button>
            <Link
              to="/"
              className="px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 rounded-lg hover:bg-emerald-100 transition"
            >
              Storefront
            </Link>
            <button
              type="button"
              onClick={() => setShowLogoutConfirm(true)}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg transition cursor-pointer active:scale-95"
              title="Sign out of admin"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {/* ======================================================== */}
        {/* MAIN CONTENT AREA (Responsive for mobile & laptop)       */}
        {/* ======================================================== */}
        <div className="flex-1 flex flex-col md:pl-64 min-w-0">
          {/* Desktop Top Header Bar */}
          <header className="hidden md:flex h-16 bg-white border-b border-gray-200 px-6 items-center justify-between sticky top-0 z-20">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-gray-400 font-medium">Admin Portal</span>
              <ChevronRight className="h-4 w-4 text-gray-300" />
              <span className="font-bold text-gray-900">{currentNav?.label || 'Dashboard'}</span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowSecurityModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50 transition shadow-xs cursor-pointer"
                title="Manage Admin Security & Linked Recovery Email"
              >
                <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                <span>Security & Email</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSupabaseModal(true)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border transition shadow-xs ${
                  creds.isConfigured
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                }`}
                title="Manage Cloud Database Connection"
              >
                <Database className="h-3.5 w-3.5" />
                <span>Database:</span>
                <span className="font-black underline decoration-2">{creds.isConfigured ? 'Connected' : 'Not Connected'}</span>
                <span className={`h-2 w-2 rounded-full ${creds.isConfigured ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
              </button>

              <button
                type="button"
                onClick={() => setShowLogoModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50 transition shadow-xs"
                title="Change website logo and browser search tab icon"
              >
                <div className="flex h-4 w-4 shrink-0 items-center justify-center rounded overflow-hidden">
                  <img src={logoUrl} alt="Logo" className="h-full w-full object-contain" />
                </div>
                <span>Website Logo & Tab</span>
              </button>

              <div className="flex items-center gap-1.5 text-xs text-gray-500 bg-gray-100 px-2.5 py-1.5 rounded-lg">
                <Laptop className="h-3.5 w-3.5 text-gray-400" />
                <span>Laptop Mode</span>
              </div>

              <Link
                to="/"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-xl transition"
              >
                <StoreIcon className="h-3.5 w-3.5" /> Customer Storefront
              </Link>
            </div>
          </header>

        {/* Dynamic page content */}
        <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-7xl w-full mx-auto pb-24 md:pb-12">
          <Suspense
            fallback={
              <div className="flex items-center justify-center min-h-[40vh]">
                <div className="animate-spin rounded-full h-8 w-8 border-2 border-emerald-600 border-t-transparent" />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>


      {/* ======================================================== */}
      {/* MOBILE BOTTOM NAVIGATION (< md)                         */}
      {/* ======================================================== */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-gray-200">
        <div className="flex justify-around py-1.5 px-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg transition-colors ${
                    isActive ? 'text-emerald-600 font-bold' : 'text-gray-400 font-medium'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px]">{item.label.split(' ')[0]}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      {/* ======================================================== */}
      {/* IN-APP LOGOUT CONFIRMATION MODAL (No window.confirm)      */}
      {/* ======================================================== */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in">
          <div className="card max-w-sm w-full p-6 text-center space-y-4 shadow-2xl border border-gray-200 bg-white">
            <div className="flex justify-end -mt-2 -mr-2">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 -mt-2">
              <LogOut className="h-7 w-7" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-gray-900">
                Sign Out of Admin Portal?
              </h3>
              <p className="text-xs text-gray-500 mt-1.5 leading-relaxed">
                You will be signed out of {role === 'admin' ? 'Master Admin' : storeName || 'Store Portal'}. You can sign back in anytime with your password.
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="btn-secondary flex-1 py-2.5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={performLogout}
                className="flex-1 py-2.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:scale-95 rounded-xl transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" /> Yes, Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Supabase Connection Manager Modal */}
      <SupabaseConnectionModal
        isOpen={showSupabaseModal}
        onClose={() => setShowSupabaseModal(false)}
      />

      {/* Website Logo & Search Tab Favicon Modal */}
      <WebsiteLogoModal
        open={showLogoModal}
        onClose={() => setShowLogoModal(false)}
      />

      {/* Admin Security & Recovery Email Modal */}
      <AdminSecurityModal
        open={showSecurityModal}
        onClose={() => setShowSecurityModal(false)}
        role={role === 'store_manager' ? 'store_manager' : 'admin'}
        storeId={storeId || undefined}
        storeName={storeName || undefined}
      />
    </div>
  );
}

export default AdminLayout;
