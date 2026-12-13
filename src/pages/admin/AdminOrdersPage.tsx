import { useEffect, useState } from 'react';
import {
  ShoppingCart,
  Check,
  X,
  ChevronDown,
  Download,
  Loader2,
  Mail,
  Truck,
  Bike,
  ExternalLink,
  MessageCircle,
  Phone,
  ShieldCheck,
  RefreshCw,
  Radio,
  Zap,
  FileText,
  Bell,
} from 'lucide-react';
import { supabase, resilientUpdate } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useToast } from '@/context/ToastContext';
import { formatCurrency, formatDate, generateOTP } from '@/lib/format';
import { callEdgeFunction } from '@/lib/api';
import {
  ORDER_STATUS_LABELS,
  ORDER_STATUS_COLORS,
  ORDER_STATUS_FLOW,
  type Order,
  type OrderItem,
  type OrderStatus,
  type Store,
} from '@/lib/types';
import { LoadingSpinner, EmptyState } from '@/components/Common';
import {
  SUPPORTED_DELIVERY_PARTNERS,
  DELIVERY_PARTNER_STATUSES,
  findDeliveryPartner,
  generateWaybillNumber,
  getPartnerTrackingUrl,
  bookDeliveryWithAggregator,
  buildRiderDeliveryWhatsAppMessage,
  type DeliveryPartner,
} from '@/lib/deliveryPartners';
import { OrderWhatsAppModal, type WhatsAppTemplateType } from '@/components/OrderWhatsAppModal';
import { OrderGmailModal } from '@/components/OrderGmailModal';
import { notifyStoreManagerOnPayment } from '@/lib/emailService';
import { isRazorpayOrder } from '@/lib/razorpay';


