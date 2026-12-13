import { useEffect, useState } from 'react';
import { IndianRupee, ShoppingCart, TrendingUp, Download, BarChart3 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { formatCurrency } from '@/lib/format';
import { ORDER_STATUS_LABELS, type OrderStatus } from '@/lib/types';
import { LoadingSpinner } from '@/components/Common';

interface ReportData {
  totalOrders: number;
  deliveredOrders: number;
  totalRevenue: number;
  pendingRevenue: number;
  avgOrderValue: number;
  ordersByStatus: Record<string, number>;
  topProducts: { name: string; quantity: number; revenue: number }[];
  last7Days: { date: string; orders: number; revenue: number }[];
}

export function AdminReportsPage() {
  const { role, storeId } = useAdminAuth();
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadReport();
  }, [storeId]);

  const loadReport = async () => {
    let orderQuery = supabase.from('orders').select('*');
    if (role === 'store_manager' && storeId) {
      orderQuery = orderQuery.eq('store_id', storeId);
    }
    const { data: orders } = await orderQuery;

    const orderList = orders || [];
    const delivered = orderList.filter((o) => o.status === 'delivered');
    const pending = orderList.filter((o) => o.status === 'pending');
    const totalRevenue = delivered.reduce((s, o) => s + Number(o.grand_total), 0);
    const pendingRevenue = pending.reduce((s, o) => s + Number(o.grand_total), 0);

    const statusCounts = orderList.reduce((acc, o) => {
      acc[o.status] = (acc[o.status] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    // Get order items for top products
    const orderIds = orderList.map((o) => o.id);
    let itemsQuery = supabase.from('order_items').select('*');
    if (orderIds.length > 0) {
      itemsQuery = itemsQuery.in('order_id', orderIds);
    }
    const { data: items } = await itemsQuery;

    const productMap: Record<string, { name: string; quantity: number; revenue: number }> = {};
    (items || []).forEach((item) => {
      if (!productMap[item.product_name]) {
        productMap[item.product_name] = { name: item.product_name, quantity: 0, revenue: 0 };
      }
      productMap[item.product_name].quantity += item.quantity;
      productMap[item.product_name].revenue += Number(item.line_total);
    });
    const topProducts = Object.values(productMap)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    // Last 7 days
    const last7Days = [];
    for (let i = 6; i >= 0; i--) {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - i);
      const nextDate = new Date(date);
      nextDate.setDate(nextDate.getDate() + 1);

      const dayOrders = orderList.filter((o) => {
        const created = new Date(o.created_at);
        return created >= date && created < nextDate;
      });
      const dayRevenue = dayOrders
        .filter((o) => o.status === 'delivered')
        .reduce((s, o) => s + Number(o.grand_total), 0);
      last7Days.push({
        date: date.toLocaleDateString('en-IN', { weekday: 'short' }),
        orders: dayOrders.length,
        revenue: dayRevenue,
      });
    }

    setReport({
      totalOrders: orderList.length,
      deliveredOrders: delivered.length,
      totalRevenue,
      pendingRevenue,
      avgOrderValue: delivered.length > 0 ? totalRevenue / delivered.length : 0,
      ordersByStatus: statusCounts,
      topProducts,
      last7Days,
    });
    setLoading(false);
  };

  const exportCSV = () => {
    if (!report) return;
    const rows = [
      ['Metric', 'Value'],
      ['Total Orders', String(report.totalOrders)],
      ['Delivered Orders', String(report.deliveredOrders)],
      ['Total Revenue', String(report.totalRevenue)],
      ['Pending Revenue', String(report.pendingRevenue)],
      ['Avg Order Value', String(Math.round(report.avgOrderValue))],
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `farmlykart_report_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingSpinner />;

  if (!report) return null;

  const maxRevenue = Math.max(...report.last7Days.map((d) => d.revenue), 1);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Reports</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {role === 'admin' ? 'Sales analytics across all stores' : 'Your store sales analytics'}
          </p>
        </div>
        <button onClick={exportCSV} className="btn-secondary text-sm">
          <Download className="h-4 w-4" /> Export CSV
        </button>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 mb-6">
        {[
          { label: 'Total Revenue', value: formatCurrency(report.totalRevenue), icon: IndianRupee, color: 'bg-emerald-50 text-emerald-600' },
          { label: 'Pending Revenue', value: formatCurrency(report.pendingRevenue), icon: ShoppingCart, color: 'bg-amber-50 text-amber-600' },
          { label: 'Total Orders', value: report.totalOrders, icon: BarChart3, color: 'bg-blue-50 text-blue-600' },
          { label: 'Avg Order Value', value: formatCurrency(Math.round(report.avgOrderValue)), icon: TrendingUp, color: 'bg-indigo-50 text-indigo-600' },
        ].map((card) => (
          <div key={card.label} className="card p-4">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${card.color} mb-3`}>
              <card.icon className="h-5 w-5" />
            </div>
            <p className="text-xl font-extrabold text-gray-900">{card.value}</p>
            <p className="text-xs text-gray-400">{card.label}</p>
          </div>
        ))}
      </div>

      {/* 7-day chart */}
      <div className="card p-5 mb-6">
        <h2 className="font-bold text-gray-900 mb-4">Last 7 Days</h2>
        <div className="flex items-end justify-between gap-2 h-40">
          {report.last7Days.map((day, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-2">
              <div className="w-full flex-1 flex items-end">
                <div
                  className="w-full rounded-t-lg bg-gradient-to-t from-emerald-500 to-emerald-400 transition-all hover:from-emerald-600 hover:to-emerald-500"
                  style={{ height: `${(day.revenue / maxRevenue) * 100}%`, minHeight: day.revenue > 0 ? '4px' : '0' }}
                  title={`${day.orders} orders, ${formatCurrency(day.revenue)}`}
                />
              </div>
              <div className="text-center">
                <p className="text-xs font-medium text-gray-600">{day.date}</p>
                <p className="text-[10px] text-gray-400">{day.orders} orders</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-4">
        {/* Order status breakdown */}
        <div className="card p-5">
          <h2 className="font-bold text-gray-900 mb-3">Orders by Status</h2>
          <div className="space-y-2">
            {Object.entries(report.ordersByStatus).map(([status, count]) => (
              <div key={status} className="flex items-center justify-between">
                <span className="text-sm text-gray-600">
                  {ORDER_STATUS_LABELS[status as OrderStatus] || status}
                </span>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-24 rounded-full bg-gray-100">
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: `${report.totalOrders > 0 ? (count / report.totalOrders) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="text-sm font-bold text-gray-900 w-6 text-right">{count}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top products */}
        <div className="card p-5">
          <h2 className="font-bold text-gray-900 mb-3">Top Products</h2>
          {report.topProducts.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-6">No sales data yet</p>
          ) : (
            <div className="space-y-2">
              {report.topProducts.map((product, i) => (
                <div key={product.name} className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-xs font-bold text-emerald-600">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{product.name}</p>
                    <p className="text-xs text-gray-400">{product.quantity} sold</p>
                  </div>
                  <span className="text-sm font-bold text-emerald-600">{formatCurrency(product.revenue)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
