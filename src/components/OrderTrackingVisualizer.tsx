import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Package,
  Truck,
  ShieldCheck,
  Copy,
  Check,
  PackageCheck,
  Boxes,
  Bike,
  ExternalLink,
  Phone,
  MessageCircle,
  MapPin,
  Radio,
} from 'lucide-react';
import type { Order, OrderStatus, Store } from '@/lib/types';
import { formatDate } from '@/lib/format';
import { maskPhone } from '@/lib/orderVerification';
import { useToast } from '@/context/ToastContext';
import {
  findDeliveryPartner,
  DELIVERY_PARTNER_STATUSES,
  getSimulatedRouteWaypoints,
  getPartnerTrackingUrl,
} from '@/lib/deliveryPartners';

interface OrderTrackingVisualizerProps {
  order: Order;
  store: Store | null;
  onStatusChange?: (newStatus: OrderStatus, extraFields?: Partial<Order>) => void;
  verifiedPhone?: string;
}

interface StepMeta {
  key: OrderStatus;
  title: string;
  shortLabel: string;
  description: string;
  icon: typeof Package;
  activeSubtitle: string;
}

const TRACKING_STEPS: StepMeta[] = [
  {
    key: 'pending',
    title: 'Order Placed',
    shortLabel: 'Placed',
    description: 'Order details recorded and awaiting store confirmation.',
    icon: Clock,
    activeSubtitle: 'Awaiting store verification & inventory check',
  },
  {
    key: 'accepted',
    title: 'Order Accepted',
    shortLabel: 'Accepted',
    description: 'Store confirmed order. Produce reserved directly from local farmer members.',
    icon: PackageCheck,
    activeSubtitle: 'Farm cooperative store accepted your order',
  },
  {
    key: 'packing',
    title: 'Packing Produce',
    shortLabel: 'Packing',
    description: 'Fresh vegetables, fruits & staples are being weighed and packed in eco-friendly crates.',
    icon: Boxes,
    activeSubtitle: 'Harvest items are being hand-inspected and packed',
  },
  {
    key: 'ready',
    title: 'Ready for Dispatch',
    shortLabel: 'Ready',
    description: 'Packed and sealed. Assigned to our local delivery partner runner.',
    icon: Package,
    activeSubtitle: 'Crates packed & waiting for delivery partner pickup',
  },
  {
    key: 'out_for_delivery',
    title: 'Out for Delivery',
    shortLabel: 'On the Way',
    description: 'Delivery partner has picked up your produce and is on the way to your address.',
    icon: Truck,
    activeSubtitle: 'Rider is on the way to your doorstep',
  },
  {
    key: 'delivered',
    title: 'Delivered',
    shortLabel: 'Delivered',
    description: 'Package handed over safely. Fresh farm-to-table delivery complete.',
    icon: CheckCircle2,
    activeSubtitle: 'Order successfully delivered! Enjoy fresh farm harvest',
  },
];