export function AdminOrdersPage() {
  const { role, storeId } = useAdminAuth();
  const { showToast } = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [orderItems, setOrderItems] = useState<Record<string, OrderItem[]>>({});
  const [downloading, setDownloading] = useState(false);
  const [storesMap, setStoresMap] = useState<Record<string, Store>>({});

  // Dispatch modal state
  const [dispatchOrder, setDispatchOrder] = useState<Order | null>(null);
  const [selectedPartner, setSelectedPartner] = useState<DeliveryPartner>(SUPPORTED_DELIVERY_PARTNERS[1]); // Shadowfax default
  const [waybillInput, setWaybillInput] = useState('');
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [riderVehicle, setRiderVehicle] = useState('');
  const [etaMinutes, setEtaMinutes] = useState(30);
  const [deliveryOtpInput, setDeliveryOtpInput] = useState('');
  const [dispatching, setDispatching] = useState(false);

  // OTP Verification modal state for delivery handover
  const [otpVerifyOrder, setOtpVerifyOrder] = useState<Order | null>(null);
  const [enteredHandoverOtp, setEnteredHandoverOtp] = useState('');

  // WhatsApp Customer Messaging modal state
  const [whatsappModalOrder, setWhatsappModalOrder] = useState<Order | null>(null);
  const [whatsappModalTemplate, setWhatsappModalTemplate] = useState<WhatsAppTemplateType | undefined>(undefined);
  const [gmailModalOrder, setGmailModalOrder] = useState<Order | null>(null);
  const [resendingAlertOrderId, setResendingAlertOrderId] = useState<string | null>(null);

  const openGmailModal = async (order: Order) => {
    if (!orderItems[order.id]) {
      const { data } = await supabase.from('order_items').select('*').eq('order_id', order.id);
      if (data) {
        setOrderItems((prev) => ({ ...prev, [order.id]: data }));
      }
    }
    setGmailModalOrder(order);
  };

  const openWhatsAppModal = async (order: Order, template?: WhatsAppTemplateType) => {
    // Pre-load items if not yet loaded so order confirmation has full details
    if (!orderItems[order.id]) {
      const { data } = await supabase.from('order_items').select('*').eq('order_id', order.id);
      if (data) {
        setOrderItems((prev) => ({ ...prev, [order.id]: data }));
      }
    }
    setWhatsappModalTemplate(template);
    setWhatsappModalOrder(order);
  };

  useEffect(() => {
    loadOrders();
    loadStores();
  }, [storeId, filterStatus]);

  const loadOrders = async () => {
    setLoading(true);
    let query = supabase.from('orders').select('*').order('created_at', { ascending: false });
    if (role === 'store_manager' && storeId) {
      query = query.eq('store_id', storeId);
    }
    if (filterStatus !== 'all') {
      query = query.eq('status', filterStatus);
    }
    const { data, error } = await query;
    if (error) console.error('Error loading orders:', error);
    setOrders(data || []);
    setLoading(false);
  };

  const loadStores = async () => {
    const { data } = await supabase.from('stores').select('*');
    const map: Record<string, Store> = {};
    for (const store of data || []) {
      map[store.id] = store;
    }
    setStoresMap(map);
  };

  const toggleExpand = async (orderId: string) => {
    if (expandedId === orderId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(orderId);
    if (!orderItems[orderId]) {
      const { data } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', orderId);
      setOrderItems({ ...orderItems, [orderId]: data || [] });
    }
  };

  const updateStatus = async (orderId: string, newStatus: OrderStatus, extraFields: Partial<Order> = {}) => {
    const update: Record<string, unknown> = {
      status: newStatus,
      updated_at: new Date().toISOString(),
      ...extraFields,
    };
    if (newStatus === 'out_for_delivery' && !extraFields.delivery_otp) {
      const order = orders.find((o) => o.id === orderId);
      if (!order?.delivery_otp) {
        update.delivery_otp = generateOTP();
      }
    }

    const { error } = await supabase.from('orders').update(update).eq('id', orderId);
    if (error) {
      showToast('Failed to update order status', 'error');
      return;
    }
    showToast(`Order marked as ${ORDER_STATUS_LABELS[newStatus]}`);
    window.dispatchEvent(new CustomEvent('farmlykart_orders_updated'));
    loadOrders();
  };

  const verifyPayment = async (order: Order) => {
    await updateStatus(order.id, 'accepted');
    openWhatsAppModal({ ...order, status: 'accepted' }, 'confirmation');
  };


  const [autoBookingId, setAutoBookingId] = useState<string | null>(null);

  // Open the Delivery Partner Dispatch Modal
  const openDispatchModal = (order: Order) => {
    const store = storesMap[order.store_id];
    const defaultPartnerId =
      order.delivery_partner ||
      (store?.delivery_integration_type === 'api_aggregator' && store?.delivery_api_provider === 'losung360'
        ? 'losung360'
        : store?.default_delivery_partner || 'losung360');

    const partner = findDeliveryPartner(defaultPartnerId) || SUPPORTED_DELIVERY_PARTNERS[1];

    setSelectedPartner(partner);
    setWaybillInput(order.tracking_number || generateWaybillNumber(partner.id));
    setEtaMinutes(partner.defaultEtaMinutes || 35);
    setDeliveryOtpInput(order.delivery_otp || generateOTP());

    // Rider assignment defaults
    setRiderName(order.rider_name || (partner.id === 'losung360' ? 'ShipMaxx Courier Runner' : ''));
    setRiderPhone(order.rider_phone || '');
    setRiderVehicle(order.rider_vehicle || (partner.id === 'losung360' ? 'Multi-Carrier Logistics' : ''));

    setDispatchOrder(order);
  };

  const handleAggregatorAutoBook = async (order: Order) => {
    setAutoBookingId(order.id);
    try {
      const store = storesMap[order.store_id];
      if (!store) {
        showToast('Store details not loaded', 'error');
        return;
      }

      let items = orderItems[order.id] || [];
      if (items.length === 0) {
        const { data } = await supabase.from('order_items').select('*').eq('order_id', order.id);
        items = data || [];
        setOrderItems((prev) => ({ ...prev, [order.id]: items }));
      }

      const providerId = store.delivery_api_provider || 'losung360';
      const booking = await bookDeliveryWithAggregator(order, store, providerId, items);

      if (!booking.success) {
        showToast(booking.message || 'Auto-booking failed', 'error');
        return;
      }

      const carrierTitle = booking.carrierName || 'Losung360 ShipMaxx';
      const patch: Partial<Order> = {
        status: 'out_for_delivery',
        delivery_partner: `Losung360 (${carrierTitle})`,
        tracking_number: booking.waybillNumber,
        tracking_url: booking.trackingUrl,
        rider_name: booking.riderName || `${carrierTitle} Dispatch`,
        rider_vehicle: 'Logistics Fleet',
        delivery_partner_status: 'in_transit',
        estimated_delivery_time: `${booking.estimatedMinutes || 45} mins`,
        dispatch_timestamp: new Date().toISOString(),
        delivery_otp: order.delivery_otp || generateOTP(),
        awb_number: booking.waybillNumber,
        courier_name: booking.carrierName,
        shipping_label_url: booking.labelUrl,
        losung360_order_id: booking.losung360OrderId,
        updated_at: new Date().toISOString(),
      };

      const { error } = await resilientUpdate('orders', 'id', order.id, patch);
      if (error) {
        showToast('Failed to save booking to order', 'error');
        return;
      }

      const updatedOrder = { ...order, ...patch } as Order;
      showToast(`Dispatched #${order.order_number}! AWB #${booking.waybillNumber} assigned on Losung360.`);
      window.dispatchEvent(new CustomEvent('farmlykart_orders_updated'));
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? updatedOrder : o))
      );
      // Immediately open WhatsApp modal with delivery details ready to send
      openWhatsAppModal(updatedOrder, 'dispatch');
    } catch (err: any) {
      showToast(err?.message || 'Error booking delivery', 'error');
    } finally {
      setAutoBookingId(null);
    }
  };

  const handlePartnerSelect = (partner: DeliveryPartner) => {
    setSelectedPartner(partner);
    setWaybillInput(generateWaybillNumber(partner.id));
    setEtaMinutes(partner.defaultEtaMinutes || 30);
  };

  const handleConfirmDispatch = async () => {
    if (!dispatchOrder) return;
    setDispatching(true);

    const trackingNumber = waybillInput.trim() || generateWaybillNumber(selectedPartner.id);
    const trackingUrl = getPartnerTrackingUrl(selectedPartner.id, trackingNumber);
    const estimatedTime = `${etaMinutes} mins (by ${new Date(Date.now() + etaMinutes * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;

    const patch: Partial<Order> = {
      status: 'out_for_delivery',
      delivery_partner: selectedPartner.name,
      tracking_number: trackingNumber,
      tracking_url: trackingUrl,
      rider_name: riderName.trim() || 'Assigned Courier Runner',
      rider_phone: riderPhone.trim(),
      rider_vehicle: riderVehicle.trim() || 'Delivery 2-Wheeler',
      delivery_partner_status: 'in_transit',
      estimated_delivery_time: estimatedTime,
      dispatch_timestamp: new Date().toISOString(),
      delivery_otp: deliveryOtpInput.trim() || generateOTP(),
      updated_at: new Date().toISOString(),
    };

    try {
      const { error } = await resilientUpdate('orders', 'id', dispatchOrder.id, patch);
      if (error) {
        showToast('Failed to dispatch order with partner', 'error');
        setDispatching(false);
        return;
      }

      showToast(`Dispatched #${dispatchOrder.order_number} with ${selectedPartner.name}!`);
      window.dispatchEvent(new CustomEvent('farmlykart_orders_updated'));

      // Update local state
      const dispatchedOrderObj = { ...dispatchOrder, ...patch } as Order;
      setOrders((prev) =>
        prev.map((o) => (o.id === dispatchOrder.id ? dispatchedOrderObj : o))
      );

      setDispatchOrder(null);
      // Prompt store to send WhatsApp delivery details with tracking link & OTP
      openWhatsAppModal(dispatchedOrderObj, 'dispatch');
    } catch (err) {
      console.error(err);
      showToast('Error dispatching order', 'error');
    } finally {
      setDispatching(false);
    }
  };

  const handleUpdatePartnerStatus = async (orderId: string, partnerStatus: string) => {
    const patch: Record<string, unknown> = {
      delivery_partner_status: partnerStatus,
      updated_at: new Date().toISOString(),
    };
    if (partnerStatus === 'delivered') {
      patch.status = 'delivered';
    }

    const { error } = await resilientUpdate('orders', 'id', orderId, patch);
    if (error) {
      showToast('Failed to update delivery partner status', 'error');
      return;
    }
    showToast(`Delivery status: ${DELIVERY_PARTNER_STATUSES[partnerStatus]?.label || partnerStatus}`);
    window.dispatchEvent(new CustomEvent('farmlykart_orders_updated'));
    loadOrders();
  };

  const handleVerifyHandoverOtp = async () => {
    if (!otpVerifyOrder) return;
    const cleanEntered = enteredHandoverOtp.trim();
    const cleanExpected = (otpVerifyOrder.delivery_otp || '').trim();

    if (cleanExpected && cleanEntered !== cleanExpected) {
      showToast(`Incorrect OTP. Please enter 4-digit code provided to customer (${cleanExpected}).`, 'error');
      return;
    }

    await updateStatus(otpVerifyOrder.id, 'delivered', {
      delivery_partner_status: 'delivered',
    });
    setOtpVerifyOrder(null);
    setEnteredHandoverOtp('');
    showToast(`Delivery completed & OTP verified for #${otpVerifyOrder.order_number}`);
  };

  const sendRiderWhatsApp = (order: Order) => {

    const store = storesMap[order.store_id];
    const text = buildRiderDeliveryWhatsAppMessage(order, store);
    const cleanPhone = (order.rider_phone || '').replace(/[^0-9]/g, '');
    const phoneWithCountry = cleanPhone.startsWith('91') ? cleanPhone : `91${cleanPhone}`;
    window.open(`https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleEmailOrder = async (order: Order) => {
    let items = orderItems[order.id] || [];
    if (items.length === 0) {
      const { data } = await supabase.from('order_items').select('*').eq('order_id', order.id);
      items = data || [];
    }

    const itemLines =
      items.length > 0
        ? items
            .map(
              (item) =>
                `- ${item.product_name} x ${item.quantity} ${item.unit}: ${formatCurrency(item.line_total)}`
            )
            .join('\n')
        : '- Order items available in the admin panel';

    const body = [
      `Order: ${order.order_number}`,
      `Status: ${ORDER_STATUS_LABELS[order.status as OrderStatus]}`,
      `Customer: ${order.customer_name}`,
      `Phone: ${order.customer_phone}`,
      `Address: ${order.customer_address}`,
      order.customer_pincode ? `Pincode: ${order.customer_pincode}` : '',
      order.delivery_partner ? `Delivery Partner: ${order.delivery_partner} (${order.tracking_number || ''})` : '',
      order.rider_name ? `Rider: ${order.rider_name} (${order.rider_phone || ''})` : '',
      '',
      'Items:',
      itemLines,
      '',
      `Items total: ${formatCurrency(order.items_total)}`,
      `Delivery charge: ${formatCurrency(order.delivery_charge)}`,
      `Grand total: ${formatCurrency(order.grand_total)}`,
      `UPI reference: ${order.utr_number || 'Not provided'}`,
      order.delivery_otp ? `Delivery OTP: ${order.delivery_otp}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const store = storesMap[order.store_id];
    const email = store?.store_email;
    if (!email) {
      showToast('Add a store email in Store settings first', 'error');
      return;
    }

    window.location.href = `mailto:${email}?subject=${encodeURIComponent(
      `FarmlyKart order ${order.order_number}`
    )}&body=${encodeURIComponent(body)}`;
  };

  const handleResendManagerAlert = async (order: Order) => {
    const store = storesMap[order.store_id];
    if (!store) {
      showToast('Store details not loaded yet', 'error');
      return;
    }

    setResendingAlertOrderId(order.id);
    try {
      let items = orderItems[order.id] || [];
      if (items.length === 0) {
        const { data } = await supabase.from('order_items').select('*').eq('order_id', order.id);
        items = data || [];
        setOrderItems((prev) => ({ ...prev, [order.id]: items }));
      }

      const mappedItems = items.map((item) => ({
        product: {
          name: item.product_name,
          price: item.price || (item.quantity ? item.line_total / item.quantity : item.line_total),
          unit: item.unit || 'unit',
        },
        quantity: item.quantity,
      }));

      const res = await notifyStoreManagerOnPayment({
        order: {
          id: order.id,
          order_number: order.order_number,
          customer_name: order.customer_name,
          customer_phone: order.customer_phone,
          customer_address: order.customer_address,
          customer_pincode: order.customer_pincode,
          items_total: order.items_total,
          delivery_charge: order.delivery_charge,
          grand_total: order.grand_total,
          utr_number: order.utr_number,
          delivery_otp: order.delivery_otp,
          notes: order.notes,
        },
        store,
        items: mappedItems,
        utr: order.utr_number,
        isTest: true,
      });

      const parts: string[] = [];
      if (res.whatsapp.status === 'sent') parts.push('WhatsApp sent');
      else if (res.whatsapp.status === 'logged') parts.push('WhatsApp logged');
      if (res.email.status === 'sent') parts.push('Email sent');
      else if (res.email.status === 'logged') parts.push('Email logged');

      showToast(parts.length > 0 ? `Manager alert: ${parts.join(' • ')}` : res.message);
    } catch {
      showToast('Could not resend store manager alert', 'error');
    } finally {
      setResendingAlertOrderId(null);
    }
  };

  const statusCounts = orders.reduce((acc, o) => {
    acc[o.status] = (acc[o.status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const downloadOrdersCSV = async () => {
    setDownloading(true);
    try {
      const { ok, data } = await callEdgeFunction(
        'sync-google-sheet',
        {
          mode: 'orders_export',
          storeId: role === 'store_manager' ? storeId : undefined,
        },
        { parseAsCsv: true }
      );

      if (!ok) {
        const err = typeof data === 'string' ? JSON.parse(data) : (data as Record<string, unknown>);
        showToast((err.error as string) || 'Failed to export orders', 'error');
        setDownloading(false);
        return;
      }

      const csvText = data as string;
      const blob = new Blob([csvText], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `farmlykart_orders_${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Orders CSV downloaded');
    } catch {
      showToast('Network error during export', 'error');
    }
    setDownloading(false);
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Orders & Deliveries</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {orders.length} total orders • Real-time delivery partner dispatch & tracking
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={downloadOrdersCSV} disabled={downloading} className="btn-secondary text-sm">
            {downloading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Exporting...
              </>
            ) : (
              <>
                <Download className="h-4 w-4" /> Export CSV
              </>
            )}
          </button>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-3 mb-4">
        <button
          onClick={() => setFilterStatus('all')}
          className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
            filterStatus === 'all'
              ? 'bg-gray-900 text-white'
              : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
          }`}
        >
          All ({orders.length})
        </button>
        {ORDER_STATUS_FLOW.map((status) => (
          <button
            key={status}
            onClick={() => setFilterStatus(status)}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              filterStatus === status
                ? 'bg-gray-900 text-white'
                : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            {ORDER_STATUS_LABELS[status]} ({statusCounts[status] || 0})
          </button>
        ))}
      </div>

      {orders.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="No orders found"
          subtitle="Orders will appear here once customers place them"
        />
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const partner = findDeliveryPartner(order.delivery_partner);
            const partnerStatus = order.delivery_partner_status || (order.status === 'delivered' ? 'delivered' : 'in_transit');
            const partnerStatusMeta = DELIVERY_PARTNER_STATUSES[partnerStatus];

            return (
              <div key={order.id} className="card overflow-hidden border border-gray-200">
                <div
                  onClick={() => toggleExpand(order.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleExpand(order.id);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  className="w-full flex items-center justify-between p-4 text-left transition-colors hover:bg-gray-50 cursor-pointer select-none"
                >
                  <div className="min-w-0 flex-1 pr-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-bold text-gray-900 text-sm">{order.order_number}</p>
                      <span className={`badge ${ORDER_STATUS_COLORS[order.status as OrderStatus]}`}>
                        {ORDER_STATUS_LABELS[order.status as OrderStatus]}
                      </span>
                      {isRazorpayOrder(order) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                          <ShieldCheck className="h-3 w-3 text-indigo-600" />
                          Razorpay Verified
                        </span>
                      )}

                      {/* Delivery Partner Badge */}
                      {order.delivery_partner && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                          <Truck className="h-3 w-3 text-emerald-600" />
                          {partner?.shortName || order.delivery_partner}
                          {order.tracking_number && (
                            <span className="font-mono text-gray-500 font-medium">#{order.tracking_number}</span>
                          )}
                        </span>
                      )}

                      {/* Delivery Payment Mode Badge */}
                      {order.delivery_payment_mode && (
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold border ${
                          order.delivery_payment_mode === 'shared'
                            ? 'bg-teal-50 text-teal-800 border-teal-200'
                            : order.delivery_payment_mode === 'full'
                            ? 'bg-blue-50 text-blue-800 border-blue-200'
                            : order.delivery_payment_mode === 'pickup'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}>
                          {order.delivery_payment_mode === 'shared' && '🤝 Shared Delivery'}
                          {order.delivery_payment_mode === 'full' && '🚀 Full Delivery'}
                          {order.delivery_payment_mode === 'pickup' && '🏪 Store Pickup'}
                          {(order.delivery_payment_mode === 'free' || order.delivery_charge === 0) && '🎉 Free Delivery'}
                          {order.delivery_payment_mode === 'standard' && order.delivery_charge > 0 && '🚚 Direct Delivery'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      {order.customer_name} • {formatDate(order.created_at)} •{' '}
                      <span className="text-gray-400">{storesMap[order.store_id]?.name || 'Farmer Hub'}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openWhatsAppModal(order);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold text-white bg-[#25D366] hover:bg-[#20ba5a] active:scale-95 shadow-2xs transition"
                      title="Send WhatsApp Message to Customer"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">WhatsApp</span>
                    </button>
                    <span className="font-extrabold text-gray-900">{formatCurrency(order.grand_total)}</span>
                    <ChevronDown
                      className={`h-4 w-4 text-gray-400 transition-transform ${
                        expandedId === order.id ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                </div>


                {expandedId === order.id && (
                  <div className="border-t border-gray-100 p-4 space-y-4 animate-fade-in bg-gray-50/30">
                    {/* Customer & Address Details */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm bg-white p-3.5 rounded-xl border border-gray-100">
                      <div>
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Customer Details</p>
                          <button
                            type="button"
                            onClick={() => openWhatsAppModal(order)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#25D366] hover:underline"
                            title="Chat with customer on WhatsApp"
                          >
                            <MessageCircle className="h-3 w-3" />
                            Message Customer
                          </button>
                        </div>
                        <p className="font-bold text-gray-900 mt-1">{order.customer_name}</p>
                        <p className="text-gray-600 flex items-center gap-1 mt-0.5">
                          <Phone className="h-3 w-3 text-gray-400" />
                          {order.customer_phone}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Delivery Destination</p>
                        <p className="font-medium text-gray-900 mt-1">{order.customer_address}</p>
                        {order.customer_pincode && (
                          <p className="text-gray-500 text-xs mt-0.5">Pincode: {order.customer_pincode}</p>
                        )}
                        <div className="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between text-xs flex-wrap gap-1">
                          <span className="text-gray-500">Delivery Mode:</span>
                          <span className="font-bold text-gray-900">
                            {order.delivery_payment_mode === 'shared' ? '🤝 Shared Cooperative Delivery' : order.delivery_payment_mode === 'full' ? '🚀 Dedicated Full Courier' : order.delivery_payment_mode === 'pickup' ? '🏪 Store Pickup' : order.delivery_charge === 0 ? '🎉 Free Delivery' : '🚚 Direct Farm Delivery'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Delivery Partner Integration Banner */}
                    <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/60 via-teal-50/40 to-blue-50/40 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-emerald-200 shadow-2xs text-emerald-700">
                            <Truck className="h-5 w-5" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="font-black text-gray-900 text-sm">
                                {partner?.name || order.delivery_partner || 'Local Cooperative Fleet'}
                              </h4>
                              {partner && (
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${partner.badgeColor} ${partner.badgeTextColor}`}>
                                  {partner.shortName}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-gray-500">
                              {order.tracking_number ? `Waybill: #${order.tracking_number}` : 'Delivery Partner Integration'}
                              {order.estimated_delivery_time ? ` • ETA: ${order.estimated_delivery_time}` : ''}
                            </p>
                          </div>
                        </div>

                        {/* Partner Status Badge */}
                        <div className="flex items-center gap-2">
                          {partnerStatusMeta && (
                            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${partnerStatusMeta.color}`}>
                              <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
                              {partnerStatusMeta.label}
                            </span>
                          )}
                          {order.status !== 'delivered' && storesMap[order.store_id]?.delivery_integration_type === 'api_aggregator' && (
                            <button
                              type="button"
                              onClick={() => handleAggregatorAutoBook(order)}
                              disabled={autoBookingId === order.id}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 shadow-2xs transition disabled:opacity-50"
                              title="1-Click Auto-Dispatch via Losung360 ShipMaxx"
                            >
                              {autoBookingId === order.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                              ) : (
                                <Zap className="h-3.5 w-3.5 text-indigo-600" />
                              )}
                              <span>Auto-Dispatch</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openDispatchModal(order)}
                            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold text-emerald-800 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-50 shadow-2xs transition"
                          >
                            <Bike className="h-3.5 w-3.5 text-emerald-600" />
                            <span>{order.delivery_partner ? 'Reassign / Manage' : 'Dispatch Partner'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Rider & Tracking Links Row */}
                      {order.rider_name && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1 border-t border-emerald-100">
                          <div className="flex items-center gap-2 bg-white/80 p-2.5 rounded-xl border border-emerald-100/70">
                            <Bike className="h-4 w-4 text-emerald-600 shrink-0" />
                            <div className="truncate">
                              <span className="font-bold text-gray-900">{order.rider_name}</span>
                              <span className="text-gray-500 ml-1.5">({order.rider_phone || 'No phone'})</span>
                              {order.rider_vehicle && (
                                <p className="text-[11px] text-gray-400 truncate">{order.rider_vehicle}</p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2 flex-wrap">
                            {order.rider_phone && (
                              <button
                                type="button"
                                onClick={() => sendRiderWhatsApp(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:text-emerald-700 hover:border-emerald-300 font-semibold text-xs shadow-2xs"
                              >
                                <MessageCircle className="h-3.5 w-3.5 text-[#25D366]" />
                                <span>Rider Alert</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openWhatsAppModal(order, 'dispatch')}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold text-xs shadow-2xs transition"
                              title="Send WhatsApp Delivery Details to Customer"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span>WhatsApp Delivery Details</span>
                            </button>

                            {order.shipping_label_url && (
                              <a
                                href={order.shipping_label_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 font-semibold text-xs shadow-2xs"
                                title="Download / Print Shipping Label"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                <span>AWB Label</span>
                              </a>
                            )}
                            {order.tracking_number && (
                              <a
                                href={order.tracking_url || getPartnerTrackingUrl(partner?.id || 'shadowfax', order.tracking_number)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:text-emerald-700 font-semibold text-xs shadow-2xs"
                                title="Open partner tracking"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                <span>Live Portal</span>
                              </a>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Quick Partner Webhook Status Stepper */}
                      {order.status === 'out_for_delivery' && (
                        <div className="pt-2 border-t border-emerald-100 flex items-center justify-between gap-1 flex-wrap">
                          <span className="text-[11px] font-bold text-emerald-950 flex items-center gap-1">
                            <Radio className="h-3.5 w-3.5 text-emerald-600 animate-pulse" />
                            Update Partner Live State:
                          </span>
                          <div className="flex items-center gap-1 flex-wrap">
                            {['rider_assigned', 'picked_up', 'in_transit', 'arrived'].map((stKey) => (
                              <button
                                key={stKey}
                                type="button"
                                onClick={() => handleUpdatePartnerStatus(order.id, stKey)}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                                  partnerStatus === stKey
                                    ? 'bg-emerald-800 text-white'
                                    : 'bg-white text-gray-700 border border-emerald-200 hover:bg-emerald-50'
                                }`}
                              >
                                {DELIVERY_PARTNER_STATUSES[stKey]?.label.split(' ')[0]}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setOtpVerifyOrder(order)}
                              className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition"
                            >
                              Handover (OTP)
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Order items */}
                    {orderItems[order.id] && (
                      <div className="rounded-xl bg-white p-3.5 border border-gray-100">
                        <p className="text-xs font-semibold text-gray-500 mb-2">Order Line Items</p>
                        <div className="space-y-1.5">
                          {orderItems[order.id].map((item) => (
                            <div key={item.id} className="flex justify-between text-sm">
                              <span className="text-gray-700">
                                {item.product_name} x {item.quantity} {item.unit}
                              </span>
                              <span className="font-medium text-gray-900">
                                {formatCurrency(item.line_total)}
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="mt-2 pt-2 border-t border-gray-200 space-y-1 text-sm">
                          <div className="flex justify-between text-xs text-gray-500">
                            <span>Items Subtotal</span>
                            <span>{formatCurrency(order.items_total)}</span>
                          </div>
                          <div className="flex justify-between text-xs text-gray-500">
                            <span>
                              Delivery Charge{order.delivery_charge === 0 ? ' (Free)' : ''}
                            </span>
                            <span>{order.delivery_charge === 0 ? 'FREE' : formatCurrency(order.delivery_charge)}</span>
                          </div>
                          {(order.convenience_fee ?? 0) > 0 && (
                            <div className="flex justify-between text-xs text-gray-500">
                              <span>Convenience Fee</span>
                              <span>{formatCurrency(order.convenience_fee ?? 0)}</span>
                            </div>
                          )}
                          {(order.payment_platform_fee ?? 0) > 0 && (
                            <div className="flex justify-between text-xs text-gray-500">
                              <span>Payment Platform Fee</span>
                              <span>{formatCurrency(order.payment_platform_fee ?? 0)}</span>
                            </div>
                          )}
                          <div className="flex justify-between text-sm font-bold text-gray-900 pt-1 border-t border-gray-100">
                            <span>Total Grand Amount</span>
                            <span className="font-extrabold text-emerald-600">
                              {formatCurrency(order.grand_total)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Payment info & Handover OTP */}
                    <div className="flex items-center justify-between gap-3 text-sm bg-white p-3 rounded-xl border border-gray-100 flex-wrap">
                      <div>
                        <p className="text-xs text-gray-400">
                          {isRazorpayOrder(order) ? 'Razorpay Payment ID' : 'Payment Reference'}
                        </p>
                        <p className="font-mono text-xs font-bold text-gray-900">
                          {order.razorpay_payment_id || order.utr_number || 'Prepaid / Verified'}
                        </p>
                      </div>

                      {order.delivery_otp && (
                        <div className="flex items-center gap-2">
                          <div>
                            <p className="text-xs text-gray-400">Customer Delivery OTP</p>
                            <p className="font-mono text-base font-extrabold text-emerald-700 tracking-wider">
                              {order.delivery_otp}
                            </p>
                          </div>
                          <span className="text-[10px] bg-amber-50 text-amber-800 px-2 py-1 rounded border border-amber-200">
                            Required on handover
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Action buttons */}
                    <div className="flex flex-wrap gap-2 pt-1 items-center">
                      {/* Store WhatsApp quick action */}
                      <button
                        type="button"
                        onClick={() =>
                          openWhatsAppModal(
                            order,
                            order.status === 'out_for_delivery'
                              ? 'dispatch'
                              : order.status === 'delivered'
                              ? 'delivered'
                              : 'confirmation'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl text-emerald-950 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 shadow-2xs transition active:scale-95"
                        title="Send WhatsApp message to customer"
                      >
                        <MessageCircle className="h-4 w-4 text-[#25D366]" />
                        <span>
                          {order.status === 'out_for_delivery'
                            ? 'WhatsApp Delivery Details'
                            : order.status === 'delivered'
                            ? 'WhatsApp Delivery Thank You'
                            : 'WhatsApp Order Confirmation'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openGmailModal(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 shadow-2xs transition cursor-pointer"
                        title="Review and send order email directly via Google Gmail"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        <span>Send via Gmail</span>
                      </button>

                      {storesMap[order.store_id]?.store_email && (
                        <button
                          onClick={() => handleEmailOrder(order)}
                          className="btn-secondary text-xs px-3 py-2"
                        >
                          <Mail className="h-3.5 w-3.5" /> Email Store
                        </button>
                      )}

                      {storesMap[order.store_id] && (
                        <button
                          type="button"
                          onClick={() => handleResendManagerAlert(order)}
                          disabled={resendingAlertOrderId === order.id}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 shadow-2xs transition disabled:opacity-60"
                          title="Re-trigger automatic WhatsApp and Email payment alert to the store manager"
                        >
                          {resendingAlertOrderId === order.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Bell className="h-3.5 w-3.5" />
                          )}
                          <span>Resend Manager Alert (WA &amp; Email)</span>
                        </button>
                      )}

                      {order.status === 'pending' && (
                        <>
                          <button
                            onClick={() => verifyPayment(order)}
                            className="btn-primary text-xs px-3 py-2"
                          >
                            <Check className="h-3.5 w-3.5" /> Verify Payment & Accept
                          </button>

                          <button
                            onClick={() => {
                              supabase.from('orders').update({ status: 'cancelled' }).eq('id', order.id);
                              showToast('Order rejected');
                              loadOrders();
                            }}
                            className="btn-secondary text-xs px-3 py-2 text-rose-600 border-rose-200 hover:bg-rose-50"
                          >
                            <X className="h-3.5 w-3.5" /> Reject
                          </button>
                        </>
                      )}

                      {order.status !== 'pending' && order.status !== 'delivered' && (
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            onClick={() => openDispatchModal(order)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition active:scale-95"
                          >
                            <Truck className="h-4 w-4" />
                            <span>Dispatch with Partner</span>
                          </button>

                          <button
                            onClick={() => {
                              const currentIdx = ORDER_STATUS_FLOW.indexOf(order.status as OrderStatus);
                              if (currentIdx < ORDER_STATUS_FLOW.length - 1) {
                                updateStatus(order.id, ORDER_STATUS_FLOW[currentIdx + 1]);
                              }
                            }}
                            className="btn-secondary text-xs px-3 py-2"
                          >
                            Advance to {ORDER_STATUS_LABELS[ORDER_STATUS_FLOW[Math.min(ORDER_STATUS_FLOW.indexOf(order.status as OrderStatus) + 1, ORDER_STATUS_FLOW.length - 1)]]}
                          </button>

                          {order.status === 'out_for_delivery' && (
                            <button
                              onClick={() => setOtpVerifyOrder(order)}
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white transition"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" /> Verify OTP & Deliver
                            </button>
                          )}
                        </div>
                      )}

                      {order.status === 'delivered' && (
                        <span className="badge bg-emerald-50 text-emerald-600 border-emerald-200 text-xs px-3 py-1.5">
                          <Check className="h-3.5 w-3.5" /> Delivered & Verified
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: DELIVERY PARTNER DISPATCH MODAL                                 */}
      {/* ========================================================================= */}
      {dispatchOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in overflow-y-auto">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl space-y-5 my-8">
            <div className="flex items-start justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
                  <Truck className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-gray-900">
                    Dispatch with Delivery Partner
                  </h2>
                  <p className="text-xs text-gray-500">
                    Order #{dispatchOrder.order_number} • {dispatchOrder.customer_name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDispatchOrder(null)}
                className="text-gray-400 hover:text-gray-700 p-1 rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Destination summary */}
            <div className="rounded-xl bg-gray-50 p-3 text-xs space-y-1 border border-gray-200">
              <p className="text-gray-500 font-medium">Pickup Store: <strong className="text-gray-900">{storesMap[dispatchOrder.store_id]?.name || 'Farmer Hub'}</strong></p>
              <p className="text-gray-500 font-medium">Customer Address: <strong className="text-gray-900">{dispatchOrder.customer_address}</strong></p>
              <p className="text-gray-500 font-medium">Total: <strong className="text-emerald-700">{formatCurrency(dispatchOrder.grand_total)}</strong></p>
            </div>

            {/* Quick Auto-Booking with Losung360 ShipMaxx */}
            {storesMap[dispatchOrder.store_id]?.delivery_integration_type === 'api_aggregator' && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                    <Zap className="h-4 w-4 text-indigo-600" />
                    Instant Auto-Dispatch via {storesMap[dispatchOrder.store_id]?.delivery_api_provider === 'losung360' ? 'Losung360 ShipMaxx' : 'Delivery Aggregator'}
                  </p>
                  <p className="text-[11px] text-indigo-700/80">
                    Creates order on API, finds optimal carrier, assigns AWB & generates label automatically.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const o = dispatchOrder;
                    setDispatchOrder(null);
                    handleAggregatorAutoBook(o);
                  }}
                  disabled={autoBookingId === dispatchOrder.id}
                  className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3 py-1.5 shrink-0 shadow-xs flex items-center gap-1 disabled:opacity-50"
                >
                  {autoBookingId === dispatchOrder.id ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Booking...</span>
                    </>
                  ) : (
                    <>
                      <Zap className="h-3.5 w-3.5" />
                      <span>Auto-Book AWB</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Select Delivery Partner */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-2">
                1. Select Delivery Partner Network *
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SUPPORTED_DELIVERY_PARTNERS.map((partner) => {
                  const isSelected = selectedPartner.id === partner.id;
                  return (
                    <button
                      key={partner.id}
                      type="button"
                      onClick={() => handlePartnerSelect(partner)}
                      className={`p-2.5 rounded-xl text-left border transition-all ${
                        isSelected
                          ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-600/30 shadow-xs'
                          : 'border-gray-200 bg-white hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${partner.badgeColor} ${partner.badgeTextColor}`}>
                          {partner.shortName}
                        </span>
                        {isSelected && <Check className="h-3.5 w-3.5 text-emerald-700" />}
                      </div>
                      <p className="font-bold text-xs text-gray-900 mt-1 truncate">{partner.name}</p>
                      <p className="text-[10px] text-gray-500 mt-0.5">{partner.defaultEtaMinutes} mins ETA</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tracking Waybill Number */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Waybill / Tracking Number *
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={waybillInput}
                    onChange={(e) => setWaybillInput(e.target.value)}
                    className="input-field font-mono font-bold text-xs !pr-8"
                    placeholder="e.g. SFX-928174"
                  />
                  <button
                    type="button"
                    onClick={() => setWaybillInput(generateWaybillNumber(selectedPartner.id))}
                    className="absolute right-2 top-2.5 text-gray-400 hover:text-emerald-700"
                    title="Regenerate Waybill"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Estimated Delivery Time (mins)
                </label>
                <input
                  type="number"
                  min="5"
                  max="180"
                  value={etaMinutes}
                  onChange={(e) => setEtaMinutes(Number(e.target.value))}
                  className="input-field text-xs"
                />
              </div>
            </div>

            {/* Rider Assignment */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-700">
                  2. Assigned Courier / Delivery Runner
                </label>
                <span className="text-[11px] text-gray-400">Optional runner contact details</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <input
                  type="text"
                  placeholder="Rider Name"
                  value={riderName}
                  onChange={(e) => setRiderName(e.target.value)}
                  className="input-field text-xs"
                />
                <input
                  type="tel"
                  placeholder="Rider Phone"
                  value={riderPhone}
                  onChange={(e) => setRiderPhone(e.target.value)}
                  className="input-field text-xs"
                />
                <input
                  type="text"
                  placeholder="Vehicle / Plate No."
                  value={riderVehicle}
                  onChange={(e) => setRiderVehicle(e.target.value)}
                  className="input-field text-xs"
                />
              </div>
            </div>

            {/* Delivery OTP config */}
            <div className="rounded-xl bg-amber-50 p-3 border border-amber-200 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-amber-700 shrink-0" />
                <div>
                  <p className="font-bold text-amber-950">Handover Verification OTP</p>
                  <p className="text-amber-800/80 text-[11px]">Rider must collect this 4-digit code from customer at delivery</p>
                </div>
              </div>
              <input
                type="text"
                value={deliveryOtpInput}
                onChange={(e) => setDeliveryOtpInput(e.target.value)}
                maxLength={6}
                className="font-mono text-center font-black text-sm w-20 py-1 rounded-lg border border-amber-300 bg-white text-amber-950"
              />
            </div>

            {/* WhatsApp notification prompt */}
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs">
              <MessageCircle className="h-4 w-4 text-[#25D366] shrink-0" />
              <span>
                Dispatching will prepare WhatsApp delivery details with tracking link, ETA, and OTP for <strong>{dispatchOrder.customer_name}</strong>.
              </span>
            </div>

            {/* Action buttons */}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setDispatchOrder(null)}
                className="btn-secondary text-xs px-4 py-2.5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDispatch}
                disabled={dispatching}
                className="btn-primary text-xs px-5 py-2.5 flex items-center gap-1.5 shadow-md"
              >
                {dispatching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Dispatching...
                  </>
                ) : (
                  <>
                    <Truck className="h-4 w-4" />
                    <span>Confirm Dispatch with {selectedPartner.shortName}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: OTP HANDOVER VERIFICATION MODAL                                 */}
      {/* ========================================================================= */}
      {otpVerifyOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                <h3 className="font-black text-gray-900 text-base">Verify Handover OTP</h3>
              </div>
              <button
                onClick={() => setOtpVerifyOrder(null)}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-gray-500 leading-relaxed">
              Enter the 4-digit OTP shared by customer <strong>{otpVerifyOrder.customer_name}</strong> upon receiving produce crates for order <strong>#{otpVerifyOrder.order_number}</strong>.
            </p>

            <div className="py-2 text-center">
              <input
                type="text"
                autoFocus
                maxLength={6}
                value={enteredHandoverOtp}
                onChange={(e) => setEnteredHandoverOtp(e.target.value)}
                placeholder="• • • •"
                className="font-mono text-center text-3xl font-black tracking-widest py-3 w-48 mx-auto block rounded-2xl border-2 border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/20"
              />
              <p className="text-[11px] text-gray-400 mt-2">
                Expected code on file: <strong className="font-mono text-gray-700">{otpVerifyOrder.delivery_otp || 'N/A'}</strong>
              </p>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setOtpVerifyOrder(null)}
                className="btn-secondary w-1/2 text-xs py-2.5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleVerifyHandoverOtp}
                className="btn-primary w-1/2 text-xs py-2.5 flex items-center justify-center gap-1"
              >
                <Check className="h-4 w-4" />
                <span>Mark Delivered</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Modal for Store-to-Customer Order Confirmation & Delivery Details */}
      {whatsappModalOrder && (
        <OrderWhatsAppModal
          order={whatsappModalOrder}
          store={storesMap[whatsappModalOrder.store_id]}
          items={orderItems[whatsappModalOrder.id]}
          initialTemplate={whatsappModalTemplate}
          onClose={() => {
            setWhatsappModalOrder(null);
            setWhatsappModalTemplate(undefined);
          }}
          onMessageSent={() => {
            showToast(`WhatsApp opened for #${whatsappModalOrder.order_number}`);
          }}
        />
      )}

      {/* Gmail Modal for Sending / Drafting Order Summaries via Google Gmail */}
      {gmailModalOrder && (
        <OrderGmailModal
          order={gmailModalOrder}
          store={storesMap[gmailModalOrder.store_id]}
          items={orderItems[gmailModalOrder.id]}
          onClose={() => setGmailModalOrder(null)}
          onSuccess={(msg) => showToast(msg)}
        />
      )}
    </div>
  );
}

