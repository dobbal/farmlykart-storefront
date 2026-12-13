import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { useEffect, lazy, Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StoreProvider, useStore } from '@/context/StoreContext';
import { CartProvider } from '@/context/CartContext';
import { ToastProvider } from '@/context/ToastContext';
import { WishlistProvider } from '@/context/WishlistContext';
import { AdminAuthProvider } from '@/context/AdminAuthContext';
import { CustomerAuthProvider } from '@/context/CustomerAuthContext';
import { Navbar } from '@/components/Navbar';
import { BottomNav } from '@/components/BottomNav';
import { ToastContainer } from '@/components/ToastContainer';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { initBrandFavicon } from '@/lib/branding';

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<any>,
  namedExport?: string
) {
  return lazy(async () => {
    try {
      const m = await importer();
      const comp = (namedExport ? m[namedExport] || m.default : m.default || (namedExport ? m[namedExport] : undefined)) || m[Object.keys(m)[0]];
      return { default: comp as T };
    } catch (err) {
      console.warn('[FarmlyKart] Retrying dynamic import...', err);
      try {
        await new Promise((r) => setTimeout(r, 400));
        const m = await importer();
        const comp = (namedExport ? m[namedExport] || m.default : m.default || (namedExport ? m[namedExport] : undefined)) || m[Object.keys(m)[0]];
        return { default: comp as T };
      } catch (retryErr) {
        console.error('[FarmlyKart] Dynamic import failed after retry:', retryErr);
        throw retryErr;
      }
    }
  });
}

// Lazy-loaded customer pages
const HomePage = lazyWithRetry(() => import('@/pages/HomePage'), 'HomePage');
const StoreSelectPage = lazyWithRetry(() => import('@/pages/StoreSelectPage'), 'StoreSelectPage');
const ProductListPage = lazyWithRetry(() => import('@/pages/ProductListPage'), 'ProductListPage');
const ProductDetailPage = lazyWithRetry(() => import('@/pages/ProductDetailPage'), 'ProductDetailPage');
const CategoriesPage = lazyWithRetry(() => import('@/pages/CategoriesPage'), 'CategoriesPage');
const SearchPage = lazyWithRetry(() => import('@/pages/SearchPage'), 'SearchPage');
const WishlistPage = lazyWithRetry(() => import('@/pages/WishlistPage'), 'WishlistPage');
const CartPage = lazyWithRetry(() => import('@/pages/CartPage'), 'CartPage');
const CheckoutPage = lazyWithRetry(() => import('@/pages/CheckoutPage'), 'CheckoutPage');
const OrderTrackingPage = lazyWithRetry(() => import('@/pages/OrderTrackingPage'), 'OrderTrackingPage');
const LegalPage = lazyWithRetry(() => import('@/pages/LegalPage'), 'LegalPage');

// Lazy-loaded admin pages (never downloaded by regular customer storefront visits)
const AdminLoginPage = lazyWithRetry(() => import('@/pages/admin/AdminLoginPage'), 'AdminLoginPage');
const AdminLayout = lazyWithRetry(() => import('@/pages/admin/AdminLayout'), 'AdminLayout');
const AdminDashboardPage = lazyWithRetry(() => import('@/pages/admin/AdminDashboardPage'), 'AdminDashboardPage');
const AdminOrdersPage = lazyWithRetry(() => import('@/pages/admin/AdminOrdersPage'), 'AdminOrdersPage');
const AdminProductsPage = lazyWithRetry(() => import('@/pages/admin/AdminProductsPage'), 'AdminProductsPage');
const AdminStoresPage = lazyWithRetry(() => import('@/pages/admin/AdminStoresPage'), 'AdminStoresPage');
const AdminBannersPage = lazyWithRetry(() => import('@/pages/admin/AdminBannersPage'), 'AdminBannersPage');
const AdminReportsPage = lazyWithRetry(() => import('@/pages/admin/AdminReportsPage'), 'AdminReportsPage');
const AdminGmailPage = lazyWithRetry(() => import('@/pages/admin/AdminGmailPage'), 'AdminGmailPage');
const AdminIntegrationsPage = lazyWithRetry(() => import('@/pages/admin/AdminIntegrationsPage'), 'AdminIntegrationsPage');

