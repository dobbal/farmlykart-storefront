import { useEffect, useState, type ChangeEvent } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Store as StoreIcon,
  FileSpreadsheet,
  RefreshCw,
  CheckCircle2,
  Lock,
  Share2,
  QrCode,
  MessageCircle,
  Star,
  MapPin,
  Clock,
  Phone,
  FileText,
  Upload,
  Factory,
  Loader2,
  Truck,
  Eye,
  AlertCircle,
  Zap,
  Globe,
  KeyRound,
  Image as ImageIcon,
  ExternalLink,
  Award,
  Layers,
  Bell,
  Mail,
  Send,
} from 'lucide-react';
import { supabase, resilientInsert, resilientUpdate } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { formatCurrency } from '@/lib/format';
import { callEdgeFunction } from '@/lib/api';
import { getStoreUrl, buildStoreShareMessage } from '@/lib/share';
import type { Store } from '@/lib/types';
import { LoadingSpinner, EmptyState } from '@/components/Common';
import { ShareSheet } from '@/components/ShareSheet';
import { QRCodeModal } from '@/components/QRCodeModal';
import { BrochureModal } from '@/components/BrochureModal';
import { SocietyProgramManageModal } from '@/components/SocietyProgramManageModal';
import { uploadMarketingAsset } from '@/lib/storage';
import {
  SUPPORTED_DELIVERY_PARTNERS,
  AGGREGATOR_PROVIDERS,
  testDeliveryAggregatorConnection,
  findDeliveryPartner,
} from '@/lib/deliveryPartners';
import {
  getStoreDeliveryConfig,
  saveStoreDeliveryConfig,
  DEFAULT_CART_TIERS,
  type CartDeliveryTier,
  type DeliveryChargeMode,
  type ProductDeliveryFeeStrategy,
} from '@/lib/deliveryPricing';
import {
  getStoreNotificationPrefs,
  saveStoreNotificationPrefs,
  fetchNotificationChannelStatus,
  notifyStoreManagerOnPayment,
  normalizeWhatsAppPhone,
  type NotificationServerStatus,
} from '@/lib/emailService';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_LABELS: Record<string, string> = {
  sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat',
};

