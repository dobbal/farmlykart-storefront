import { useEffect, useState } from 'react';
import { ShoppingCart, IndianRupee, Package, Clock, ArrowUpRight, RefreshCw, FileSpreadsheet, CheckCircle2, X, Bell, Mail, MessageCircle, ExternalLink } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { formatCurrency } from '@/lib/format';
import { ORDER_STATUS_LABELS, ORDER_STATUS_COLORS, type Order, type OrderStatus, type Product } from '@/lib/types';
import { Link } from 'react-router-dom';
import { callEdgeFunction } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { LoadingSpinner } from '@/components/Common';
import {
  getManagerNotifications,
  type ManagerOrderNotification,
  type NotificationChannelDeliveryState,
} from '@/lib/emailService';

interface DashboardStats {
  todayOrders: number;
  totalOrders: number;
  pendingOrders: number;
  totalRevenue: number;
  todayRevenue: number;
  totalProducts: number;
  lowStock: number;
}

export function AdminDashboardPage() {
  const { role, storeId } = useAdminAuth();
  const { showToast } = useToast();
  const [stats, setStats] = useState<DashboardStats>({
    todayOrders: 0,
    totalOrders: 0,
    pendingOrders: 0,
    totalRevenue: 0,
    todayRevenue: 0,
    totalProducts: 0,
    lowStock: 0,
  });
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [recentNotifications, setRecentNotifications] = useState<ManagerOrderNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncAllResult, setSyncAllResult] = useState<{ message: string; errors?: string[] } | null>(null);

  useEffect(() => {
    loadStats();
  }, [storeId]);

  useEffect(() => {
    const refreshNotifications = () => {
      setRecentNotifications(
        getManagerNotifications(role === 'store_manager' ? storeId : undefined).slice(0, 5)
      );
    };
    refreshNotifications();
    window.addEventListener('farmlykart_notifications_updated', refreshNotifications);
    return () => {
      window.removeEventListener('farmlykart_notifications_updated', refreshNotifications);
    };
  }, [role, storeId]);

  const loadStats = async () => {
    setLoading(true);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let orderQuery = supabase.from('orders').select('*');
    let productQuery = supabase.from('products').select('*');

    if (role === 'store_manager' && storeId) {
      orderQuery = orderQuery.eq('store_id', storeId);
      productQuery = productQuery.eq('store_id', storeId);
    }

    const [ordersRes, productsRes] = await Promise.all([
      orderQuery,
      productQuery,
    ]);

    const orders: Order[] = ordersRes.data || [];
    const products: Product[] = productsRes.data || [];

    const todayOrders = orders.filter(
      (o: Order) => new Date(o.created_at) >= today
    );
    const pendingOrders = orders.filter((o: Order) => o.status === 'pending');
    const deliveredOrders = orders.filter((o: Order) => o.status === 'delivered');
    const todayDelivered = todayOrders.filter((o: Order) => o.status === 'delivered');
    const lowStock = products.filter((p: Product) => p.stock <= 10 && p.is_active);

    setStats({
      todayOrders: todayOrders.length,
      totalOrders: orders.length,
      pendingOrders: pendingOrders.length,
      totalRevenue: deliveredOrders.reduce((s: number, o: Order) => s + Number(o.grand_total), 0),
      todayRevenue: todayDelivered.reduce((s: number, o: Order) => s + Number(o.grand_total), 0),
      totalProducts: products.filter((p: Product) => p.is_active).length,
      lowStock: lowStock.length,
    });

    setRecentOrders(
      [...orders].sort((a: Order, b: Order) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5)
    );
    setLoading(false);
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    setSyncAllResult(null);
    try {
      const { ok, data } = await callEdgeFunction('sync-google-sheet', { mode: 'sync_all' });
      const result = data as Record<string, unknown>;
      if (!ok) {
        setSyncAllResult({ message: (result.error as string) || 'Sync failed' });
        showToast((result.error as string) || 'Sync failed', 'error');
      } else {
        setSyncAllResult({ message: result.message as string, errors: result.errors as string[] | undefined });
        showToast(result.message as string || 'Full sync complete');
        loadStats();
      }
    } catch {
      showToast('Network error during sync', 'error');
      setSyncAllResult({ message: 'Network error during sync' });
    }
    setSyncingAll(false);
  };

  const statCards = [
    { label: "Today's Orders", value: stats.todayOrders, icon: ShoppingCart, color: 'bg-blue-50 text-blue-600', change: 'Last 24h' },
    { label: 'Pending Orders', value: stats.pendingOrders, icon: Clock, color: 'bg-amber-50 text-amber-600', change: 'Needs attention' },
    { label: 'Total Revenue', value: formatCurrency(stats.totalRevenue), icon: IndianRupee, color: 'bg-emerald-50 text-emerald-600', change: 'From delivered' },
    { label: 'Products', value: stats.totalProducts, icon: Package, color: 'bg-indigo-50 text-indigo-600', change: `${stats.lowStock} low stock` },
  ];

  if (loading) return <LoadingSpinner />;

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Dashboard</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {role === 'admin' ? 'Overview across all stores' : 'Your store overview'}
          </p>
        </div>
        {role === 'admin' && (
          <button onClick={handleSyncAll} disabled={syncingAll} className="btn-primary text-sm">
            {syncingAll ? <><RefreshCw className="h-4 w-4 animate-spin" /> Syncing All...</> : <><RefreshCw className="h-4 w-4" /> Sync All from Sheet</>}
          </button>
        )}
      </div>

      {/* Sync All result banner */}
      {syncAllResult && (
        <div className={`card p-4 mb-6 animate-fade-in ${syncAllResult.errors ? 'border-amber-200' : 'border-emerald-200'}`}>
          <div className="flex items-start gap-3">
            <CheckCircle2 className={`h-5 w-5 shrink-0 ${syncAllResult.errors ? 'text-amber-500' : 'text-emerald-600'}`} />
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-900">{syncAllResult.message}</p>
              {syncAllResult.errors && syncAllResult.errors.length > 0 && (
                <details className="mt-2">
                  <summary className="text-xs text-amber-600 cursor-pointer">{syncAllResult.errors.length} error(s)</summary>
                  <ul className="mt-1 space-y-0.5 text-xs text-gray-500">
                    {syncAllResult.errors.map((e, i) => <li key={i}>• {e}</li>)}
                  </ul>
                </details>
              )}
            </div>
            <button onClick={() => setSyncAllResult(null)} className="text-gray-300 hover:text-gray-500">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Google Sheet info banner for admin */}
      {role === 'admin' && (
        <div className="card p-4 mb-6 border-emerald-100 bg-emerald-50/30">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-gray-700">Manage your entire database from Google Sheets</p>
              <p className="text-xs text-gray-400 mt-1">
                Tab 1: Products (name, price, mrp, stock, image_url, etc.) per store.
                Tab 2: Stores (name, address, delivery options, store_password, etc.).
                Use "Sync All from Sheet" to pull everything at once, or sync individually from each admin page.
                Export orders as CSV from the Orders page.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Stat cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        {statCards.map((card) => (
          <div key={card.label} className="card p-4">
            <div className="flex items-center justify-between mb-3">
              <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${card.color}`}>
                <card.icon className="h-5 w-5" />
              </div>
            </div>
            <p className="text-2xl font-extrabold text-gray-900">{card.value}</p>
            <p className="text-xs text-gray-400 mt-0.5">{card.label}</p>
            <p className="text-[10px] text-gray-300 mt-0.5">{card.change}</p>
          </div>
        ))}
      </div>

      {/* Recent orders */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-gray-900">Recent Orders</h2>
          <Link to="/admin/orders" className="text-sm font-semibold text-emerald-600 flex items-center gap-1">
            View all <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {recentOrders.length === 0 ? (
          <p className="text-center py-8 text-sm text-gray-400">No orders yet</p>
        ) : (
          <div className="space-y-2">
            {recentOrders.map((order) => (
              <div
                key={order.id}
                className="flex items-center justify-between rounded-xl border border-gray-50 p-3 transition-colors hover:bg-gray-50"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-gray-900">{order.order_number}</p>
                  <p className="text-xs text-gray-400">
                    {order.customer_name} • {order.customer_phone}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm font-bold text-gray-900">
                    {formatCurrency(order.grand_total)}
                  </span>
                  <span className={`badge ${ORDER_STATUS_COLORS[order.status as OrderStatus]}`}>
                    {ORDER_STATUS_LABELS[order.status as OrderStatus]}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Payment Alerts (WhatsApp & Email) */}
      <div className="card p-5 mt-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-bold text-gray-900">Recent Payment Alerts (WhatsApp &amp; Email)</h2>
              <p className="text-xs text-gray-400">Automatic store manager notifications triggered on customer payment</p>
            </div>
          </div>
          <Link to="/admin/orders" className="text-sm font-semibold text-emerald-600 flex items-center gap-1">
            Orders <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {recentNotifications.length === 0 ? (
          <p className="text-center py-6 text-sm text-gray-400">
            No payment alerts dispatched yet. Alerts appear here automatically when customers submit UPI payment.
          </p>
        ) : (
          <div className="space-y-2.5">
            {recentNotifications.map((notif) => {
              const badgeStyle = (state: NotificationChannelDeliveryState) => {
                if (state === 'sent') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
                if (state === 'failed') return 'bg-rose-50 text-rose-700 border-rose-200';
                if (state === 'disabled' || state === 'skipped_no_contact') return 'bg-gray-50 text-gray-500 border-gray-200';
                return 'bg-amber-50 text-amber-800 border-amber-200';
              };
              const badgeLabel = (state: NotificationChannelDeliveryState) => {
                if (state === 'sent') return 'Auto-Sent';
                if (state === 'failed') return 'Failed';
                if (state === 'disabled') return 'Off';
                if (state === 'skipped_no_contact') return 'No Contact';
                return 'Logged';
              };

              return (
                <div
                  key={notif.id}
                  className="rounded-xl border border-gray-100 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/70 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-gray-900">#{notif.orderNumber}</span>
                      {notif.isTest && (
                        <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                          TEST
                        </span>
                      )}
                      <span className="text-xs font-semibold text-emerald-700">
                        {formatCurrency(notif.grandTotal)}
                      </span>
                      <span className="text-xs text-gray-400">• {notif.storeName}</span>
                    </div>
                    <p className="text-xs text-gray-500 truncate">
                      {notif.customerName} • UTR: <span className="font-mono font-semibold text-gray-700">{notif.utrNumber}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeStyle(notif.whatsappStatus)}`}>
                        <MessageCircle className="h-3 w-3" />
                        WA: {badgeLabel(notif.whatsappStatus)}
                      </span>
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeStyle(notif.emailStatus)}`}>
                        <Mail className="h-3 w-3" />
                        Email: {badgeLabel(notif.emailStatus)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {notif.whatsappFallbackUrl && notif.whatsappStatus !== 'sent' && (
                      <a
                        href={notif.whatsappFallbackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-[#25D366]/10 hover:bg-[#25D366]/20 px-2.5 py-1.5 text-xs font-bold text-[#128C7E] transition"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        Send WA
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {notif.emailFallbackUrl && notif.emailStatus !== 'sent' && (
                      <a
                        href={notif.emailFallbackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 text-xs font-bold text-indigo-700 transition"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        Send Email
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
