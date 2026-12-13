export interface Store {
  id: string;
  name: string;
  description: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  store_email: string;
  manager_name: string;
  manager_phone: string;
  upi_id: string;
  logo_url: string;
  banner_url: string;
  free_delivery_above: number;
  delivery_charge: number;
  is_delivery_enabled: boolean;
  is_pickup_enabled: boolean;
  min_order_value: number;
  is_active: boolean;
  google_sheet_id: string;
  store_password: string;
  whatsapp_number: string;
  business_hours: Record<string, string>;
  delivery_radius_km: number;
  rating: number;
  rating_count: number;
  has_processing_units: boolean;
  bulk_sale_enabled: boolean;
  is_delivery_partner_enabled?: boolean;
  delivery_integration_type?: 'none' | 'manual' | 'api_aggregator';
  default_delivery_partner?: string;
  delivery_partner_mode?: 'manual' | 'auto_dispatch' | 'store_fleet';
  delivery_api_provider?: 'losung360' | 'shiprocket' | 'shadowfax' | 'porter' | 'borzo' | 'delhivery' | 'custom';
  delivery_auth_mode?: 'api_key' | 'credentials';
  delivery_api_key?: string;
  delivery_api_secret?: string;
  delivery_api_endpoint?: string;
  delivery_warehouse_id?: number | string;
  delivery_channel_id?: number | string;
  delivery_auto_create_order?: boolean;
  delivery_charge_mode?: 'flat_threshold' | 'cart_tiered' | 'product_based' | 'combined';
  cart_delivery_tiers?: {
    id: string;
    min_cart_value: number;
    max_cart_value: number | null;
    delivery_charge: number;
    label?: string;
  }[];
  is_product_delivery_charge_enabled?: boolean;
  product_delivery_strategy?: 'add_to_cart' | 'max_fee' | 'per_item';
  free_delivery_item_waives_cart_fee?: boolean;
  notify_email_on_payment?: boolean;
  notify_whatsapp_on_payment?: boolean;
  created_at: string;
}


export interface StoreBanner {
  id: string;
  store_id: string;
  title: string;
  subtitle: string;
  bg_color: string;
  image_url?: string;
  product_id?: string;
  badge?: string; // e.g. '🪔 Festive Special', '🌾 Harvest Dhamaka', '🎉 Society Mela'
  discount_text?: string; // e.g. 'Flat 20% OFF', 'Save ₹50'
  coupon_code?: string; // e.g. 'FESTIVE50'
  is_festive?: boolean;
  is_active: boolean;
  created_at: string;
}

export interface SocietyProgramPhoto {
  id: string;
  store_id: string;
  title: string;
  program_name: string;
  description: string;
  image_url: string;
  media_type?: 'photo' | 'video';
  video_url?: string;
  duration_seconds?: number;
  date?: string;
  category: 'harvest_festival' | 'farmer_training' | 'society_meet' | 'procurement' | 'processing';
  is_active: boolean;
  created_at: string;
}

export interface Product {
  id: string;
  store_id: string;
  name: string;
  description: string;
  category: string;
  unit: string;
  price: number;
  mrp: number;
  stock: number;
  image_url: string;
  is_active: boolean;
  is_bulk_available: boolean;
  bulk_price: number;
  bulk_min_qty: number;
  delivery_charge?: number;
  is_free_delivery?: boolean;
  delivery_charge_type?: 'standard' | 'fixed' | 'free';
  created_at: string;
}


export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  pincode: string;
  created_at: string;
}

export interface Order {
  id: string;
  order_number: string;
  store_id: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  customer_pincode: string;
  items_total: number;
  delivery_charge: number;
  convenience_fee?: number;
  payment_platform_fee?: number;
  grand_total: number;
  utr_number: string;
  status: OrderStatus;
  delivery_otp: string;
  notes: string;
  created_at: string;
  updated_at: string;

  // Payment Method & Gateway Fields
  payment_method?: 'razorpay' | 'cashfree' | 'stripe' | 'phonepe' | 'payu' | 'upi_manual';
  payment_status?: 'pending' | 'verified' | 'failed';
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  delivery_payment_mode?: string;

  // Delivery Partner Integration Fields
  delivery_partner?: string;
  tracking_number?: string;
  tracking_url?: string;
  rider_name?: string;
  rider_phone?: string;
  rider_vehicle?: string;
  delivery_partner_status?: string;
  estimated_delivery_time?: string;
  dispatch_timestamp?: string;
  losung360_order_id?: number;
  losung360_shipment_id?: number;
  courier_name?: string;
  awb_number?: string;
  shipping_label_url?: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  unit: string;
  price: number;
  quantity: number;
  line_total: number;
}

export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'packing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Payment Pending',
  accepted: 'Order Accepted',
  packing: 'Packing',
  ready: 'Ready for Pickup',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
};

export const ORDER_STATUS_FLOW: OrderStatus[] = [
  'pending',
  'accepted',
  'packing',
  'ready',
  'out_for_delivery',
  'delivered',
];

export const ORDER_STATUS_COLORS: Record<OrderStatus, string> = {
  pending: 'bg-amber-100 text-amber-700 border-amber-200',
  accepted: 'bg-blue-100 text-blue-700 border-blue-200',
  packing: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  ready: 'bg-teal-100 text-teal-700 border-teal-200',
  out_for_delivery: 'bg-cyan-100 text-cyan-700 border-cyan-200',
  delivered: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface ProcessingUnit {
  id: string;
  store_id: string;
  name: string;
  unit_type: string;
  description: string;
  capacity: string;
  is_active: boolean;
  created_at: string;
}

export interface StoreVideo {
  id: string;
  store_id: string;
  title: string;
  video_url: string;
  thumbnail_url: string;
  duration_seconds: number;
  is_active: boolean;
  sort_order: number;
  created_at: string;
}