export function AdminStoresPage() {
  const { showToast } = useToast();
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Store | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'cover' | null>(null);
  const [syncResult, setSyncResult] = useState<{ message: string; stats?: { created: number; updated: number; skipped: number; total: number }; errors?: string[] } | null>(null);
  const [shareStore, setShareStore] = useState<Store | null>(null);
  const [qrStore, setQrStore] = useState<Store | null>(null);
  const [brochureStore, setBrochureStore] = useState<Store | null>(null);
  const [programStore, setProgramStore] = useState<Store | null>(null);
  const [testingApi, setTestingApi] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<{ success: boolean; message: string; latencyMs?: number; warehouses?: any[] } | null>(null);
  const [availableWarehouses, setAvailableWarehouses] = useState<any[]>([]);
  const [previewZoomImage, setPreviewZoomImage] = useState<{ url: string; title: string } | null>(null);
  const [notifyServerStatus, setNotifyServerStatus] = useState<NotificationServerStatus | null>(null);
  const [sendingTestAlert, setSendingTestAlert] = useState(false);

  const defaultBusinessHours: Record<string, string> = {
    mon: '9:00 AM - 8:00 PM',
    tue: '9:00 AM - 8:00 PM',
    wed: '9:00 AM - 8:00 PM',
    thu: '9:00 AM - 8:00 PM',
    fri: '9:00 AM - 8:00 PM',
    sat: '9:00 AM - 8:00 PM',
    sun: 'Closed',
  };

  const [form, setForm] = useState({
    name: '', description: '', address: '', city: '', state: '',
    pincode: '', phone: '', store_email: '', manager_name: '', manager_phone: '',
    upi_id: '', free_delivery_above: '500', delivery_charge: '25',
    is_delivery_enabled: true, is_pickup_enabled: true, min_order_value: '0',
    google_sheet_id: '', store_password: '', is_active: true,
    logo_url: '', banner_url: '', whatsapp_number: '',
    delivery_radius_km: '0', rating: '0', rating_count: '0',
    has_processing_units: false, bulk_sale_enabled: false,
    is_delivery_partner_enabled: false,
    delivery_integration_type: 'manual' as 'none' | 'manual' | 'api_aggregator',
    default_delivery_partner: 'losung360',
    delivery_partner_mode: 'manual' as 'manual' | 'auto_dispatch' | 'store_fleet',
    delivery_api_provider: 'losung360' as 'losung360' | 'shiprocket' | 'shadowfax' | 'porter' | 'borzo' | 'delhivery' | 'custom',
    delivery_auth_mode: 'api_key' as 'api_key' | 'credentials',
    delivery_api_key: '',
    delivery_api_secret: '',
    delivery_api_endpoint: 'https://appapi.losung360.com/external/v1',
    delivery_warehouse_id: '',
    delivery_channel_id: '1',
    delivery_auto_create_order: false,
    business_hours: { ...defaultBusinessHours } as Record<string, string>,
    // Advanced Delivery Pricing Configuration
    delivery_charge_mode: 'cart_tiered' as DeliveryChargeMode,
    cart_delivery_tiers: [...DEFAULT_CART_TIERS] as CartDeliveryTier[],
    is_product_delivery_charge_enabled: true,
    product_delivery_strategy: 'add_to_cart' as ProductDeliveryFeeStrategy,
    free_delivery_item_waives_cart_fee: false,
    // Automatic payment notification preferences
    notify_email_on_payment: true,
    notify_whatsapp_on_payment: true,
  });

  useEffect(() => {
    loadStores();
  }, []);

  const loadStores = async () => {
    setLoading(true);
    const { data, error } = await supabase.from('stores').select('*').order('name');
    if (error) console.error('Error loading stores:', error);
    setStores(data || []);
    setLoading(false);
  };

  const openAdd = () => {
    setEditing(null);
    setApiTestResult(null);
    setAvailableWarehouses([]);
    setForm({
      name: '', description: '', address: '', city: '', state: '',
      pincode: '', phone: '', store_email: '', manager_name: '', manager_phone: '',
      upi_id: '', free_delivery_above: '500', delivery_charge: '25',
      is_delivery_enabled: true, is_pickup_enabled: true, min_order_value: '0',
      google_sheet_id: '', store_password: '', is_active: true,
      logo_url: '', banner_url: '', whatsapp_number: '',
      delivery_radius_km: '0', rating: '0', rating_count: '0',
      has_processing_units: false, bulk_sale_enabled: false,
      is_delivery_partner_enabled: false,
      delivery_integration_type: 'api_aggregator',
      default_delivery_partner: 'losung360',
      delivery_partner_mode: 'manual',
      delivery_api_provider: 'losung360',
      delivery_auth_mode: 'api_key',
      delivery_api_key: '',
      delivery_api_secret: '',
      delivery_api_endpoint: 'https://appapi.losung360.com/external/v1',
      delivery_warehouse_id: '',
      delivery_channel_id: '1',
      delivery_auto_create_order: false,
      business_hours: { ...defaultBusinessHours },
      delivery_charge_mode: 'cart_tiered',
      cart_delivery_tiers: JSON.parse(JSON.stringify(DEFAULT_CART_TIERS)),
      is_product_delivery_charge_enabled: true,
      product_delivery_strategy: 'add_to_cart',
      free_delivery_item_waives_cart_fee: false,
      notify_email_on_payment: true,
      notify_whatsapp_on_payment: true,
    });
    fetchNotificationChannelStatus().then(setNotifyServerStatus);
    setShowModal(true);
  };

  const openEdit = (store: Store) => {
    setEditing(store);
    setApiTestResult(null);
    setAvailableWarehouses([]);
    const hasPartner = store.is_delivery_partner_enabled !== undefined
      ? store.is_delivery_partner_enabled
      : Boolean(store.default_delivery_partner || store.delivery_api_key);

    const integrationType = store.delivery_integration_type || (store.delivery_api_key ? 'api_aggregator' : 'manual');
    const deliveryConfig = getStoreDeliveryConfig(store);
    const notifyPrefs = getStoreNotificationPrefs(store);

    setForm({
      name: store.name,
      description: store.description,
      address: store.address,
      city: store.city,
      state: store.state,
      pincode: store.pincode,
      phone: store.phone,
      store_email: store.store_email || '',
      manager_name: store.manager_name,
      manager_phone: store.manager_phone,
      upi_id: store.upi_id,
      free_delivery_above: String(store.free_delivery_above),
      delivery_charge: String(store.delivery_charge),
      is_delivery_enabled: store.is_delivery_enabled,
      is_pickup_enabled: store.is_pickup_enabled,
      min_order_value: String(store.min_order_value),
      google_sheet_id: store.google_sheet_id || '',
      store_password: store.store_password || '',
      is_active: store.is_active,
      logo_url: store.logo_url || '',
      banner_url: store.banner_url || '',
      whatsapp_number: store.whatsapp_number || '',
      delivery_radius_km: String(store.delivery_radius_km || 0),
      rating: String(store.rating || 0),
      rating_count: String(store.rating_count || 0),
      has_processing_units: store.has_processing_units || false,
      bulk_sale_enabled: store.bulk_sale_enabled || false,
      is_delivery_partner_enabled: hasPartner,
      delivery_integration_type: integrationType,
      default_delivery_partner: store.default_delivery_partner || 'losung360',
      delivery_partner_mode: store.delivery_partner_mode || 'manual',
      delivery_api_provider: store.delivery_api_provider || 'losung360',
      delivery_auth_mode: (store.delivery_auth_mode || (store.delivery_api_secret ? 'credentials' : 'api_key')) as 'api_key' | 'credentials',
      delivery_api_key: store.delivery_api_key || '',
      delivery_api_secret: store.delivery_api_secret || '',
      delivery_api_endpoint: store.delivery_api_endpoint || 'https://appapi.losung360.com/external/v1',
      delivery_warehouse_id: String(store.delivery_warehouse_id || ''),
      delivery_channel_id: String(store.delivery_channel_id || '1'),
      delivery_auto_create_order: store.delivery_auto_create_order ?? false,
      business_hours: { ...defaultBusinessHours, ...(store.business_hours || {}) },
      delivery_charge_mode: deliveryConfig.delivery_charge_mode,
      cart_delivery_tiers: JSON.parse(JSON.stringify(deliveryConfig.cart_delivery_tiers)),
      is_product_delivery_charge_enabled: deliveryConfig.is_product_delivery_charge_enabled,
      product_delivery_strategy: deliveryConfig.product_delivery_strategy,
      free_delivery_item_waives_cart_fee: deliveryConfig.free_delivery_item_waives_cart_fee,
      notify_email_on_payment: notifyPrefs.emailEnabled,
      notify_whatsapp_on_payment: notifyPrefs.whatsappEnabled,
    });
    fetchNotificationChannelStatus().then(setNotifyServerStatus);
    setShowModal(true);
  };

  const handleAssetUpload = async (event: ChangeEvent<HTMLInputElement>, field: 'logo_url' | 'banner_url') => {
    const file = event.target.files?.[0];
    if (!file) return;

    const assetType = field === 'logo_url' ? 'logo' : 'cover';
    setUploadingAsset(assetType);
    try {
      const url = await uploadMarketingAsset(file, 'stores');
      setForm((current) => ({ ...current, [field]: url }));
      showToast(`${assetType === 'logo' ? 'Logo' : 'Cover photo'} uploaded successfully`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not upload the image', 'error');
    } finally {
      setUploadingAsset(null);
      event.target.value = '';
    }
  };

  const handleTestAggregatorApi = async () => {
    setTestingApi(true);
    setApiTestResult(null);
    try {
      const res = await testDeliveryAggregatorConnection({
        provider: form.delivery_api_provider,
        apiKey: form.delivery_api_key,
        apiSecret: form.delivery_api_secret,
        apiEndpoint: form.delivery_api_endpoint,
      });
      setApiTestResult(res);
      if (res.warehouses && res.warehouses.length > 0) {
        setAvailableWarehouses(res.warehouses);
        if (!form.delivery_warehouse_id) {
          setForm((prev) => ({ ...prev, delivery_warehouse_id: String(res.warehouses![0].id) }));
        }
      }
      if (res.success) {
        showToast(res.message);
      } else {
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      const msg = err.message || 'API connection test failed';
      setApiTestResult({ success: false, message: msg });
      showToast(msg, 'error');
    } finally {
      setTestingApi(false);
    }
  };

  const [checkingServiceability, setCheckingServiceability] = useState(false);
  const [servicePincode, setServicePincode] = useState('');
  const [serviceResult, setServiceResult] = useState<{ ok: boolean; couriers?: any[]; error?: string } | null>(null);

  const handleCheckServiceability = async () => {
    if (!servicePincode.trim()) {
      showToast('Please enter a destination pincode to check', 'error');
      return;
    }
    setCheckingServiceability(true);
    setServiceResult(null);
    try {
      const { checkLosung360Serviceability } = await import('@/lib/losung360');
      const pickupPin = form.pincode.trim() || '400001';
      const res = await checkLosung360Serviceability({
        pickupPincode: pickupPin,
        deliveryPincode: servicePincode.trim(),
        weightKg: 1.5,
        credentials: {
          api_key: form.delivery_api_key.trim(),
          email_id: form.delivery_api_key.trim(),
          password: form.delivery_api_secret.trim(),
          endpoint: form.delivery_api_endpoint.trim(),
        },
      });
      setServiceResult(res);
      if (res.ok) {
        showToast(`Serviceability check complete (${res.couriers?.length || 0} couriers found)`);
      } else {
        showToast(res.error || 'Pincode not serviceable', 'error');
      }
    } catch (err: any) {
      setServiceResult({ ok: false, error: err?.message || 'Check failed' });
    } finally {
      setCheckingServiceability(false);
    }
  };

  const handleAddCartTier = () => {
    const currentTiers = form.cart_delivery_tiers || [];
    const lastTier = currentTiers[currentTiers.length - 1];
    const newMin = lastTier && lastTier.max_cart_value !== null ? lastTier.max_cart_value : 500;
    setForm({
      ...form,
      cart_delivery_tiers: [
        ...currentTiers,
        {
          id: `tier_${Date.now()}`,
          min_cart_value: newMin,
          max_cart_value: null,
          delivery_charge: 0,
          label: `Orders ₹${newMin}+`,
        },
      ],
    });
  };

  const handleUpdateCartTier = (index: number, updates: Partial<CartDeliveryTier>) => {
    const updated = [...(form.cart_delivery_tiers || [])];
    updated[index] = { ...updated[index], ...updates };
    setForm({ ...form, cart_delivery_tiers: updated });
  };

  const handleRemoveCartTier = (index: number) => {
    if ((form.cart_delivery_tiers || []).length <= 1) {
      showToast('Store must have at least one delivery tier', 'error');
      return;
    }
    const updated = form.cart_delivery_tiers.filter((_, i) => i !== index);
    setForm({ ...form, cart_delivery_tiers: updated });
  };

  const handleResetStandardTiers = () => {
    setForm({
      ...form,
      cart_delivery_tiers: JSON.parse(JSON.stringify(DEFAULT_CART_TIERS)),
    });
    showToast('Standard 3-Tier delivery slabs applied');
  };

  const handleSendTestPaymentAlert = async () => {
    const targetEmail = form.store_email.trim();
    const targetWhatsApp = normalizeWhatsAppPhone(form.whatsapp_number || form.manager_phone || form.phone);
    if (!targetEmail && !targetWhatsApp) {
      showToast('Enter a Store Email or WhatsApp/Manager phone number first', 'error');
      return;
    }

    setSendingTestAlert(true);
    try {
      const testStore: Store = {
        ...(editing || ({} as Store)),
        id: editing?.id || 'test-store',
        name: form.name.trim() || 'FarmlyKart Store',
        description: form.description.trim(),
        address: form.address.trim() || 'Store Address',
        city: form.city.trim(),
        state: form.state.trim(),
        pincode: form.pincode.trim(),
        phone: form.phone.trim(),
        store_email: targetEmail,
        manager_name: form.manager_name.trim() || 'Store Manager',
        manager_phone: form.manager_phone.trim(),
        whatsapp_number: form.whatsapp_number.trim(),
        upi_id: form.upi_id.trim() || 'store@upi',
        free_delivery_above: Number(form.free_delivery_above) || 500,
        delivery_charge: Number(form.delivery_charge) || 25,
        is_delivery_enabled: form.is_delivery_enabled,
        is_pickup_enabled: false,
        min_order_value: Number(form.min_order_value) || 0,
        is_active: form.is_active,
        logo_url: form.logo_url.trim(),
        banner_url: form.banner_url.trim(),
        delivery_radius_km: Number(form.delivery_radius_km) || 0,
        rating: Number(form.rating) || 0,
        rating_count: Number(form.rating_count) || 0,
        business_hours: form.business_hours,
        created_at: editing?.created_at || new Date().toISOString(),
        notify_email_on_payment: form.notify_email_on_payment,
        notify_whatsapp_on_payment: form.notify_whatsapp_on_payment,
      };

      const res = await notifyStoreManagerOnPayment({
        order: {
          id: `test_${Date.now()}`,
          order_number: `TEST-${Math.floor(1000 + Math.random() * 9000)}`,
          customer_name: 'Test Customer',
          customer_phone: '9876543210',
          customer_address: '12, Sample Street, Test Locality',
          customer_pincode: form.pincode.trim() || '560001',
          items_total: 450,
          delivery_charge: 0,
          grand_total: 450,
          utr_number: '412345678901',
          delivery_otp: '4829',
        },
        store: testStore,
        items: [{ product: { name: 'Organic Farm Basket (Test)', price: 450, unit: 'pack' }, quantity: 1 }],
        utr: '412345678901',
        isTest: true,
        overrideChannels: {
          emailEnabled: form.notify_email_on_payment,
          whatsappEnabled: form.notify_whatsapp_on_payment,
        },
      });

      const waLabel =
        res.whatsapp.status === 'sent'
          ? 'WhatsApp sent'
          : res.whatsapp.status === 'disabled'
            ? 'WhatsApp off'
            : res.whatsapp.status === 'skipped_no_contact'
              ? 'No WA number'
              : 'WhatsApp logged';
      const emailLabel =
        res.email.status === 'sent'
          ? 'Email sent'
          : res.email.status === 'disabled'
            ? 'Email off'
            : res.email.status === 'skipped_no_contact'
              ? 'No email'
              : 'Email logged';

      showToast(`Test Alert: ${waLabel} • ${emailLabel}`);
    } catch {
      showToast('Could not trigger test alert', 'error');
    } finally {
      setSendingTestAlert(false);
    }
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.address.trim()) {
      showToast('Please fill store name and address', 'error');
      return;
    }

    setSaving(true);

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      address: form.address.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      pincode: form.pincode.trim(),
      phone: form.phone.trim(),
      store_email: form.store_email.trim(),
      manager_name: form.manager_name.trim(),
      manager_phone: form.manager_phone.trim(),
      upi_id: form.upi_id.trim() || 'store@upi',
      free_delivery_above: Number(form.free_delivery_above) || 500,
      delivery_charge: Number(form.delivery_charge) || 25,
      is_delivery_enabled: form.is_delivery_enabled,
      is_pickup_enabled: form.is_pickup_enabled,
      min_order_value: Number(form.min_order_value) || 0,
      google_sheet_id: form.google_sheet_id.trim(),
      store_password: form.store_password.trim() || 'store123',
      is_active: form.is_active,
      logo_url: form.logo_url.trim(),
      banner_url: form.banner_url.trim(),
      whatsapp_number: form.whatsapp_number.trim(),
      delivery_radius_km: Number(form.delivery_radius_km) || 0,
      rating: Number(form.rating) || 0,
      rating_count: Number(form.rating_count) || 0,
      has_processing_units: form.has_processing_units,
      bulk_sale_enabled: form.bulk_sale_enabled,
      is_delivery_partner_enabled: form.is_delivery_partner_enabled,
      delivery_integration_type: form.is_delivery_partner_enabled ? form.delivery_integration_type : 'none',
      default_delivery_partner: form.is_delivery_partner_enabled ? form.default_delivery_partner : null,
      delivery_partner_mode: form.delivery_partner_mode,
      delivery_api_provider: form.delivery_api_provider,
      delivery_auth_mode: form.delivery_auth_mode,
      delivery_api_key: form.delivery_api_key.trim(),
      delivery_api_secret: form.delivery_api_secret.trim(),
      delivery_api_endpoint: form.delivery_api_endpoint.trim(),
      delivery_warehouse_id: form.delivery_warehouse_id ? Number(form.delivery_warehouse_id) : undefined,
      delivery_channel_id: form.delivery_channel_id ? Number(form.delivery_channel_id) : 1,
      delivery_auto_create_order: form.delivery_auto_create_order,
      business_hours: form.business_hours,
      delivery_charge_mode: form.delivery_charge_mode,
      cart_delivery_tiers: form.cart_delivery_tiers,
      is_product_delivery_charge_enabled: form.is_product_delivery_charge_enabled,
      product_delivery_strategy: form.product_delivery_strategy,
      free_delivery_item_waives_cart_fee: form.free_delivery_item_waives_cart_fee,
      notify_email_on_payment: form.notify_email_on_payment,
      notify_whatsapp_on_payment: form.notify_whatsapp_on_payment,
    };

    try {
      let savedStoreId = editing?.id;
      if (editing) {
        const { error } = await resilientUpdate('stores', 'id', editing.id, payload);
        if (error) {
          console.error('Failed to update store:', error);
          showToast(error.message || 'Failed to update store', 'error');
          return;
        }
        showToast('Store updated successfully');
      } else {
        const { data: inserted, error } = await resilientInsert('stores', payload);
        if (error) {
          console.error('Failed to add store:', error);
          showToast(error.message || 'Failed to add store', 'error');
          return;
        }
        if (inserted && (inserted as any).id) {
          savedStoreId = (inserted as any).id;
        }
        showToast('Store added successfully');
      }

      if (savedStoreId) {
        saveStoreDeliveryConfig(savedStoreId, {
          delivery_charge_mode: form.delivery_charge_mode,
          cart_delivery_tiers: form.cart_delivery_tiers,
          is_product_delivery_charge_enabled: form.is_product_delivery_charge_enabled,
          product_delivery_strategy: form.product_delivery_strategy,
          free_delivery_item_waives_cart_fee: form.free_delivery_item_waives_cart_fee,
          free_delivery_above: Number(form.free_delivery_above) || 500,
          base_delivery_charge: Number(form.delivery_charge) || 25,
        });
        saveStoreNotificationPrefs(savedStoreId, {
          emailEnabled: form.notify_email_on_payment,
          whatsappEnabled: form.notify_whatsapp_on_payment,
        });
      }

      window.dispatchEvent(new CustomEvent('farmlykart_stores_updated'));

      setShowModal(false);
      await loadStores();
    } catch (err: any) {
      console.error('Store save error:', err);
      showToast(err?.message || 'Error saving store', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this store and all its products?')) return;
    const { error } = await supabase.from('stores').delete().eq('id', id);
    if (error) { showToast('Failed to delete store', 'error'); return; }
    window.dispatchEvent(new CustomEvent('farmlykart_stores_updated'));
    showToast('Store deleted');
    loadStores();
  };

  const handleSyncStores = async () => {
    const linkedStore = stores.find(s => s.google_sheet_id);
    if (!linkedStore?.google_sheet_id) {
      showToast('Link a Google Sheet to any store first (edit a store > Google Sheet ID field).', 'error');
      return;
    }

    setSyncing(true);
    setSyncResult(null);
    try {
      const { ok, data } = await callEdgeFunction('sync-google-sheet', { mode: 'stores', sheetId: linkedStore.google_sheet_id });
      const result = data as Record<string, unknown>;
      if (!ok) {
        setSyncResult({ message: (result.error as string) || 'Sync failed' });
        showToast((result.error as string) || 'Sync failed', 'error');
      } else {
        setSyncResult(result as { message: string; stats?: { created: number; updated: number; skipped: number; total: number }; errors?: string[] });
        showToast(result.message as string || 'Stores synced');
        window.dispatchEvent(new CustomEvent('farmlykart_stores_updated'));
        loadStores();
      }
    } catch {
      showToast('Network error during sync', 'error');
      setSyncResult({ message: 'Network error during sync' });
    }
    setSyncing(false);
  };

  const handleWhatsAppStore = (store: Store) => {
    const waNumber = store.whatsapp_number || store.phone;
    const storeUrl = getStoreUrl(store.name);
    const msg = buildStoreShareMessage(store.name, store.description);
    if (waNumber) {
      const cleanNumber = waNumber.replace(/[^0-9]/g, '');
      const text = encodeURIComponent(`${msg}\n${storeUrl}`);
      window.open(`https://wa.me/${cleanNumber}?text=${text}`, '_blank', 'noopener,noreferrer');
    } else {
      const text = encodeURIComponent(`${msg}\n${storeUrl}`);
      window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
    }
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Stores</h1>
          <p className="text-sm text-gray-400 mt-0.5">{stores.length} stores</p>
        </div>
        <div className="flex gap-2">
          <button onClick={handleSyncStores} disabled={syncing} className="btn-secondary text-sm">
            {syncing ? <><RefreshCw className="h-4 w-4 animate-spin" /> Syncing...</> : <><RefreshCw className="h-4 w-4" /> Sync</>}
          </button>
          <button onClick={openAdd} className="btn-primary text-sm">
            <Plus className="h-4 w-4" /> Add Store
          </button>
        </div>
      </div>

      {syncResult && (
        <div className={`card p-4 mb-4 animate-fade-in ${syncResult.errors ? 'border-amber-200' : 'border-emerald-200'}`}>
          <div className="flex items-start gap-3">
            <CheckCircle2 className={`h-5 w-5 shrink-0 ${syncResult.errors ? 'text-amber-500' : 'text-emerald-600'}`} />
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-900">{syncResult.message}</p>
              {syncResult.stats && (
                <div className="mt-2 flex gap-4 text-xs text-gray-500">
                  <span>New: {syncResult.stats.created}</span>
                  <span>Updated: {syncResult.stats.updated}</span>
                  <span>Skipped: {syncResult.stats.skipped}</span>
                  <span>Total rows: {syncResult.stats.total}</span>
                </div>
              )}
              {syncResult.errors && syncResult.errors.length > 0 && (
                <details className="mt-2">
                  <summary className="text-xs text-amber-600 cursor-pointer">{syncResult.errors.length} error(s)</summary>
                  <ul className="mt-1 space-y-0.5 text-xs text-gray-500">
                    {syncResult.errors.map((e, i) => <li key={i}>• {e}</li>)}
                  </ul>
                </details>
              )}
            </div>
            <button onClick={() => setSyncResult(null)} className="text-gray-300 hover:text-gray-500">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <div className="card p-4 mb-4 border-emerald-100 bg-emerald-50/30">
        <div className="flex items-start gap-3">
          <FileSpreadsheet className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-gray-700">Sync stores from your Google Sheet</p>
            <p className="text-xs text-gray-400 mt-1">
              Add a second tab named "Stores" with columns matching store fields. Click Sync to import or update all stores.
            </p>
          </div>
        </div>
      </div>

      {stores.length === 0 ? (
        <EmptyState icon={StoreIcon} title="No stores yet" subtitle="Add your first store to get started" />
      ) : (
        <div className="space-y-3">
          {stores.map((store) => (
            <div key={store.id} className="card overflow-hidden">
              {/* Cover banner */}
              <div className="relative h-20 bg-gradient-to-br from-emerald-500 to-teal-600 group">
                {store.banner_url && (
                  <img src={store.banner_url} alt="" className="h-full w-full object-cover" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent" />
                {store.banner_url && (
                  <button
                    type="button"
                    onClick={() => setPreviewZoomImage({ url: store.banner_url, title: `${store.name} - Cover Banner` })}
                    className="absolute top-2 right-2 rounded-lg bg-black/60 text-white p-1 hover:bg-black/80 transition backdrop-blur-xs opacity-80 sm:opacity-0 sm:group-hover:opacity-100 flex items-center gap-1 text-[10px] px-1.5"
                    title="Preview full cover banner"
                  >
                    <Eye className="h-3 w-3" />
                    <span>View Cover</span>
                  </button>
                )}
              </div>

              <div className="p-4">
                <div className="flex items-start gap-3">
                  <div className="relative -mt-10 group/logo shrink-0">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border-2 border-white bg-gradient-to-br from-emerald-50 to-emerald-100 text-xl font-bold text-emerald-600 shadow-md overflow-hidden">
                      {store.logo_url ? (
                        <img src={store.logo_url} alt={store.name} className="h-full w-full object-cover" />
                      ) : (
                        store.name[0]
                      )}
                    </div>
                    {store.logo_url && (
                      <button
                        type="button"
                        onClick={() => setPreviewZoomImage({ url: store.logo_url, title: `${store.name} - Logo` })}
                        className="absolute inset-0 rounded-xl bg-black/50 text-white flex items-center justify-center opacity-0 group-hover/logo:opacity-100 transition"
                        title="Preview store logo"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-gray-900 truncate">{store.name}</h3>
                      {store.rating > 0 && (
                        <span className="flex items-center gap-0.5 text-xs font-bold text-amber-600">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          {store.rating.toFixed(1)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 line-clamp-2 mt-0.5">{store.description}</p>
                    <div className="mt-2 space-y-0.5 text-xs text-gray-500">
                      <p className="flex items-center gap-1"><MapPin className="h-3 w-3 shrink-0" />{store.address}, {store.city}, {store.state}</p>
                      {store.whatsapp_number && (
                        <p className="flex items-center gap-1 text-[#25D366]"><MessageCircle className="h-3 w-3 shrink-0" />WhatsApp: {store.whatsapp_number}</p>
                      )}
                      {store.phone && (
                        <p className="flex items-center gap-1"><Phone className="h-3 w-3 shrink-0" />{store.phone}</p>
                      )}
                      <p>UPI: {store.upi_id}</p>
                      {store.delivery_radius_km > 0 && (
                        <p className="flex items-center gap-1"><MapPin className="h-3 w-3 shrink-0" />Delivery radius: {store.delivery_radius_km} km</p>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {store.is_delivery_enabled && <span className="badge bg-emerald-50 text-emerald-600 border-emerald-200">Direct Delivery</span>}
                      {store.is_delivery_partner_enabled || store.default_delivery_partner || store.delivery_api_key ? (
                        store.delivery_integration_type === 'api_aggregator' || store.delivery_api_key ? (
                          <span className="badge bg-purple-50 text-purple-700 border-purple-200 flex items-center gap-1 font-semibold">
                            <KeyRound className="h-3 w-3 text-purple-600" />
                            API Key: {AGGREGATOR_PROVIDERS.find((p) => p.id === store.delivery_api_provider)?.shortName || store.delivery_api_provider || 'Losung360'}
                          </span>
                        ) : (
                          <span className="badge bg-purple-50 text-purple-700 border-purple-200 flex items-center gap-1 font-medium">
                            <Truck className="h-3 w-3" />
                            {findDeliveryPartner(store.default_delivery_partner || '')?.shortName || store.default_delivery_partner || 'Partner Fleet'}
                          </span>
                        )
                      ) : (
                        <span className="badge bg-gray-50 text-gray-500 border-gray-200 text-[10px]">
                          In-House Logistics
                        </span>
                      )}
                      {store.min_order_value > 0 && <span className="text-[10px] text-gray-400">Min: {formatCurrency(store.min_order_value)}</span>}
                      {store.google_sheet_id && (
                        <span className="flex items-center gap-1 text-[10px] text-emerald-600 font-medium">
                          <FileSpreadsheet className="h-3 w-3" /> Sheet linked
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button onClick={() => openEdit(store)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-50 text-gray-600 hover:bg-gray-100">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button onClick={() => handleDelete(store.id)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-500 hover:bg-rose-100">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Share + QR actions */}
                <div className="mt-3 flex items-center gap-2">
                  <button
                    onClick={() => setShareStore(store)}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition-all hover:bg-emerald-100 active:scale-95"
                  >
                    <Share2 className="h-3.5 w-3.5" /> Share Store
                  </button>
                  <button
                    onClick={() => handleWhatsAppStore(store)}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#25D366]/10 px-3 py-2 text-xs font-semibold text-[#25D366] transition-all hover:bg-[#25D366]/20 active:scale-95"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                  </button>
                  <button
                    onClick={() => setQrStore(store)}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition-all hover:bg-blue-100 active:scale-95"
                  >
                    <QrCode className="h-3.5 w-3.5" /> QR Code
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    onClick={() => setBrochureStore(store)}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700 transition-all hover:bg-amber-100 active:scale-95"
                  >
                    <FileText className="h-3.5 w-3.5" /> Brochure
                  </button>
                  <button
                    onClick={() => setProgramStore(store)}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 transition-all hover:bg-emerald-100 active:scale-95 border border-emerald-200/60"
                    title="Manage store & farming society program photos and short videos"
                  >
                    <Award className="h-3.5 w-3.5 text-emerald-600" /> Society Photos &amp; Videos
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowModal(false)}>
          <div className="card w-full max-w-md max-h-[90vh] overflow-y-auto p-5 animate-scale-in" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-gray-900">{editing ? 'Edit Store' : 'Add Store'}</h2>
              <button onClick={() => setShowModal(false)} className="text-gray-400">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700">Store Name *</label>
                <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field mt-1" />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Description / About</label>
                <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="input-field mt-1" rows={3} placeholder="Tell customers about your store, farming society, farmers..." />
              </div>
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-gray-700">Store branding</p>
                  <span className="text-[11px] text-emerald-700 font-medium">Live Photo Preview</span>
                </div>
                <p className="mt-1 text-xs leading-5 text-gray-500">Upload or paste URLs for store logo and cover banner. Click preview to inspect.</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-gray-600 flex items-center justify-between">
                      <span>Logo (square 1:1)</span>
                      {form.logo_url && (
                        <button
                          type="button"
                          onClick={() => setPreviewZoomImage({ url: form.logo_url, title: `${form.name || 'Store'} - Logo Photo` })}
                          className="text-[11px] text-emerald-700 hover:underline flex items-center gap-0.5"
                        >
                          <Eye className="h-3 w-3" /> Preview
                        </button>
                      )}
                    </label>
                    <label className="mt-1.5 flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingAsset === 'logo' ? 'Uploading...' : 'Upload logo'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => handleAssetUpload(event, 'logo_url')} disabled={uploadingAsset !== null} />
                    </label>
                    <input type="url" value={form.logo_url} onChange={(e) => setForm({ ...form, logo_url: e.target.value })} className="input-field mt-1.5 text-xs" placeholder="Or paste logo URL" />

                    {/* Logo Visual Preview Box */}
                    {form.logo_url && (
                      <div className="mt-2 flex items-center gap-2 p-1.5 rounded-lg bg-white border border-emerald-200 shadow-2xs">
                        <img
                          src={form.logo_url}
                          alt="Logo preview"
                          className="h-10 w-10 rounded-md object-cover border border-gray-100 shrink-0 cursor-pointer hover:opacity-90"
                          onClick={() => setPreviewZoomImage({ url: form.logo_url, title: `${form.name || 'Store'} - Logo Photo` })}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-bold text-gray-800 truncate">Logo ready</p>
                          <p className="text-[10px] text-gray-400">Square store icon</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewZoomImage({ url: form.logo_url, title: `${form.name || 'Store'} - Logo Photo` })}
                          className="p-1 text-gray-500 hover:text-emerald-700 rounded-md hover:bg-gray-100 transition"
                          title="Preview full photo"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, logo_url: '' })}
                          className="p-1 text-gray-400 hover:text-rose-600 rounded-md hover:bg-rose-50 transition"
                          title="Remove photo"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-gray-600 flex items-center justify-between">
                      <span>Cover (wide 16:9)</span>
                      {form.banner_url && (
                        <button
                          type="button"
                          onClick={() => setPreviewZoomImage({ url: form.banner_url, title: `${form.name || 'Store'} - Cover Banner` })}
                          className="text-[11px] text-emerald-700 hover:underline flex items-center gap-0.5"
                        >
                          <Eye className="h-3 w-3" /> Preview
                        </button>
                      )}
                    </label>
                    <label className="mt-1.5 flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingAsset === 'cover' ? 'Uploading...' : 'Upload cover'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => handleAssetUpload(event, 'banner_url')} disabled={uploadingAsset !== null} />
                    </label>
                    <input type="url" value={form.banner_url} onChange={(e) => setForm({ ...form, banner_url: e.target.value })} className="input-field mt-1.5 text-xs" placeholder="Or paste cover URL" />

                    {/* Cover Visual Preview Box */}
                    {form.banner_url && (
                      <div className="mt-2 rounded-lg bg-white border border-emerald-200 overflow-hidden shadow-2xs">
                        <div
                          className="relative h-12 w-full cursor-pointer group/cover"
                          onClick={() => setPreviewZoomImage({ url: form.banner_url, title: `${form.name || 'Store'} - Cover Banner` })}
                        >
                          <img
                            src={form.banner_url}
                            alt="Cover preview"
                            className="h-full w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/30 opacity-0 group-hover/cover:opacity-100 transition flex items-center justify-center text-white text-[10px] font-medium gap-1">
                            <Eye className="h-3 w-3" /> Zoom
                          </div>
                        </div>
                        <div className="p-1 px-1.5 flex items-center justify-between text-[10px] text-gray-500 bg-gray-50">
                          <span className="truncate">Cover banner</span>
                          <button
                            type="button"
                            onClick={() => setForm({ ...form, banner_url: '' })}
                            className="text-gray-400 hover:text-rose-600 p-0.5"
                            title="Remove cover"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Address *</label>
                <textarea value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="input-field mt-1" rows={2} />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">City</label>
                  <input type="text" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="input-field mt-1" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">State</label>
                  <input type="text" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="input-field mt-1" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Pincode</label>
                  <input type="text" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} className="input-field mt-1" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">Store Phone</label>
                  <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input-field mt-1" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">WhatsApp Number</label>
                  <input type="tel" value={form.whatsapp_number} onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })} className="input-field mt-1" placeholder="e.g. 919876543210" />
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Order management email</label>
                <input type="email" value={form.store_email} onChange={(e) => setForm({ ...form, store_email: e.target.value })} className="input-field mt-1" placeholder="orders@yourstore.com" />
                <p className="mt-1 text-xs text-gray-400">Used for prefilled order updates from the admin order screen.</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">UPI ID</label>
                  <input type="text" value={form.upi_id} onChange={(e) => setForm({ ...form, upi_id: e.target.value })} className="input-field mt-1" placeholder="store@upi" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Delivery Radius (km)</label>
                  <input type="number" value={form.delivery_radius_km} onChange={(e) => setForm({ ...form, delivery_radius_km: e.target.value })} className="input-field mt-1" placeholder="0 = no limit" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">Manager Name</label>
                  <input type="text" value={form.manager_name} onChange={(e) => setForm({ ...form, manager_name: e.target.value })} className="input-field mt-1" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Manager Phone</label>
                  <input type="tel" value={form.manager_phone} onChange={(e) => setForm({ ...form, manager_phone: e.target.value })} className="input-field mt-1" />
                </div>
              </div>

              {/* Automatic Payment Alerts (WhatsApp & Email) */}
              <div className="rounded-2xl border-2 border-indigo-100 bg-gradient-to-br from-indigo-50/50 via-white to-emerald-50/40 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
                      <Bell className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-gray-900">Automatic Payment Alerts</h3>
                      <p className="text-xs text-gray-500">Auto-notify store manager via WhatsApp &amp; Email on customer payment</p>
                    </div>
                  </div>
                </div>

                {/* Server Gateway Readiness Badges */}
                <div className="flex flex-wrap gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                      notifyServerStatus?.whatsappConfigured
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    <MessageCircle className="h-3 w-3" />
                    {notifyServerStatus?.whatsappConfigured
                      ? `WhatsApp Gateway: ${notifyServerStatus.whatsappProvider}`
                      : 'WhatsApp Gateway: Needs Server Key'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                      notifyServerStatus?.emailConfigured
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    <Mail className="h-3 w-3" />
                    {notifyServerStatus?.emailConfigured
                      ? `Email Gateway: ${notifyServerStatus.emailProvider}`
                      : 'Email Gateway: Needs Server Key'}
                  </span>
                </div>

                {/* Per-Store Channel Toggles */}
                <div className="space-y-2 rounded-xl border border-gray-100 bg-white p-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.notify_whatsapp_on_payment}
                      onChange={(e) => setForm({ ...form, notify_whatsapp_on_payment: e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-gray-900">Auto-send WhatsApp alert on customer payment</p>
                      <p className="text-[11px] text-gray-500 truncate">
                        Target: {normalizeWhatsAppPhone(form.whatsapp_number || form.manager_phone || form.phone) ? `+${normalizeWhatsAppPhone(form.whatsapp_number || form.manager_phone || form.phone)}` : 'Add WhatsApp / Manager / Store phone above'}
                      </p>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer pt-2 border-t border-gray-100">
                    <input
                      type="checkbox"
                      checked={form.notify_email_on_payment}
                      onChange={(e) => setForm({ ...form, notify_email_on_payment: e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-gray-900">Auto-send Email alert on customer payment</p>
                      <p className="text-[11px] text-gray-500 truncate">
                        Target: {form.store_email.trim() || 'Add Order management email above'}
                      </p>
                    </div>
                  </label>
                </div>

                {(!notifyServerStatus?.emailConfigured || !notifyServerStatus?.whatsappConfigured) && (
                  <p className="text-[11px] leading-relaxed text-gray-500 bg-gray-50 rounded-lg px-2.5 py-2 border border-gray-100">
                    Add server secrets (<code className="font-mono text-[10px]">RESEND_API_KEY</code> / <code className="font-mono text-[10px]">BREVO_API_KEY</code> / <code className="font-mono text-[10px]">EMAIL_WEBHOOK_URL</code> and <code className="font-mono text-[10px]">WHATSAPP_CLOUD_TOKEN</code> + <code className="font-mono text-[10px]">WHATSAPP_PHONE_NUMBER_ID</code> / <code className="font-mono text-[10px]">TWILIO_*</code> / <code className="font-mono text-[10px]">WHATSAPP_WEBHOOK_URL</code>) in environment Secrets for hands-free background delivery.
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleSendTestPaymentAlert}
                  disabled={sendingTestAlert}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 px-3 py-2 text-xs font-bold text-white shadow-xs transition active:scale-[0.99]"
                >
                  {sendingTestAlert ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Sending Test Alert...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      Send Test Payment Alert (WhatsApp &amp; Email)
                    </>
                  )}
                </button>
              </div>
              {/* Delivery Pricing Engine: Product-wise & Cart Price-wise */}
              <div className="rounded-2xl border-2 border-emerald-100 bg-gradient-to-br from-emerald-50/50 via-white to-teal-50/30 p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-xs">
                      <Truck className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-gray-900">Delivery Charges & Pricing Slabs</h3>
                      <p className="text-xs text-gray-500">Configure cart price slabs and product-level delivery charges</p>
                    </div>
                  </div>
                </div>

                {/* Calculation Mode Selector */}
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-gray-600 block mb-1.5">
                    Calculation Strategy Mode
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      {
                        mode: 'cart_tiered' as DeliveryChargeMode,
                        title: 'Cart Price Slabs',
                        desc: 'Tiers based on cart total (e.g. <₹200 = ₹40, ₹500+ = Free)',
                      },
                      {
                        mode: 'combined' as DeliveryChargeMode,
                        title: 'Cart Slabs + Product Fees',
                        desc: 'Cart tier fee + extra handling on bulky/fragile items',
                      },
                      {
                        mode: 'flat_threshold' as DeliveryChargeMode,
                        title: 'Flat + Free Above',
                        desc: 'Standard fee with a single free delivery threshold',
                      },
                      {
                        mode: 'product_based' as DeliveryChargeMode,
                        title: 'Product-Only Fees',
                        desc: 'Only products with assigned delivery charges incur fees',
                      },
                    ].map((item) => (
                      <button
                        key={item.mode}
                        type="button"
                        onClick={() => setForm({ ...form, delivery_charge_mode: item.mode })}
                        className={`text-left p-2.5 rounded-xl border transition-all ${
                          form.delivery_charge_mode === item.mode
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500'
                            : 'border-gray-200 bg-white hover:border-gray-300 text-gray-700'
                        }`}
                      >
                        <p className="text-xs font-bold">{item.title}</p>
                        <p className="text-[11px] text-gray-500 leading-tight mt-0.5">{item.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Slabs Editor for cart_tiered and combined */}
                {(form.delivery_charge_mode === 'cart_tiered' || form.delivery_charge_mode === 'combined') && (
                  <div className="space-y-3 rounded-xl border border-emerald-200/80 bg-white p-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                          <Layers className="h-3.5 w-3.5 text-emerald-600" />
                          Cart Value Price Slabs
                        </p>
                        <p className="text-[11px] text-gray-500">
                          Customer pays fee based on total order items value
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleResetStandardTiers}
                          className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 bg-emerald-50 px-2 py-1 rounded-md transition"
                          title="Restore default 3 tiers (<₹200: ₹40, ₹200-499: ₹25, ₹500+: FREE)"
                        >
                          Reset Default Slabs
                        </button>
                        <button
                          type="button"
                          onClick={handleAddCartTier}
                          className="text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 rounded-md transition flex items-center gap-1"
                        >
                          <Plus className="h-3 w-3" /> Add Slab
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {(form.cart_delivery_tiers || []).map((tier, idx) => (
                        <div
                          key={tier.id || idx}
                          className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-lg border border-gray-100 bg-gray-50/70 p-2 text-xs"
                        >
                          <div className="w-6 shrink-0 text-center font-bold text-gray-400">
                            #{idx + 1}
                          </div>
                          <div className="flex-1 min-w-[100px]">
                            <label className="text-[10px] text-gray-500 block">Min Cart (₹)</label>
                            <input
                              type="number"
                              min="0"
                              value={tier.min_cart_value}
                              onChange={(e) =>
                                handleUpdateCartTier(idx, { min_cart_value: Number(e.target.value) || 0 })
                              }
                              className="input-field !py-1 text-xs"
                              placeholder="0"
                            />
                          </div>
                          <div className="flex-1 min-w-[100px]">
                            <label className="text-[10px] text-gray-500 block">Max Cart (₹ or null)</label>
                            <input
                              type="number"
                              min="0"
                              value={tier.max_cart_value ?? ''}
                              onChange={(e) =>
                                handleUpdateCartTier(idx, {
                                  max_cart_value: e.target.value === '' ? null : Number(e.target.value),
                                })
                              }
                              className="input-field !py-1 text-xs"
                              placeholder="No limit (∞)"
                            />
                          </div>
                          <div className="flex-1 min-w-[90px]">
                            <label className="text-[10px] text-gray-500 block">Delivery Fee (₹)</label>
                            <input
                              type="number"
                              min="0"
                              value={tier.delivery_charge}
                              onChange={(e) =>
                                handleUpdateCartTier(idx, { delivery_charge: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className={`input-field !py-1 text-xs font-bold ${
                                tier.delivery_charge === 0 ? 'text-emerald-700' : 'text-gray-900'
                              }`}
                              placeholder="0 for FREE"
                            />
                          </div>
                          <div className="flex-1 min-w-[110px]">
                            <label className="text-[10px] text-gray-500 block">Label</label>
                            <input
                              type="text"
                              value={tier.label || ''}
                              onChange={(e) =>
                                handleUpdateCartTier(idx, { label: e.target.value })
                              }
                              className="input-field !py-1 text-xs"
                              placeholder="e.g. Free Delivery"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveCartTier(idx)}
                            className="mt-3.5 p-1 text-gray-400 hover:text-rose-500 transition"
                            title="Remove tier"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Quick summary preview */}
                    <div className="rounded-lg bg-emerald-50/60 p-2 text-[11px] text-emerald-900 flex flex-wrap gap-2 items-center">
                      <span className="font-semibold">Summary Preview:</span>
                      {(form.cart_delivery_tiers || []).map((t, i) => (
                        <span key={i} className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 border border-emerald-200">
                          <span>₹{t.min_cart_value}–{t.max_cart_value === null ? '∞' : `₹${t.max_cart_value}`}:</span>
                          <span className="font-bold">{t.delivery_charge === 0 ? 'FREE' : `₹${t.delivery_charge}`}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Legacy Flat + Free Threshold inputs */}
                {form.delivery_charge_mode === 'flat_threshold' && (
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-gray-200 bg-white p-3">
                    <div>
                      <label className="text-xs font-semibold text-gray-700">Free Delivery Above (₹)</label>
                      <input
                        type="number"
                        value={form.free_delivery_above}
                        onChange={(e) => setForm({ ...form, free_delivery_above: e.target.value })}
                        className="input-field mt-1 text-xs"
                        placeholder="500"
                      />
                      <p className="text-[10px] text-gray-400 mt-0.5">Orders above this get free delivery</p>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-700">Delivery Charge (₹)</label>
                      <input
                        type="number"
                        value={form.delivery_charge}
                        onChange={(e) => setForm({ ...form, delivery_charge: e.target.value })}
                        className="input-field mt-1 text-xs"
                        placeholder="25"
                      />
                      <p className="text-[10px] text-gray-400 mt-0.5">Base delivery fee for smaller orders</p>
                    </div>
                  </div>
                )}

                {/* Product-Wise Delivery Charges Settings */}
                <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-gray-900">Product-Wise Delivery Charges</p>
                      <p className="text-[11px] text-gray-500">Allow specific items (e.g. 25kg bags, watermelons, oils) to incur extra handling fees or be 100% Free Delivery</p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.is_product_delivery_charge_enabled}
                        onChange={(e) => setForm({ ...form, is_product_delivery_charge_enabled: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                    </label>
                  </div>

                  {form.is_product_delivery_charge_enabled && (
                    <div className="space-y-2.5 pt-2 border-t border-gray-100">
                      <div>
                        <label className="text-xs font-semibold text-gray-700 block mb-1">
                          Multiple Product Fees Strategy
                        </label>
                        <select
                          value={form.product_delivery_strategy}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              product_delivery_strategy: e.target.value as ProductDeliveryFeeStrategy,
                            })
                          }
                          className="input-field text-xs !py-1.5"
                        >
                          <option value="add_to_cart">Add product fee on top of cart delivery fee (Default)</option>
                          <option value="max_fee_wins">Take highest delivery fee (Cart fee vs highest product fee)</option>
                          <option value="per_item">Multiply product fee by item quantity</option>
                        </select>
                      </div>

                      <label className="flex items-start gap-2 text-xs text-gray-700 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={form.free_delivery_item_waives_cart_fee}
                          onChange={(e) =>
                            setForm({ ...form, free_delivery_item_waives_cart_fee: e.target.checked })
                          }
                          className="h-4 w-4 mt-0.5 rounded text-emerald-600"
                        />
                        <span>
                          <strong className="text-gray-900">Free delivery item waives cart fee:</strong> If an order contains any item marked Free Delivery, waive the entire cart delivery fee.
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-semibold text-gray-700">Minimum Order Value (₹)</label>
                  <input
                    type="number"
                    value={form.min_order_value}
                    onChange={(e) => setForm({ ...form, min_order_value: e.target.value })}
                    className="input-field mt-1 text-xs"
                    placeholder="0 = no minimum"
                  />
                  <p className="text-[10px] text-gray-400 mt-0.5">Customers cannot checkout if cart is below this amount</p>
                </div>
              </div>

              {/* Business hours */}
              <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-3">
                <p className="text-sm font-semibold text-gray-700 flex items-center gap-1.5 mb-2">
                  <Clock className="h-4 w-4 text-gray-500" /> Business Hours
                </p>
                <div className="space-y-1.5">
                  {DAY_KEYS.map((day) => (
                    <div key={day} className="flex items-center gap-2">
                      <span className="w-10 text-xs font-medium text-gray-600">{DAY_LABELS[day]}</span>
                      <input
                        type="text"
                        value={form.business_hours[day] || ''}
                        onChange={(e) => setForm({
                          ...form,
                          business_hours: { ...form.business_hours, [day]: e.target.value },
                        })}
                        className="input-field flex-1 !py-2 text-xs"
                        placeholder="e.g. 9:00 AM - 8:00 PM or Closed"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">Rating (0-5)</label>
                  <input type="number" step="0.1" min="0" max="5" value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })} className="input-field mt-1" placeholder="0" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Rating Count</label>
                  <input type="number" min="0" value={form.rating_count} onChange={(e) => setForm({ ...form, rating_count: e.target.value })} className="input-field mt-1" placeholder="0" />
                </div>
              </div>

              <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-3 space-y-2.5">
                <p className="text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                  <Factory className="h-4 w-4 text-gray-500" /> Processing & Bulk Sales
                </p>
                <label className="flex items-center gap-2.5 text-sm text-gray-600 cursor-pointer">
                  <input type="checkbox" checked={form.has_processing_units} onChange={(e) => setForm({ ...form, has_processing_units: e.target.checked })} className="h-4 w-4 rounded text-emerald-600" />
                  This store has processing units (mill, packaging, oil extraction, etc.)
                </label>
                <label className="flex items-center gap-2.5 text-sm text-gray-600 cursor-pointer">
                  <input type="checkbox" checked={form.bulk_sale_enabled} onChange={(e) => setForm({ ...form, bulk_sale_enabled: e.target.checked })} className="h-4 w-4 rounded text-emerald-600" />
                  Enable bulk sales for this store
                </label>
                {form.bulk_sale_enabled && (
                  <p className="text-xs text-gray-400 ml-6">Set bulk pricing on individual products to offer discounted rates for large quantities.</p>
                )}
              </div>

              <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-3 space-y-2">
                <p className="text-sm font-semibold text-gray-700">Fulfillment Model</p>
                <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50/80 p-2 rounded-lg border border-emerald-200">
                  <Truck className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>100% Direct Farm-to-Doorstep Delivery (Store Pickup disabled for pure cooperative delivery).</span>
                </div>
              </div>

              {/* Delivery Partner Integration Settings */}
              <div className="rounded-xl border border-purple-200 bg-purple-50/40 p-3.5 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-600 text-white">
                      <Truck className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-gray-900">Delivery Partner Integration</p>
                      <p className="text-[11px] text-gray-500">Enable logistics fleets or automated carrier APIs</p>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer" title="Toggle delivery partner integration">
                    <input
                      type="checkbox"
                      checked={form.is_delivery_partner_enabled}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          is_delivery_partner_enabled: e.target.checked,
                          delivery_integration_type: e.target.checked
                            ? form.delivery_integration_type === 'none'
                              ? 'manual'
                              : form.delivery_integration_type
                            : 'none',
                        })
                      }
                      className="h-4 w-4 rounded text-purple-600"
                    />
                    <span className="ml-2 text-xs font-semibold text-purple-900">
                      {form.is_delivery_partner_enabled ? 'Opted In' : 'Opted Out'}
                    </span>
                  </label>
                </div>

                {!form.is_delivery_partner_enabled ? (
                  <div className="rounded-lg border border-dashed border-purple-200 bg-white/70 p-3 text-xs text-gray-500 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-purple-400 shrink-0 mt-0.5" />
                    <p>
                      <strong>Delivery Partner Integration is Opted Out:</strong> Deliveries for this store will be fulfilled directly by in-house cooperative farm runners. Turn on the toggle above to connect a logistics partner network or automated carrier API.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 pt-1">
                    {/* Integration Type Switcher */}
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                        Integration Mode
                      </label>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, delivery_integration_type: 'manual' })}
                          className={`p-2.5 rounded-xl text-left border transition ${
                            form.delivery_integration_type === 'manual'
                              ? 'bg-purple-700 text-white border-purple-700 shadow-2xs'
                              : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-bold text-xs">
                            <Truck className="h-3.5 w-3.5" />
                            <span>Manual Logistics</span>
                          </div>
                          <p className={`text-[10px] mt-1 line-clamp-2 ${form.delivery_integration_type === 'manual' ? 'text-purple-100' : 'text-gray-400'}`}>
                            Store coordinator manually assigns riders, phones & vehicles with customer delivery OTP.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => setForm({ ...form, delivery_integration_type: 'api_aggregator' })}
                          className={`p-2.5 rounded-xl text-left border transition ${
                            form.delivery_integration_type === 'api_aggregator'
                              ? 'bg-purple-700 text-white border-purple-700 shadow-2xs'
                              : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-bold text-xs">
                            <Zap className="h-3.5 w-3.5" />
                            <span>Delivery Aggregator API</span>
                          </div>
                          <p className={`text-[10px] mt-1 line-clamp-2 ${form.delivery_integration_type === 'api_aggregator' ? 'text-purple-100' : 'text-gray-400'}`}>
                            Auto-dispatch & waybills via Shiprocket, Shadowfax, Porter, Borzo or Custom Webhook.
                          </p>
                        </button>
                      </div>
                    </div>

                    {/* Mode 1: Manual Logistics Fleet */}
                    {form.delivery_integration_type === 'manual' && (
                      <div className="space-y-3 bg-white/70 p-3 rounded-xl border border-purple-100">
                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">
                            Default Partner Fleet Network
                          </label>
                          <select
                            value={form.default_delivery_partner}
                            onChange={(e) => setForm({ ...form, default_delivery_partner: e.target.value })}
                            className="input-field text-xs font-medium"
                          >
                            {SUPPORTED_DELIVERY_PARTNERS.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.shortName}) - {p.defaultEtaMinutes} min avg ETA
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">
                            Dispatch Confirmation Flow
                          </label>
                          <div className="grid grid-cols-3 gap-1.5 text-xs">
                            {[
                              { id: 'manual', label: 'Manual Review', desc: 'Confirm courier info per order' },
                              { id: 'auto_dispatch', label: 'Auto-Assign', desc: 'Instant dispatch on packing' },
                              { id: 'store_fleet', label: 'Society Fleet', desc: 'Direct Kisan runner team' },
                            ].map((mode) => (
                              <button
                                key={mode.id}
                                type="button"
                                onClick={() => setForm({ ...form, delivery_partner_mode: mode.id as any })}
                                className={`p-2 rounded-lg text-left border transition ${
                                  form.delivery_partner_mode === mode.id
                                    ? 'bg-purple-700 text-white border-purple-700 shadow-2xs'
                                    : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'
                                }`}
                              >
                                <p className="font-bold text-[11px] truncate">{mode.label}</p>
                                <p className={`text-[9px] mt-0.5 line-clamp-1 ${form.delivery_partner_mode === mode.id ? 'text-purple-100' : 'text-gray-400'}`}>
                                  {mode.desc}
                                </p>
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Mode 2: Delivery Aggregator with API Integration */}
                    {form.delivery_integration_type === 'api_aggregator' && (
                      <div className="space-y-3 bg-white p-3 rounded-xl border border-purple-200">
                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">
                            Aggregator Provider
                          </label>
                          <select
                            value={form.delivery_api_provider}
                            onChange={(e) => {
                              const provId = e.target.value as any;
                              const prov = AGGREGATOR_PROVIDERS.find((p) => p.id === provId);
                              setForm({
                                ...form,
                                delivery_api_provider: provId,
                                delivery_api_endpoint: prov?.defaultEndpoint || '',
                              });
                              setApiTestResult(null);
                            }}
                            className="input-field text-xs font-medium"
                          >
                            {AGGREGATOR_PROVIDERS.map((provider) => (
                              <option key={provider.id} value={provider.id}>
                                {provider.name} ({provider.shortName})
                              </option>
                            ))}
                          </select>
                          {(() => {
                            const cur = AGGREGATOR_PROVIDERS.find((p) => p.id === form.delivery_api_provider);
                            return cur ? (
                              <div className="mt-1 flex items-center justify-between text-[11px] text-gray-500">
                                <span>{cur.tagline}</span>
                                {cur.docUrl && (
                                  <a
                                    href={cur.docUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-purple-600 hover:text-purple-800 font-semibold flex items-center gap-1 shrink-0 ml-2"
                                  >
                                    <span>API Docs</span>
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            ) : null;
                          })()}
                        </div>

                        {/* Authentication Mode Selector (API Key vs Login Credentials) */}
                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                            Integration Authentication Method
                          </label>
                          <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-xl border border-gray-200">
                            <button
                              type="button"
                              onClick={() => setForm({ ...form, delivery_auth_mode: 'api_key' })}
                              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition ${
                                form.delivery_auth_mode === 'api_key'
                                  ? 'bg-white text-purple-900 shadow-xs'
                                  : 'text-gray-600 hover:text-gray-900'
                              }`}
                            >
                              <KeyRound className="h-3.5 w-3.5 text-purple-600" />
                              <span>Direct API Key</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setForm({ ...form, delivery_auth_mode: 'credentials' })}
                              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition ${
                                form.delivery_auth_mode === 'credentials'
                                  ? 'bg-white text-purple-900 shadow-xs'
                                  : 'text-gray-600 hover:text-gray-900'
                              }`}
                            >
                              <Lock className="h-3.5 w-3.5 text-gray-500" />
                              <span>Account Login</span>
                            </button>
                          </div>
                        </div>

                        {/* Dynamic Provider Fields */}
                        {(() => {
                          const activeProvider = AGGREGATOR_PROVIDERS.find((p) => p.id === form.delivery_api_provider) || AGGREGATOR_PROVIDERS[0];
                          const isLosung = form.delivery_api_provider === 'losung360';
                          const isApiKeyMode = form.delivery_auth_mode === 'api_key';

                          return (
                            <div className="space-y-2.5">
                              <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1">
                                  {isApiKeyMode ? 'Delivery Partner API Key / Secret Token *' : `${activeProvider.fields.keyLabel} *`}
                                </label>
                                <div className="relative">
                                  <input
                                    type="text"
                                    value={form.delivery_api_key}
                                    onChange={(e) => setForm({ ...form, delivery_api_key: e.target.value })}
                                    className="input-field text-xs font-mono !pl-8"
                                    placeholder={
                                      isApiKeyMode
                                        ? 'e.g. lsg_live_key_9f82... or eyJhbGciOi...'
                                        : activeProvider.fields.keyPlaceholder
                                    }
                                  />
                                  <KeyRound className="h-3.5 w-3.5 text-purple-600 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                </div>
                                <p className="text-[10px] text-gray-500 mt-1">
                                  {isApiKeyMode
                                    ? 'Paste your delivery partner API key. Orders will be auto-dispatched, AWBs assigned, and live tracking linked using this key.'
                                    : 'Login credentials used to automatically authenticate and generate 24h access tokens.'}
                                </p>
                              </div>

                              {!isApiKeyMode && activeProvider.fields.secretLabel && (
                                <div>
                                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                                    {activeProvider.fields.secretLabel} *
                                  </label>
                                  <div className="relative">
                                    <input
                                      type="password"
                                      value={form.delivery_api_secret}
                                      onChange={(e) => setForm({ ...form, delivery_api_secret: e.target.value })}
                                      className="input-field text-xs font-mono !pl-8"
                                      placeholder={activeProvider.fields.secretPlaceholder || '••••••••'}
                                      autoComplete="new-password"
                                    />
                                    <Lock className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                  </div>
                                </div>
                              )}

                              {isLosung && (
                                <div className="grid grid-cols-2 gap-2 bg-indigo-50/60 p-2.5 rounded-xl border border-indigo-100">
                                  <div>
                                    <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                                      Pickup Warehouse ID
                                    </label>
                                    {availableWarehouses.length > 0 ? (
                                      <select
                                        value={form.delivery_warehouse_id}
                                        onChange={(e) => setForm({ ...form, delivery_warehouse_id: e.target.value })}
                                        className="input-field text-xs font-medium !py-1.5"
                                      >
                                        <option value="">Select Warehouse</option>
                                        {availableWarehouses.map((wh) => (
                                          <option key={wh.id} value={wh.id}>
                                            #{wh.id} - {wh.warehouse_name} ({wh.pincode})
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <input
                                        type="number"
                                        value={form.delivery_warehouse_id}
                                        onChange={(e) => setForm({ ...form, delivery_warehouse_id: e.target.value })}
                                        className="input-field text-xs font-mono !py-1.5"
                                        placeholder="e.g. 1 (or test connection)"
                                      />
                                    )}
                                  </div>

                                  <div>
                                    <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                                      Sales Channel ID
                                    </label>
                                    <input
                                      type="number"
                                      value={form.delivery_channel_id}
                                      onChange={(e) => setForm({ ...form, delivery_channel_id: e.target.value })}
                                      className="input-field text-xs font-mono !py-1.5"
                                      placeholder="Default: 1"
                                    />
                                  </div>
                                </div>
                              )}

                              <div>
                                <label className="block text-xs font-semibold text-gray-700 mb-1">
                                  API Dispatch Endpoint URL
                                </label>
                                <div className="relative">
                                  <input
                                    type="url"
                                    value={form.delivery_api_endpoint}
                                    onChange={(e) => setForm({ ...form, delivery_api_endpoint: e.target.value })}
                                    className="input-field text-xs font-mono !pl-8"
                                    placeholder={activeProvider.defaultEndpoint}
                                  />
                                  <Globe className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                </div>
                              </div>

                              <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer pt-1">
                                <input
                                  type="checkbox"
                                  checked={form.delivery_auto_create_order}
                                  onChange={(e) => setForm({ ...form, delivery_auto_create_order: e.target.checked })}
                                  className="h-3.5 w-3.5 rounded text-purple-600"
                                />
                                Auto-book courier consignment when order is marked packed
                              </label>

                              {/* Test API Connection Button */}
                              <div className="pt-2">
                                <button
                                  type="button"
                                  onClick={handleTestAggregatorApi}
                                  disabled={testingApi}
                                  className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-purple-300 bg-purple-50 px-3 py-2 text-xs font-bold text-purple-700 hover:bg-purple-100 transition disabled:opacity-50"
                                >
                                  {testingApi ? (
                                    <>
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      <span>Testing API Handshake...</span>
                                    </>
                                  ) : (
                                    <>
                                      <Zap className="h-3.5 w-3.5 text-purple-600" />
                                      <span>Test API Connection & Verify Credentials</span>
                                    </>
                                  )}
                                </button>
                              </div>

                              {/* Connection Test Result */}
                              {apiTestResult && (
                                <div
                                  className={`rounded-xl p-2.5 text-xs flex items-start gap-2 border ${
                                    apiTestResult.success
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-rose-50 text-rose-800 border-rose-200'
                                  }`}
                                >
                                  {apiTestResult.success ? (
                                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                                  ) : (
                                    <AlertCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
                                  )}
                                  <div className="flex-1 min-w-0">
                                    <p className="font-semibold">
                                      {apiTestResult.success ? 'Connected Successfully' : 'Connection Failed'}
                                    </p>
                                    <p className="text-[11px] mt-0.5 opacity-90">{apiTestResult.message}</p>
                                  </div>
                                </div>
                              )}

                              {/* Losung360 Live Pincode Serviceability & Rate Check tool */}
                              {isLosung && (
                                <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-2.5">
                                  <p className="text-[11px] font-bold text-indigo-900 mb-1.5 flex items-center gap-1">
                                    <Truck className="h-3.5 w-3.5 text-indigo-600" />
                                    Check Losung360 Courier Serviceability & Rates
                                  </p>
                                  <div className="flex gap-1.5">
                                    <input
                                      type="text"
                                      value={servicePincode}
                                      onChange={(e) => setServicePincode(e.target.value)}
                                      placeholder="Delivery destination pincode (e.g. 400001)"
                                      className="input-field text-xs !py-1 flex-1 font-mono"
                                    />
                                    <button
                                      type="button"
                                      onClick={handleCheckServiceability}
                                      disabled={checkingServiceability}
                                      className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 shrink-0"
                                    >
                                      {checkingServiceability ? 'Checking...' : 'Check Rates'}
                                    </button>
                                  </div>
                                  {serviceResult && (
                                    <div className="mt-2 text-[11px] bg-white p-2 rounded-lg border border-indigo-100">
                                      {serviceResult.ok ? (
                                        <div>
                                          <p className="font-semibold text-emerald-700">
                                            ✓ {serviceResult.couriers?.length || 0} carriers serviceable:
                                          </p>
                                          <div className="mt-1 space-y-1 max-h-24 overflow-y-auto">
                                            {(serviceResult.couriers || []).map((c: any, i: number) => (
                                              <div key={i} className="flex justify-between items-center text-[10px] text-gray-700 border-b border-gray-100 pb-0.5">
                                                <span>{c.courier_name}</span>
                                                <span className="font-bold">₹{c.rate || 45} ({c.expected_delivery_days || 1}d)</span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      ) : (
                                        <p className="text-rose-600 font-medium">
                                          {serviceResult.error || 'Pincode not serviceable'}
                                        </p>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                  <Lock className="h-4 w-4 text-gray-500" />
                  Store Manager Password
                </label>
                <input type="password" value={form.store_password} onChange={(e) => setForm({ ...form, store_password: e.target.value })} className="input-field mt-1.5" placeholder="Enter store manager password" autoComplete="new-password" />
              </div>
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  Google Sheet ID
                </label>
                <input type="text" value={form.google_sheet_id} onChange={(e) => setForm({ ...form, google_sheet_id: e.target.value })} className="input-field mt-1.5" placeholder="Sheet ID or published CSV URL" />
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} className="h-4 w-4 rounded text-emerald-600" />
                Active
              </label>
            </div>

            <div className="mt-5 flex gap-3">
              <button type="button" onClick={() => setShowModal(false)} disabled={saving} className="btn-secondary flex-1">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="btn-primary flex-1 flex items-center justify-center gap-2"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : (
                  editing ? 'Save Changes' : 'Add Store'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {shareStore && (
        <ShareSheet
          open={!!shareStore}
          onClose={() => setShareStore(null)}
          title={shareStore.name}
          message={buildStoreShareMessage(shareStore.name, shareStore.description)}
          url={getStoreUrl(shareStore.name)}
        />
      )}

      {brochureStore && (
        <BrochureModal
          open={!!brochureStore}
          onClose={() => setBrochureStore(null)}
          store={brochureStore}
        />
      )}

      {qrStore && (
        <QRCodeModal
          open={!!qrStore}
          onClose={() => setQrStore(null)}
          url={getStoreUrl(qrStore.name)}
          title={qrStore.name}
          subtitle="Scan to visit store"
        />
      )}

      {/* High-Resolution Photo Preview Modal */}
      {previewZoomImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fade-in"
          onClick={() => setPreviewZoomImage(null)}
        >
          <div
            className="relative max-w-2xl w-full bg-gray-900 rounded-2xl overflow-hidden shadow-2xl border border-gray-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-3.5 bg-gray-950/80 border-b border-gray-800 text-white">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-emerald-400" />
                <span className="font-semibold text-xs tracking-wide">{previewZoomImage.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewZoomImage(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-center bg-black/60 max-h-[70vh] overflow-hidden">
              <img
                src={previewZoomImage.url}
                alt={previewZoomImage.title}
                className="max-h-[65vh] w-auto max-w-full rounded-lg object-contain shadow-md"
              />
            </div>
            <div className="p-3 bg-gray-950/90 border-t border-gray-800 flex items-center justify-between text-xs text-gray-400">
              <span className="truncate max-w-[70%] font-mono text-[11px] text-gray-500">
                {previewZoomImage.url}
              </span>
              <a
                href={previewZoomImage.url}
                target="_blank"
                rel="noreferrer"
                className="text-emerald-400 hover:text-emerald-300 font-medium flex items-center gap-1 hover:underline text-xs"
              >
                Open Original
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Store & Society Program Photos Management Modal */}
      {programStore && (
        <SocietyProgramManageModal
          isOpen={!!programStore}
          onClose={() => setProgramStore(null)}
          storeId={programStore.id}
          storeName={programStore.name}
        />
      )}
    </div>
  );
}