export function OrderTrackingVisualizer({
  order,
  store,
  onStatusChange,
  verifiedPhone,
}: OrderTrackingVisualizerProps) {
  const { showToast } = useToast();
  const [copiedOtp, setCopiedOtp] = useState(false);
  const [copiedWaybill, setCopiedWaybill] = useState(false);

  // Normalize flow index
  const currentIndex = TRACKING_STEPS.findIndex((s) => s.key === order.status);
  const safeCurrentIndex = currentIndex === -1 ? 0 : currentIndex;
  const currentStep = TRACKING_STEPS[safeCurrentIndex];

  // Calculate progress percent (0 to 100%)
  const progressPercent = Math.round((safeCurrentIndex / (TRACKING_STEPS.length - 1)) * 100);

  // Partner information
  const partner = findDeliveryPartner(order.delivery_partner || 'cooperative_fleet');
  const partnerStatusKey = order.delivery_partner_status || (order.status === 'delivered' ? 'delivered' : 'in_transit');
  const partnerStatusInfo = DELIVERY_PARTNER_STATUSES[partnerStatusKey] || DELIVERY_PARTNER_STATUSES.in_transit;
  const routeWaypoints = getSimulatedRouteWaypoints(order, store);
  const waybillUrl = order.tracking_number
    ? order.tracking_url || getPartnerTrackingUrl(partner?.id || 'shadowfax', order.tracking_number)
    : '';

  const handleCopyOtp = () => {
    if (!order.delivery_otp) return;
    navigator.clipboard.writeText(order.delivery_otp);
    setCopiedOtp(true);
    showToast('Delivery OTP copied to clipboard');
    setTimeout(() => setCopiedOtp(false), 2000);
  };

  const handleCopyWaybill = () => {
    if (!order.tracking_number) return;
    navigator.clipboard.writeText(order.tracking_number);
    setCopiedWaybill(true);
    showToast(`Waybill #${order.tracking_number} copied`);
    setTimeout(() => setCopiedWaybill(false), 2000);
  };

  const getEstimatedArrival = () => {
    if (order.estimated_delivery_time) return order.estimated_delivery_time;
    if (order.status === 'delivered') return 'Delivered';
    if (order.status === 'out_for_delivery') return '15 - 25 mins';
    if (order.status === 'ready') return '30 - 45 mins';
    if (order.status === 'packing') return '45 - 60 mins';
    return 'Today, within 2 hrs';
  };

  const cleanRiderPhone = (order.rider_phone || '').replace(/[^0-9]/g, '');

  return (
    <div className="space-y-4">
      {/* Hero Visual Card with Dynamic Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-900 text-white p-5 shadow-lg">
        {/* Background decorative elements */}
        <div className="absolute -right-10 -bottom-10 h-44 w-44 rounded-full bg-emerald-500/15 blur-2xl pointer-events-none" />
        <div className="absolute -left-10 -top-10 h-36 w-36 rounded-full bg-teal-400/10 blur-xl pointer-events-none" />

        <div className="relative z-10">
          {/* Top meta row */}
          <div className="flex items-center justify-between text-xs font-medium text-emerald-200/90 pb-3 border-b border-white/10 gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                </span>
                Live Tracking
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/25 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                <ShieldCheck className="h-3 w-3 text-emerald-300" />
                {maskPhone(verifiedPhone || order.customer_phone)}
              </span>
            </div>
            <span>Est. Arrival: <strong className="text-white">{getEstimatedArrival()}</strong></span>
          </div>

          {/* Current Status Highlight */}
          <div className="mt-4 flex items-start gap-4">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 text-emerald-300">
              {order.status === 'out_for_delivery' ? (
                <div className="relative">
                  <Truck className="h-7 w-7 text-emerald-300 animate-bounce" />
                </div>
              ) : order.status === 'delivered' ? (
                <CheckCircle2 className="h-7 w-7 text-emerald-300" />
              ) : order.status === 'packing' ? (
                <Boxes className="h-7 w-7 text-emerald-300 animate-pulse" />
              ) : order.status === 'ready' ? (
                <Package className="h-7 w-7 text-emerald-300" />
              ) : (
                <Clock className="h-7 w-7 text-emerald-300" />
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase tracking-wider font-extrabold text-emerald-300">
                  Step {safeCurrentIndex + 1} of {TRACKING_STEPS.length}
                </span>
                <span className="text-white/40">•</span>
                <span className="text-xs text-emerald-100/70 truncate">
                  {order.order_number}
                </span>
              </div>
              <h2 className="text-xl font-black text-white tracking-tight mt-0.5">
                {currentStep.title}
              </h2>
              <p className="text-xs text-emerald-100/80 mt-1 leading-relaxed">
                {currentStep.activeSubtitle}
              </p>
            </div>
          </div>

          {/* Horizontal Flow Indicator (Order Placed -> Out for Delivery) */}
          <div className="mt-6 pt-2">
            {/* The multi-segment progress track */}
            <div className="relative">
              {/* Background rail */}
              <div className="absolute top-3.5 left-2 right-2 h-1 bg-white/15 rounded-full" />

              {/* Active filled rail */}
              <div
                className="absolute top-3.5 left-2 h-1 bg-gradient-to-r from-emerald-400 to-teal-300 rounded-full transition-all duration-700 ease-out"
                style={{ width: `calc(${progressPercent}% - 8px)` }}
              />

              {/* Step dots */}
              <div className="relative flex justify-between">
                {TRACKING_STEPS.map((step, idx) => {
                  const isDone = idx < safeCurrentIndex;
                  const isCurrent = idx === safeCurrentIndex;

                  return (
                    <button
                      key={step.key}
                      onClick={() => onStatusChange && onStatusChange(step.key)}
                      disabled={!onStatusChange}
                      className={`group flex flex-col items-center focus:outline-none transition-all ${
                        onStatusChange ? 'cursor-pointer' : 'cursor-default'
                      }`}
                      title={`${step.title} (${isDone ? 'Completed' : isCurrent ? 'Active' : 'Upcoming'})`}
                    >
                      <div
                        className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold transition-all duration-300 ${
                          isDone
                            ? 'bg-emerald-400 text-emerald-950 ring-2 ring-emerald-300/60'
                            : isCurrent
                            ? 'bg-white text-emerald-900 ring-4 ring-emerald-400/40 shadow-lg scale-110'
                            : 'bg-emerald-950/80 text-emerald-400/40 border border-white/20'
                        }`}
                      >
                        {isDone ? (
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                        ) : (
                          <span>{idx + 1}</span>
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-medium mt-1.5 hidden sm:block whitespace-nowrap transition-colors ${
                          isCurrent
                            ? 'text-white font-bold'
                            : isDone
                            ? 'text-emerald-200'
                            : 'text-emerald-300/40'
                        }`}
                      >
                        {step.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Delivery OTP Highlight Box */}
          {Boolean(order.delivery_otp && (order.status === 'out_for_delivery' || order.status === 'ready' || order.status === 'packing')) && (
            <div className="mt-5 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-emerald-300">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-emerald-200 uppercase tracking-wider">
                    Delivery Verification OTP
                  </p>
                  <p className="font-mono text-xl font-extrabold tracking-widest text-white">
                    {order.delivery_otp}
                  </p>
                </div>
              </div>
              <button
                onClick={handleCopyOtp}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-semibold transition-colors active:scale-95"
              >
                {copiedOtp ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy OTP
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* DELIVERY PARTNER & LIVE RIDER INTEGRATION CARD                           */}
      {/* ========================================================================= */}
      <div className="card overflow-hidden border border-emerald-100 shadow-sm">
        {/* Partner Header Banner */}
        <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50 border-b border-emerald-100/70 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white shadow-xs border border-emerald-200 text-emerald-700">
                <Truck className="h-6 w-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-extrabold text-gray-900 text-base">
                    {order.courier_name
                      ? `${partner?.name || order.delivery_partner} (${order.courier_name})`
                      : (partner?.name || order.delivery_partner || 'Local Cooperative Fleet')}
                  </h3>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${partner?.badgeColor || 'bg-emerald-600'} ${partner?.badgeTextColor || 'text-white'}`}>
                    {partner?.shortName || 'Partner'}
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  {partner?.tagline || 'Farm-fresh hyperlocal order delivery'}
                </p>
              </div>
            </div>

            {/* Live Partner State Badge */}
            <span className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${partnerStatusInfo.color}`}>
              <span className="h-2 w-2 rounded-full bg-current animate-pulse" />
              {partnerStatusInfo.label}
            </span>
          </div>

          {/* Consignment Waybill & Live External Link */}
          {order.tracking_number && (
            <div className="mt-3 pt-3 border-t border-emerald-100 flex items-center justify-between gap-2 flex-wrap text-xs">
              <div className="flex items-center gap-2">
                <span className="text-gray-500 font-medium">Waybill No:</span>
                <span className="font-mono font-bold text-gray-900 bg-white px-2 py-0.5 rounded-md border border-gray-200">
                  {order.tracking_number}
                </span>
                <button
                  type="button"
                  onClick={handleCopyWaybill}
                  className="text-gray-400 hover:text-gray-700 p-1"
                  title="Copy Waybill"
                >
                  {copiedWaybill ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>

              {waybillUrl && (
                <a
                  href={waybillUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:text-emerald-800 bg-white px-2.5 py-1 rounded-lg border border-emerald-200 hover:border-emerald-300 transition shadow-2xs"
                >
                  <span>Track on {partner?.shortName || 'Partner'} Portal</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
        </div>

        {/* Assigned Rider Details Section */}
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-white font-black text-base shadow-sm">
                  {order.rider_name ? order.rider_name[0] : 'R'}
                </div>
                <div className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white ring-2 ring-white">
                  <ShieldCheck className="h-3 w-3" />
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5">
                  <p className="font-bold text-gray-900 text-sm">
                    {order.rider_name || 'Delivery Runner Assigned'}
                  </p>
                  <span className="text-[10px] bg-emerald-50 text-emerald-700 px-1.5 py-0.2 rounded font-semibold border border-emerald-200">
                    Verified Rider
                  </span>
                </div>
                <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                  <Bike className="h-3.5 w-3.5 text-gray-400" />
                  {order.rider_vehicle || 'Eco Electric Carrier (MH-15)'}
                </p>
              </div>
            </div>

            {/* Quick Contact Buttons for Rider */}
            {order.rider_phone && (
              <div className="flex items-center gap-2">
                <a
                  href={`tel:${cleanRiderPhone}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold transition active:scale-95"
                >
                  <Phone className="h-3.5 w-3.5 text-gray-600" />
                  <span>Call</span>
                </a>
                <a
                  href={`https://wa.me/${cleanRiderPhone}?text=${encodeURIComponent(`Hi, regarding my FarmlyKart order #${order.order_number}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold border border-emerald-200 transition active:scale-95"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-[#25D366]" />
                  <span>WhatsApp</span>
                </a>
              </div>
            )}
          </div>

          {/* Real-time Animated Route & Radar Widget */}
          <div className="rounded-2xl bg-gradient-to-br from-gray-900 to-gray-800 text-white p-4 relative overflow-hidden">
            {/* Background radar animation */}
            <div className="absolute right-3 top-3 h-20 w-20 rounded-full border border-emerald-500/20 flex items-center justify-center pointer-events-none">
              <div className="h-12 w-12 rounded-full border border-emerald-500/30 flex items-center justify-center animate-ping" />
            </div>

            <div className="relative z-10 space-y-3">
              <div className="flex items-center justify-between text-xs text-gray-300">
                <span className="flex items-center gap-1.5 font-bold text-emerald-400">
                  <Radio className="h-4 w-4 text-emerald-400 animate-pulse" />
                  GPS Live Route Radar
                </span>
                <span className="font-mono text-emerald-300 font-bold">
                  {order.status === 'delivered' ? '0.0 km (Delivered)' : '1.4 km from doorstep'}
                </span>
              </div>

              {/* Waypoint Track */}
              <div className="grid grid-cols-4 gap-1 pt-1">
                {routeWaypoints.map((wp, idx) => {
                  const isPassed = wp.status === 'passed';
                  const isCurrent = wp.status === 'current';
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="h-1.5 rounded-full overflow-hidden bg-gray-700">
                        <div
                          className={`h-full transition-all duration-500 ${
                            isPassed
                              ? 'bg-emerald-400 w-full'
                              : isCurrent
                              ? 'bg-amber-400 w-3/4 animate-pulse'
                              : 'w-0'
                          }`}
                        />
                      </div>
                      <p className={`text-[10px] font-bold truncate ${isCurrent ? 'text-amber-300' : isPassed ? 'text-gray-300' : 'text-gray-500'}`}>
                        {wp.title}
                      </p>
                      <p className="text-[9px] text-gray-400 truncate">{wp.time}</p>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-gray-700/60 text-xs">
                <div className="flex items-center gap-1.5 text-gray-300 truncate">
                  <MapPin className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">Destination: <strong>{order.customer_address}</strong></span>
                </div>
              </div>
            </div>
          </div>

          {/* Delivery OTP Security Reminder */}
          {Boolean(order.delivery_otp) && (
            <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <p className="font-bold">Contactless Handover & OTP Verification</p>
                <p className="text-amber-800/90 mt-0.5 leading-relaxed">
                  Please verify your produce crates upon arrival. Share the 4-digit code (<strong>{order.delivery_otp}</strong>) with rider {order.rider_name ? `(${order.rider_name})` : ''} only when handed over.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Detailed Vertical Milestone Tracker */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-extrabold text-gray-900 text-base">Timeline & Milestones</h3>
          <span className="text-xs text-gray-400">
            Updated {formatDate(order.updated_at || order.created_at)}
          </span>
        </div>

        <div className="space-y-6 relative pl-2">
          {TRACKING_STEPS.map((step, index) => {
            const isCompleted = index < safeCurrentIndex;
            const isCurrent = index === safeCurrentIndex;
            const StepIcon = step.icon;

            return (
              <div key={step.key} className="relative flex items-start gap-4 group">
                {/* Vertical connecting line */}
                {index < TRACKING_STEPS.length - 1 && (
                  <div
                    className={`absolute left-4 top-8 -bottom-6 w-0.5 transition-colors duration-500 ${
                      isCompleted ? 'bg-emerald-500' : 'bg-gray-200'
                    }`}
                  />
                )}

                {/* Status icon node */}
                <div
                  className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-all duration-300 ${
                    isCompleted
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/30'
                      : isCurrent
                      ? 'bg-emerald-50 text-emerald-700 ring-2 ring-emerald-600 font-bold'
                      : 'bg-gray-100 text-gray-400'
                  }`}
                >
                  {isCompleted ? (
                    <Check className="h-4 w-4 stroke-[2.5]" />
                  ) : (
                    <StepIcon className="h-4 w-4" />
                  )}
                </div>

                {/* Milestone Details */}
                <div className="flex-1 min-w-0 pt-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4
                      className={`text-sm font-bold tracking-tight ${
                        isCurrent
                          ? 'text-emerald-900 font-extrabold'
                          : isCompleted
                          ? 'text-gray-900'
                          : 'text-gray-400'
                      }`}
                    >
                      {step.title}
                    </h4>

                    {isCurrent && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
                        In Progress
                      </span>
                    )}

                    {isCompleted && (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Completed
                      </span>
                    )}
                  </div>

                  <p
                    className={`text-xs mt-1 leading-relaxed ${
                      isCurrent
                        ? 'text-gray-700 font-medium'
                        : isCompleted
                        ? 'text-gray-500'
                        : 'text-gray-400'
                    }`}
                  >
                    {step.description}
                  </p>

                  {/* Contextual extras for active steps */}
                  {isCurrent && step.key === 'out_for_delivery' && (
                    <div className="mt-3 rounded-xl bg-emerald-50/70 border border-emerald-200/60 p-3 text-xs text-emerald-900 space-y-2 animate-fade-in">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold flex items-center gap-1.5">
                          <Bike className="h-4 w-4 text-emerald-600" />
                          {partner?.name || 'Delivery Partner'} Dispatched
                        </span>
                        <span className="text-[11px] text-emerald-700 font-bold">
                          {order.estimated_delivery_time || 'Arriving Soon'}
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-800/80">
                        Rider <strong>{order.rider_name || 'Assigned Courier'}</strong> is delivering directly from {store?.name || 'Local Farmer Hub'} to{' '}
                        <strong>{order.customer_address}</strong>.
                      </p>
                    </div>
                  )}

                  {isCurrent && step.key === 'packing' && (
                    <div className="mt-3 rounded-xl bg-amber-50/70 border border-amber-200/60 p-3 text-xs text-amber-900 space-y-1 animate-fade-in">
                      <p className="font-semibold">Sorting & Quality Grading in Progress</p>
                      <p className="text-[11px] text-amber-800/80">
                        Farmers select only fresh, ripe, chemical-residue-checked produce before sealing crates.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