function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <div className="animate-spin rounded-full h-8 w-8 border-2 border-emerald-600 border-t-transparent" />
    </div>
  );
}


function StoreGate({ children }: { children: ReactNode }) {
  const { selectedStore, loading } = useStore();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-emerald-600 border-t-transparent" />
      </div>
    );
  }

  // Allow home page ('/'), stores page ('/stores'), order tracking ('/track'), and legal policies to load freely without pre-selected store
  const isTracking = location.pathname === '/track' || location.pathname.startsWith('/track/');
  const isLegal = ['/contact', '/compliance', '/privacy', '/returns', '/terms', '/shipping', '/data-policy'].includes(location.pathname);
  if (!selectedStore && !['/stores', '/'].includes(location.pathname) && !isTracking && !isLegal) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

function StorefrontLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-gray-100 flex justify-center">
      <div className="w-full max-w-md bg-gray-50 min-h-screen relative shadow-xl">
        <StoreGate>
          <Navbar />
            <div className="pb-4">{children}</div>
            {/* High-visibility Customer Policies & Storefront Footer */}
            <footer className="border-t border-gray-200/80 bg-white px-4 pt-6 pb-28 text-center space-y-4">
              {/* Language Selection Pill in Persistent Storefront Footer */}
              <div className="flex items-center justify-center pb-1">
                <LanguageSwitcher variant="pill" />
              </div>

              <div className="rounded-2xl bg-gray-50 p-4 border border-gray-100 text-left space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-800 uppercase tracking-wider flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Customer & Legal Policies
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                    Transparent & Fair
                  </span>
                </div>
                
                {/* Clear, easily tappable policy buttons */}
                <div className="grid grid-cols-2 gap-2 text-left">
                  <Link
                    to="/terms"
                    className="flex items-center gap-1.5 p-2 rounded-xl bg-white border border-gray-200 hover:border-emerald-400 hover:bg-emerald-50/40 text-xs font-semibold text-gray-700 hover:text-emerald-800 transition-colors shadow-2xs"
                  >
                    <span>⚖️</span>
                    <span className="truncate">{t('footer.terms')}</span>
                  </Link>
                  <Link
                    to="/privacy"
                    className="flex items-center gap-1.5 p-2 rounded-xl bg-white border border-gray-200 hover:border-emerald-400 hover:bg-emerald-50/40 text-xs font-semibold text-gray-700 hover:text-emerald-800 transition-colors shadow-2xs"
                  >
                    <span>🛡️</span>
                    <span className="truncate">{t('footer.privacy')}</span>
                  </Link>
                  <Link
                    to="/returns"
                    className="flex items-center gap-1.5 p-2 rounded-xl bg-white border border-gray-200 hover:border-emerald-400 hover:bg-emerald-50/40 text-xs font-semibold text-gray-700 hover:text-emerald-800 transition-colors shadow-2xs"
                  >
                    <span>🔄</span>
                    <span className="truncate">{t('footer.returns')}</span>
                  </Link>
                  <Link
                    to="/shipping"
                    className="flex items-center gap-1.5 p-2 rounded-xl bg-white border border-gray-200 hover:border-emerald-400 hover:bg-emerald-50/40 text-xs font-semibold text-gray-700 hover:text-emerald-800 transition-colors shadow-2xs"
                  >
                    <span>🚚</span>
                    <span className="truncate">{t('footer.shipping')}</span>
                  </Link>
                </div>

                <div className="pt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                  <Link
                    to="/compliance"
                    className="text-[11px] font-bold text-emerald-900 hover:underline"
                  >
                    {t('footer.compliance')}
                  </Link>
                  <span className="text-gray-300">•</span>
                  <Link
                    to="/data-policy"
                    className="text-[11px] font-semibold text-gray-500 hover:text-emerald-700 hover:underline inline-flex items-center gap-1"
                  >
                    <span>📄</span> {t('footer.dpdp')}
                  </Link>
                  <span className="text-gray-300">•</span>
                  <Link
                    to="/contact"
                    className="text-[11px] font-semibold text-gray-500 hover:text-emerald-700 hover:underline inline-flex items-center gap-1"
                  >
                    Contact Us
                  </Link>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-medium text-gray-600">
                  {t('footer.motto')}
                </p>
                <p className="text-[11px] text-gray-400">
                  {t('footer.tagline')}
                </p>
              </div>

              <div className="pt-2 border-t border-gray-100 space-y-1 text-[10px] text-gray-400 leading-relaxed">
                <p>
                  NOAH AGRI · Email:{' '}
                  <a
                    href="mailto:info@noahexim.com"
                    className="text-gray-500 hover:text-gray-700 underline decoration-gray-300"
                  >
                    info@noahexim.com
                  </a>
                </p>
                <p>{t('footer.statutory')}</p>
              </div>

              <div className="pt-1">
                <Link
                  to="/admin/login"
                  className="text-[10px] font-semibold text-gray-400 hover:text-emerald-700 hover:underline"
                >
                  {t('footer.adminLogin')} &rarr;
                </Link>
              </div>
            </footer>
            <BottomNav />
          </StoreGate>
        </div>
      </div>
  );
}

function App() {
  useEffect(() => {
    initBrandFavicon();
  }, []);

  return (
    <BrowserRouter>
      <ToastProvider>
        <StoreProvider>
          <CartProvider>
            <WishlistProvider>
              <CustomerAuthProvider>
                <AdminAuthProvider>
                <Suspense fallback={<PageLoader />}>
                  <Routes>
                    {/* Admin routes */}
                    <Route path="/admin/login" element={<AdminLoginPage />} />
                    <Route path="/admin" element={<AdminLayout />}>
                      <Route path="dashboard" element={<AdminDashboardPage />} />
                      <Route path="orders" element={<AdminOrdersPage />} />
                      <Route path="products" element={<AdminProductsPage />} />
                      <Route path="banners" element={<AdminBannersPage />} />
                      <Route path="stores" element={<AdminStoresPage />} />
                      <Route path="reports" element={<AdminReportsPage />} />
                      <Route path="gmail" element={<AdminGmailPage />} />
                      <Route path="integrations" element={<AdminIntegrationsPage />} />
                    </Route>

                    {/* Legal & Contact routes */}
                    <Route path="/contact" element={<LegalPage document="contact" />} />
                    <Route path="/compliance" element={<LegalPage document="compliance" />} />
                    <Route path="/privacy" element={<LegalPage document="privacy" />} />
                    <Route path="/returns" element={<LegalPage document="returns" />} />
                    <Route path="/terms" element={<LegalPage document="terms" />} />
                    <Route path="/shipping" element={<LegalPage document="shipping" />} />
                    <Route path="/data-policy" element={<LegalPage document="data" />} />

                    {/* Customer routes */}
                    <Route path="/stores" element={<StorefrontLayout><StoreSelectPage /></StorefrontLayout>} />
                    <Route path="/" element={
                      <StorefrontLayout><HomePage /></StorefrontLayout>
                    } />
                    <Route path="/products" element={
                      <StorefrontLayout><ProductListPage /></StorefrontLayout>
                    } />
                    <Route path="/product/:id" element={
                      <StorefrontLayout><ProductDetailPage /></StorefrontLayout>
                    } />
                    <Route path="/categories" element={
                      <StorefrontLayout><CategoriesPage /></StorefrontLayout>
                    } />
                    <Route path="/search" element={
                      <StorefrontLayout><SearchPage /></StorefrontLayout>
                    } />
                    <Route path="/wishlist" element={
                      <StorefrontLayout><WishlistPage /></StorefrontLayout>
                    } />
                    <Route path="/cart" element={
                      <StorefrontLayout><CartPage /></StorefrontLayout>
                    } />
                    <Route path="/checkout" element={
                      <StorefrontLayout><CheckoutPage /></StorefrontLayout>
                    } />
                    <Route path="/track" element={
                      <StorefrontLayout><OrderTrackingPage /></StorefrontLayout>
                    } />
                    <Route path="/track/:id" element={
                      <StorefrontLayout><OrderTrackingPage /></StorefrontLayout>
                    } />
                    <Route path="/profile" element={<Navigate to="/track" replace />} />

                    {/* Fallback */}
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
                <ToastContainer />
                </AdminAuthProvider>
              </CustomerAuthProvider>

            </WishlistProvider>
          </CartProvider>
        </StoreProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

export default App;
