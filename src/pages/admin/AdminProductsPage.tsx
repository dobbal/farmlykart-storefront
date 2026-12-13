import { useEffect, useState, type ChangeEvent } from 'react';
import {
  Plus, Pencil, Trash2, X, Search, Package, AlertTriangle, RefreshCw,
  FileSpreadsheet, CheckCircle2, MessageCircle, Share2, Upload, ExternalLink,
  FileText, Download, HelpCircle, Check, Eye, Image as ImageIcon,
  Truck, Sparkles,
} from 'lucide-react';
import { supabase, resilientInsert, resilientUpdate } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useToast } from '@/context/ToastContext';
import { formatCurrency } from '@/lib/format';
import { callEdgeFunction } from '@/lib/api';
import {
  syncStoreFromGoogleSheet,
  syncProductsFromCsv,
  PRODUCT_CATALOG_CSV_TEMPLATE,
  resolveSheetDetails,
} from '@/lib/sheetSync';
import type { Product, Store } from '@/lib/types';
import { LoadingSpinner } from '@/components/Common';
import { getStoreUrl, buildCatalogShareMessage, shareOnWhatsApp } from '@/lib/share';
import { uploadMarketingAsset } from '@/lib/storage';
import {
  getProductDeliveryInfo,
  saveProductDeliveryConfig,
  batchSaveProductDeliveryConfigs,
} from '@/lib/deliveryPricing';

export function AdminProductsPage() {
  const { role, storeId } = useAdminAuth();
  const { showToast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [syncResult, setSyncResult] = useState<{
    message: string;
    stats?: { created: number; updated: number; skipped: number; total: number };
    errors?: string[];
  } | null>(null);
  const [activeStore, setActiveStore] = useState<Store | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);

  // Bulk Delivery Modal States
  const [showBulkDeliveryModal, setShowBulkDeliveryModal] = useState(false);
  const [bulkDeliveryType, setBulkDeliveryType] = useState<'standard' | 'fixed' | 'free'>('free');
  const [bulkDeliveryFee, setBulkDeliveryFee] = useState('30');

  // Sheet & Import Modal States
  const [showSheetModal, setShowSheetModal] = useState(false);
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [sheetModalTab, setSheetModalTab] = useState<'url' | 'paste' | 'sample'>('url');
  const [pastedCsv, setPastedCsv] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const [previewZoomImage, setPreviewZoomImage] = useState<{ url: string; title: string } | null>(null);

  const [form, setForm] = useState({
    name: '',
    description: '',
    category: '',
    unit: 'kg',
    price: '',
    mrp: '',
    stock: '',
    image_url: '',
    store_id: '',
    is_active: true,
    is_bulk_available: false,
    bulk_price: '',
    bulk_min_qty: '',
    // Product-wise delivery fields
    delivery_charge: '0',
    is_free_delivery: false,
    delivery_charge_type: 'standard' as 'standard' | 'fixed' | 'free',
  });

  useEffect(() => {
    if (role === 'admin') loadStores();
    if (role === 'store_manager' && storeId) loadActiveStore(storeId);
  }, [storeId, role]);

  useEffect(() => {
    loadProducts();
  }, [activeStore?.id, storeId, role]);

  const loadActiveStore = async (sid: string) => {
    const { data } = await supabase.from('stores').select('*').eq('id', sid).maybeSingle();
    setActiveStore(data || null);
    if (data?.google_sheet_id) {
      setSheetUrlInput(data.google_sheet_id);
    }
  };

  const loadStores = async () => {
    const { data } = await supabase.from('stores').select('*').order('name');
    const storeList = data || [];
    setStores(storeList);
    if (role === 'admin' && storeList.length > 0 && !activeStore) {
      setActiveStore(storeList[0]);
      setSheetUrlInput(storeList[0].google_sheet_id || '');
    }
  };

  const loadProducts = async () => {
    setLoading(true);
    let q = supabase.from('products').select('*').order('name');
    const targetSid = role === 'admin' ? activeStore?.id : storeId;
    if (targetSid) {
      q = q.eq('store_id', targetSid);
    }
    const { data, error } = await q;
    if (error) console.error('Error loading products:', error);
    setProducts(data || []);
    setLoading(false);
  };

  const getTargetStore = (): Store | null => {
    if (role === 'admin') return activeStore;
    return activeStore || stores.find((s) => s.id === storeId) || null;
  };

  const handleSync = async () => {
    const target = getTargetStore();
    if (!target) {
      showToast('Please select a store to sync products', 'error');
      return;
    }

    if (!target.google_sheet_id || !target.google_sheet_id.trim()) {
      setSheetUrlInput('');
      setShowSheetModal(true);
      showToast('Please link a Google Sheet or import catalog first', 'error');
      return;
    }

    setSyncing(true);
    setSyncResult(null);

    try {
      // First attempt direct client-side sync using sheetSync
      const res = await syncStoreFromGoogleSheet(target.id, target.google_sheet_id);
      if (res.success) {
        setSyncResult({
          message: res.message,
          stats: res.stats,
          errors: res.errors,
        });
        showToast(res.message);
        await loadProducts();
      } else {
        // Fall back to edge function if client-side fetch hit CORS
        const edgeRes = await callEdgeFunction('sync-google-sheet', {
          mode: 'products',
          storeId: target.id,
          sheetId: target.google_sheet_id,
        });
        const edgeData = edgeRes.data as any;
        if (edgeRes.ok && edgeData?.success) {
          setSyncResult({
            message: edgeData.message || 'Sync complete',
            stats: edgeData.stats,
            errors: edgeData.errors,
          });
          showToast(edgeData.message || 'Sync complete');
          await loadProducts();
        } else {
          const errMsg = edgeData?.error || res.message || 'Sync failed';
          setSyncResult({ message: errMsg, errors: [errMsg] });
          showToast(errMsg, 'error');
        }
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Network error during sync';
      setSyncResult({ message: errMsg, errors: [errMsg] });
      showToast(errMsg, 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveSheetAndSync = async () => {
    const target = getTargetStore();
    if (!target) {
      showToast('No store selected', 'error');
      return;
    }

    const cleanUrl = sheetUrlInput.trim();
    if (!cleanUrl) {
      showToast('Please enter a Google Sheet URL or ID', 'error');
      return;
    }

    setImportingCsv(true);
    try {
      // Update store in database
      const { error: updateError } = await supabase
        .from('stores')
        .update({ google_sheet_id: cleanUrl })
        .eq('id', target.id);

      if (updateError) {
        throw new Error(updateError.message || 'Failed to update store Google Sheet ID');
      }

      // Update local store state
      const updatedStore = { ...target, google_sheet_id: cleanUrl };
      setActiveStore(updatedStore);
      setStores((prev) => prev.map((s) => (s.id === target.id ? updatedStore : s)));

      // Perform sync
      const res = await syncStoreFromGoogleSheet(target.id, cleanUrl);
      if (res.success) {
        setSyncResult({
          message: res.message,
          stats: res.stats,
          errors: res.errors,
        });
        showToast(res.message);
        await loadProducts();
        setShowSheetModal(false);
      } else {
        setSyncResult({ message: res.message, errors: [res.message] });
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Error saving sheet settings', 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleImportPastedCsv = async () => {
    const target = getTargetStore();
    if (!target) return;
    if (!pastedCsv.trim()) {
      showToast('Please paste CSV data first', 'error');
      return;
    }

    setImportingCsv(true);
    try {
      const res = await syncProductsFromCsv(pastedCsv, target.id);
      if (res.success) {
        setSyncResult({
          message: res.message,
          stats: res.stats,
          errors: res.errors,
        });
        showToast(res.message);
        await loadProducts();
        setShowSheetModal(false);
        setPastedCsv('');
      } else {
        showToast(res.message, 'error');
        setSyncResult({ message: res.message, errors: [res.message] });
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to parse CSV', 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const text = evt.target?.result as string;
      if (text) {
        setPastedCsv(text);
        setSheetModalTab('paste');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadCsvTemplate = () => {
    const blob = new Blob([PRODUCT_CATALOG_CSV_TEMPLATE], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'farmlykart_catalog_template.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Catalog CSV template downloaded');
  };

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      description: '',
      category: '',
      unit: 'kg',
      price: '',
      mrp: '',
      stock: '',
      image_url: '',
      store_id: activeStore?.id || storeId || stores[0]?.id || '',
      is_active: true,
      is_bulk_available: false,
      bulk_price: '',
      bulk_min_qty: '',
      delivery_charge: '0',
      is_free_delivery: false,
      delivery_charge_type: 'standard',
    });
    setShowModal(true);
  };

  const openEdit = (product: Product) => {
    setEditing(product);
    const delInfo = getProductDeliveryInfo(product);
    setForm({
      name: product.name,
      description: product.description,
      category: product.category,
      unit: product.unit,
      price: String(product.price),
      mrp: String(product.mrp),
      stock: String(product.stock),
      image_url: product.image_url,
      store_id: product.store_id,
      is_active: product.is_active,
      is_bulk_available: product.is_bulk_available || false,
      bulk_price: String(product.bulk_price || ''),
      bulk_min_qty: String(product.bulk_min_qty || ''),
      delivery_charge: String(delInfo.delivery_charge),
      is_free_delivery: delInfo.is_free_delivery,
      delivery_charge_type: delInfo.delivery_charge_type,
    });
    setShowModal(true);
  };

  const handleApplyBulkDelivery = async () => {
    if (selectedIds.size === 0) return;
    const isFree = bulkDeliveryType === 'free';
    const fee = bulkDeliveryType === 'fixed' ? (Number(bulkDeliveryFee) || 0) : 0;

    batchSaveProductDeliveryConfigs(Array.from(selectedIds), {
      delivery_charge: isFree ? 0 : fee,
      is_free_delivery: isFree,
      delivery_charge_type: bulkDeliveryType,
    });

    // Also attempt resilient update in database
    for (const id of Array.from(selectedIds)) {
      await resilientUpdate('products', 'id', id, {
        delivery_charge: isFree ? 0 : fee,
        is_free_delivery: isFree,
        delivery_charge_type: bulkDeliveryType,
      });
    }

    showToast(`Updated delivery charges for ${selectedIds.size} products`);
    setShowBulkDeliveryModal(false);
    window.dispatchEvent(new CustomEvent('farmlykart_products_updated'));
    await loadProducts();
  };

  const handleImageUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    try {
      const url = await uploadMarketingAsset(file, 'products');
      setForm((current) => ({ ...current, image_url: url }));
      showToast('Product image uploaded successfully');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not upload the image', 'error');
    } finally {
      setUploadingImage(false);
      event.target.value = '';
    }
  };

  const handleSave = async () => {
    if (!form.name || !form.price) {
      showToast('Please fill name and price', 'error');
      return;
    }

    const delCharge = Number(form.delivery_charge) || 0;
    const isFree = form.delivery_charge_type === 'free';

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      category: form.category.trim() || 'Other',
      unit: form.unit.trim(),
      price: Number(form.price),
      mrp: Number(form.mrp) || Number(form.price),
      stock: Number(form.stock) || 0,
      image_url: form.image_url.trim(),
      store_id: form.store_id || activeStore?.id || storeId,
      is_active: form.is_active,
      is_bulk_available: form.is_bulk_available,
      bulk_price: Number(form.bulk_price) || 0,
      bulk_min_qty: Number(form.bulk_min_qty) || 0,
      delivery_charge: isFree ? 0 : delCharge,
      is_free_delivery: isFree,
      delivery_charge_type: form.delivery_charge_type,
    };

    let savedProdId = editing?.id;

    if (editing) {
      const { error } = await resilientUpdate('products', 'id', editing.id, payload);
      if (error) {
        showToast('Failed to update product', 'error');
        return;
      }
      showToast('Product updated successfully');
    } else {
      const { data: inserted, error } = await resilientInsert('products', payload);
      if (error) {
        showToast('Failed to add product', 'error');
        return;
      }
      if (inserted && (inserted as any).id) {
        savedProdId = (inserted as any).id;
      }
      showToast('Product added successfully');
    }

    if (savedProdId) {
      saveProductDeliveryConfig(savedProdId, {
        delivery_charge: isFree ? 0 : delCharge,
        is_free_delivery: isFree,
        delivery_charge_type: form.delivery_charge_type,
      });
    }

    window.dispatchEvent(new CustomEvent('farmlykart_products_updated'));

    setShowModal(false);
    loadProducts();
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this product?')) return;
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (error) {
      showToast('Failed to delete product', 'error');
      return;
    }
    window.dispatchEvent(new CustomEvent('farmlykart_products_updated'));
    showToast('Product deleted');
    loadProducts();
  };

  const filtered = products.filter((p) =>
    p.name.toLowerCase().includes(query.toLowerCase()) ||
    p.category.toLowerCase().includes(query.toLowerCase())
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleShareCatalog = () => {
    const selected = products.filter((p) => selectedIds.has(p.id));
    if (selected.length === 0) {
      showToast('Select at least one product to share', 'error');
      return;
    }
    const storeName = activeStore?.name || 'our store';
    const storeUrl = getStoreUrl(storeName);
    const productNames = selected.map((p) => p.name);
    const message = buildCatalogShareMessage(storeName, productNames);
    shareOnWhatsApp(message, storeUrl);
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const targetStore = getTargetStore();
  const sheetDetails = targetStore?.google_sheet_id
    ? resolveSheetDetails(targetStore.google_sheet_id)
    : null;

  if (loading && stores.length === 0) return <LoadingSpinner />;

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Products</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {products.length} product{products.length === 1 ? '' : 's'}
            {activeStore ? ` in ${activeStore.name}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {selectMode ? (
            <>
              <button onClick={exitSelectMode} className="btn-secondary text-sm">
                <X className="h-4 w-4" /> Cancel
              </button>
              <button
                onClick={() => setShowBulkDeliveryModal(true)}
                className="btn-secondary text-sm text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-300"
                disabled={selectedIds.size === 0}
              >
                <Truck className="h-4 w-4 text-emerald-600" /> Set Delivery {selectedIds.size > 0 ? `(${selectedIds.size})` : ''}
              </button>
              <button
                onClick={handleShareCatalog}
                className="btn-primary text-sm"
                disabled={selectedIds.size === 0}
              >
                <MessageCircle className="h-4 w-4" /> Share {selectedIds.size > 0 ? `(${selectedIds.size})` : ''}
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setSelectMode(true)} className="btn-secondary text-sm">
                <Share2 className="h-4 w-4" /> Share Catalog
              </button>
              <button
                onClick={() => {
                  setSheetUrlInput(targetStore?.google_sheet_id || '');
                  setShowSheetModal(true);
                }}
                className="btn-secondary text-sm text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200"
                title="Manage Google Sheet link and CSV imports"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                Sheet & Import
              </button>
              <button
                onClick={handleSync}
                disabled={syncing}
                className="btn-secondary text-sm hover:border-emerald-500"
                title="Sync products now from linked Google Sheet"
              >
                {syncing ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin text-emerald-600" /> Syncing...
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4 text-emerald-600" /> Sync Sheet
                  </>
                )}
              </button>
              <button onClick={openAdd} className="btn-primary text-sm">
                <Plus className="h-4 w-4" /> Add Product
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sync banner / result */}
      {syncResult && (
        <div
          className={`card p-4 mb-4 animate-fade-in ${
            syncResult.errors && syncResult.errors.length > 0 ? 'border-amber-200 bg-amber-50/40' : 'border-emerald-200 bg-emerald-50/40'
          }`}
        >
          <div className="flex items-start gap-3">
            <CheckCircle2
              className={`h-5 w-5 shrink-0 ${
                syncResult.errors && syncResult.errors.length > 0 ? 'text-amber-500' : 'text-emerald-600'
              }`}
            />
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-900">{syncResult.message}</p>
              {syncResult.stats && (
                <div className="mt-2 flex flex-wrap gap-4 text-xs font-medium text-gray-600">
                  <span className="text-emerald-700">Created: {syncResult.stats.created} new</span>
                  <span className="text-teal-700">Updated: {syncResult.stats.updated}</span>
                  <span className="text-gray-500">Skipped: {syncResult.stats.skipped}</span>
                  <span className="text-gray-500">Total sheet rows: {syncResult.stats.total}</span>
                </div>
              )}
              {syncResult.errors && syncResult.errors.length > 0 && (
                <details className="mt-2">
                  <summary className="text-xs font-semibold text-amber-700 cursor-pointer">
                    {syncResult.errors.length} issue(s) reported during sync
                  </summary>
                  <ul className="mt-1.5 space-y-1 text-xs text-amber-900 bg-white/70 p-2.5 rounded-lg border border-amber-200">
                    {syncResult.errors.map((e, i) => (
                      <li key={i}>• {e}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
            <button
              onClick={() => setSyncResult(null)}
              className="text-gray-400 hover:text-gray-600 p-1 rounded-lg"
              aria-label="Dismiss banner"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Store selector for admin + sheet status */}
      {role === 'admin' && stores.length > 0 && (
        <div className="card p-3 mb-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="flex items-center gap-2 text-emerald-700 font-semibold text-sm shrink-0">
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
            <span>Store:</span>
          </div>
          <select
            value={activeStore?.id || ''}
            onChange={(e) => {
              const s = stores.find((st) => st.id === e.target.value);
              setActiveStore(s || null);
              if (s?.google_sheet_id) {
                setSheetUrlInput(s.google_sheet_id);
              }
            }}
            className="input-field flex-1"
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.city || 'Store'})
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2 shrink-0">
            {activeStore?.google_sheet_id ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Check className="h-3 w-3 text-emerald-600" />
                Sheet linked
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                <AlertTriangle className="h-3 w-3" />
                No sheet linked
              </span>
            )}
            <button
              onClick={() => {
                setSheetUrlInput(activeStore?.google_sheet_id || '');
                setShowSheetModal(true);
              }}
              className="px-3 py-1 text-xs font-semibold text-emerald-700 bg-white hover:bg-emerald-50 border border-emerald-300 rounded-lg transition-colors"
            >
              {activeStore?.google_sheet_id ? 'Change' : 'Link Sheet'}
            </button>
            {activeStore?.google_sheet_id && (
              <a
                href={
                  activeStore.google_sheet_id.startsWith('http')
                    ? activeStore.google_sheet_id
                    : `https://docs.google.com/spreadsheets/d/${activeStore.google_sheet_id}/edit`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 text-gray-500 hover:text-emerald-700 hover:bg-gray-100 rounded-lg transition-colors"
                title="Open Google Sheet in new tab"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Sheet link status for store manager */}
      {role === 'store_manager' && activeStore && (
        <div className="card p-3 mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-gray-700">
            <FileSpreadsheet className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              {activeStore.google_sheet_id
                ? 'Google Sheet linked for auto-sync.'
                : 'No Google Sheet linked yet.'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setSheetUrlInput(activeStore.google_sheet_id || '');
                setShowSheetModal(true);
              }}
              className="px-3 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
            >
              {activeStore.google_sheet_id ? 'Configure Sheet' : 'Link Sheet'}
            </button>
            {activeStore.google_sheet_id && (
              <button
                onClick={handleSync}
                disabled={syncing}
                className="px-3 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
              >
                {syncing ? 'Syncing...' : 'Sync Now'}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="relative mb-4">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input
          type="text"
          placeholder="Search products by name or category..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="input-field pl-11"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="card p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-3">
            <Package className="h-7 w-7" />
          </div>
          <h3 className="text-base font-bold text-gray-900">No products found in this store</h3>
          <p className="text-sm text-gray-500 mt-1 max-w-sm mx-auto">
            Sync products directly from your Google Sheet, import a CSV, or add products manually.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              onClick={() => {
                setSheetUrlInput(targetStore?.google_sheet_id || '');
                setShowSheetModal(true);
              }}
              className="btn-primary text-sm"
            >
              <FileSpreadsheet className="h-4 w-4" /> Sync from Google Sheet
            </button>
            <button onClick={openAdd} className="btn-secondary text-sm">
              <Plus className="h-4 w-4" /> Add Manually
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((product) => (
            <div
              key={product.id}
              className={`card flex items-center gap-3 p-3 transition-shadow hover:shadow-md ${
                selectMode && selectedIds.has(product.id) ? 'ring-2 ring-emerald-500 bg-emerald-50/20' : ''
              }`}
            >
              {selectMode && (
                <button
                  onClick={() => toggleSelect(product.id)}
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all ${
                    selectedIds.has(product.id)
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-gray-300 bg-white'
                  }`}
                  aria-label={`Select ${product.name}`}
                >
                  {selectedIds.has(product.id) && <CheckCircle2 className="h-4 w-4" />}
                </button>
              )}
              <div
                className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-gray-100 border border-gray-100 ${
                  product.image_url ? 'cursor-pointer group/thumb' : ''
                }`}
                onClick={() => {
                  if (product.image_url) {
                    setPreviewZoomImage({ url: product.image_url, title: `${product.name} - Photo` });
                  }
                }}
                title={product.image_url ? 'Click to preview full photo' : undefined}
              >
                {product.image_url ? (
                  <>
                    <img
                      src={product.image_url}
                      alt={product.name}
                      className="h-full w-full object-cover group-hover/thumb:scale-105 transition duration-200"
                      loading="lazy"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 transition flex items-center justify-center text-white">
                      <Eye className="h-4 w-4 drop-shadow-sm" />
                    </div>
                  </>
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-lg font-bold text-emerald-700 bg-emerald-50">
                    {product.name[0]}
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-gray-900 truncate">{product.name}</p>
                  {!product.is_active && (
                    <span className="badge bg-gray-100 text-gray-500 text-[10px] shrink-0">Inactive</span>
                  )}
                  {product.is_bulk_available && (
                    <span className="badge bg-amber-50 text-amber-700 border border-amber-200 text-[10px] shrink-0">
                      Bulk {formatCurrency(product.bulk_price || product.price)}
                    </span>
                  )}
                  {(() => {
                    const delInfo = getProductDeliveryInfo(product);
                    if (delInfo.is_free_delivery) {
                      return (
                        <span className="badge bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] shrink-0 font-bold flex items-center gap-0.5">
                          <Sparkles className="h-2.5 w-2.5" /> Free Del.
                        </span>
                      );
                    }
                    if (delInfo.delivery_charge_type === 'fixed' && delInfo.delivery_charge > 0) {
                      return (
                        <span className="badge bg-sky-50 text-sky-700 border border-sky-200 text-[10px] shrink-0 font-bold flex items-center gap-0.5">
                          <Truck className="h-2.5 w-2.5" /> +₹{delInfo.delivery_charge} Del.
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  {product.category} • Per {product.unit}
                </p>
                <div className="flex items-center gap-3 mt-1">
                  <span className="text-sm font-extrabold text-emerald-600">
                    {formatCurrency(product.price)}
                  </span>
                  {product.mrp > product.price && (
                    <span className="text-xs text-gray-400 line-through">
                      {formatCurrency(product.mrp)}
                    </span>
                  )}
                  {product.stock <= 10 && (
                    <span className="flex items-center gap-0.5 text-[10px] text-amber-600 font-semibold bg-amber-50 px-1.5 py-0.5 rounded">
                      <AlertTriangle className="h-3 w-3" /> Stock: {product.stock}
                    </span>
                  )}
                  {product.stock > 10 && (
                    <span className="text-[10px] text-gray-400">Stock: {product.stock}</span>
                  )}
                </div>
              </div>
              <div className="flex gap-1.5 shrink-0">
                {!selectMode && (
                  <>
                    <button
                      onClick={() => openEdit(product)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-50 text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900"
                      title="Edit Product"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(product.id)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-50 text-rose-500 transition-colors hover:bg-rose-100 hover:text-rose-600"
                      title="Delete Product"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Google Sheet Sync & CSV Import Modal */}
      {showSheetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setShowSheetModal(false)}
        >
          <div
            className="card w-full max-w-xl max-h-[92vh] overflow-y-auto p-6 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-gray-900">Google Sheet Product Sync</h2>
                  <p className="text-xs text-gray-500">
                    Sync catalog for <span className="font-semibold text-emerald-700">{targetStore?.name}</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowSheetModal(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="flex border-b border-gray-100 mt-4 mb-5">
              <button
                onClick={() => setSheetModalTab('url')}
                className={`flex items-center gap-1.5 pb-2.5 px-3 text-sm font-semibold border-b-2 transition-colors ${
                  sheetModalTab === 'url'
                    ? 'border-emerald-600 text-emerald-600'
                    : 'border-transparent text-gray-500 hover:text-gray-800'
                }`}
              >
                <FileSpreadsheet className="h-4 w-4" /> Google Sheet Link
              </button>
              <button
                onClick={() => setSheetModalTab('paste')}
                className={`flex items-center gap-1.5 pb-2.5 px-3 text-sm font-semibold border-b-2 transition-colors ${
                  sheetModalTab === 'paste'
                    ? 'border-emerald-600 text-emerald-600'
                    : 'border-transparent text-gray-500 hover:text-gray-800'
                }`}
              >
                <FileText className="h-4 w-4" /> Paste / Upload CSV
              </button>
              <button
                onClick={() => setSheetModalTab('sample')}
                className={`flex items-center gap-1.5 pb-2.5 px-3 text-sm font-semibold border-b-2 transition-colors ${
                  sheetModalTab === 'sample'
                    ? 'border-emerald-600 text-emerald-600'
                    : 'border-transparent text-gray-500 hover:text-gray-800'
                }`}
              >
                <Download className="h-4 w-4" /> CSV Template
              </button>
            </div>

            {/* TAB 1: Google Sheet URL */}
            {sheetModalTab === 'url' && (
              <div className="space-y-4">
                <div>
                  <label className="text-sm font-bold text-gray-800">
                    Google Sheet URL or Sheet ID *
                  </label>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Paste your Google Sheet edit URL, published CSV URL, or Sheet ID.
                  </p>
                  <div className="relative mt-2">
                    <input
                      type="text"
                      value={sheetUrlInput}
                      onChange={(e) => setSheetUrlInput(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5.../edit"
                      className="input-field text-sm font-mono pr-10"
                    />
                    {sheetUrlInput && (
                      <button
                        onClick={() => setSheetUrlInput('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Helpful status / format indicator */}
                {sheetUrlInput.trim() && (
                  <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3 text-xs text-emerald-900 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      Sheet identifier recognized
                    </div>
                    {sheetDetails && (
                      <div className="font-mono text-[11px] text-emerald-800 truncate">
                        ID: {sheetDetails.sheetId} {sheetDetails.gid ? `(tab gid: ${sheetDetails.gid})` : ''}
                      </div>
                    )}
                  </div>
                )}

                {/* Instructions */}
                <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4 text-xs space-y-2 text-gray-600">
                  <div className="flex items-center gap-1.5 font-bold text-gray-800">
                    <HelpCircle className="h-4 w-4 text-emerald-600" />
                    How to prepare your Google Sheet:
                  </div>
                  <ol className="list-decimal list-inside space-y-1 pl-1">
                    <li>
                      <span className="font-semibold">Row 1 Headers:</span> must contain at least{' '}
                      <code className="bg-white px-1 py-0.5 rounded border border-gray-200 font-mono text-emerald-700">
                        name
                      </code>{' '}
                      and{' '}
                      <code className="bg-white px-1 py-0.5 rounded border border-gray-200 font-mono text-emerald-700">
                        price
                      </code>
                      .
                    </li>
                    <li>
                      <span className="font-semibold">Optional headers:</span> category, unit, mrp, stock, description, image_url, bulk_price, bulk_min_qty.
                    </li>
                    <li>
                      <span className="font-semibold">Share settings:</span> In Google Sheets, click{' '}
                      <strong>Share &gt; Anyone with the link can view</strong> (or{' '}
                      <strong>File &gt; Share &gt; Publish to web as CSV</strong>).
                    </li>
                    <li>
                      Existing products matching the product name will be updated; new ones will be created.
                    </li>
                  </ol>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setShowSheetModal(false)}
                    className="btn-secondary flex-1 text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveSheetAndSync}
                    disabled={importingCsv || !sheetUrlInput.trim()}
                    className="btn-primary flex-1 text-sm flex items-center justify-center gap-2"
                  >
                    {importingCsv ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" /> Syncing...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-4 w-4" /> Save & Sync Now
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2: Paste / Upload CSV */}
            {sheetModalTab === 'paste' && (
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-bold text-gray-800">Paste CSV Text</label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer">
                      <Upload className="h-3.5 w-3.5" />
                      Upload .csv file
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        className="hidden"
                        onChange={handleFileUpload}
                      />
                    </label>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Copy and paste rows directly from Excel or Google Sheets (comma or tab delimited).
                  </p>
                  <textarea
                    rows={8}
                    value={pastedCsv}
                    onChange={(e) => setPastedCsv(e.target.value)}
                    placeholder={`name,price,category,unit,stock,description\nFresh Tomatoes,28,Vegetables,kg,150,Vine-ripened farm-fresh tomatoes\nRed Onions,32,Vegetables,kg,200,Crisp Nashik onions`}
                    className="input-field mt-2 font-mono text-xs leading-relaxed"
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setShowSheetModal(false)}
                    className="btn-secondary flex-1 text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleImportPastedCsv}
                    disabled={importingCsv || !pastedCsv.trim()}
                    className="btn-primary flex-1 text-sm flex items-center justify-center gap-2"
                  >
                    {importingCsv ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" /> Importing...
                      </>
                    ) : (
                      <>
                        <FileSpreadsheet className="h-4 w-4" /> Import CSV Data
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: Official Production CSV Template */}
            {sheetModalTab === 'sample' && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4">
                  <h3 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Production Catalog CSV Format & Template
                  </h3>
                  <p className="text-xs text-emerald-800 mt-1.5 leading-relaxed">
                    Download the pre-formatted blank CSV template or reference the standard column structure below.
                    Fill in your actual cooperative or store inventory, and import it via the <strong>Paste / Upload CSV</strong> tab.
                  </p>
                </div>

                <div className="border border-gray-200 rounded-xl overflow-hidden text-xs max-h-48 overflow-y-auto">
                  <table className="w-full text-left">
                    <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-semibold sticky top-0">
                      <tr>
                        <th className="p-2">Column Header</th>
                        <th className="p-2">Type</th>
                        <th className="p-2">Required</th>
                        <th className="p-2">Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 font-mono text-[11px]">
                      <tr>
                        <td className="p-2 font-sans font-semibold text-emerald-800">name</td>
                        <td className="p-2 text-gray-500">Text</td>
                        <td className="p-2 text-rose-600 font-bold">Yes</td>
                        <td className="p-2 font-sans text-gray-700">Official product name</td>
                      </tr>
                      <tr>
                        <td className="p-2 font-sans font-semibold text-emerald-800">category</td>
                        <td className="p-2 text-gray-500">Text</td>
                        <td className="p-2 text-gray-500">Optional</td>
                        <td className="p-2 font-sans text-gray-700">e.g. Vegetables, Fruits, Dairy, Grains</td>
                      </tr>
                      <tr>
                        <td className="p-2 font-sans font-semibold text-emerald-800">unit</td>
                        <td className="p-2 text-gray-500">Text</td>
                        <td className="p-2 text-gray-500">Optional</td>
                        <td className="p-2 font-sans text-gray-700">e.g. kg, 500g, bunch, litre</td>
                      </tr>
                      <tr>
                        <td className="p-2 font-sans font-semibold text-emerald-800">price</td>
                        <td className="p-2 text-gray-500">Number</td>
                        <td className="p-2 text-rose-600 font-bold">Yes</td>
                        <td className="p-2 font-sans text-gray-700">Selling price in ₹ (INR)</td>
                      </tr>
                      <tr>
                        <td className="p-2 font-sans font-semibold text-emerald-800">mrp</td>
                        <td className="p-2 text-gray-500">Number</td>
                        <td className="p-2 text-gray-500">Optional</td>
                        <td className="p-2 font-sans text-gray-700">Maximum Retail Price for discount calculation</td>
                      </tr>
                      <tr>
                        <td className="p-2 font-sans font-semibold text-emerald-800">stock</td>
                        <td className="p-2 text-gray-500">Number</td>
                        <td className="p-2 text-gray-500">Optional</td>
                        <td className="p-2 font-sans text-gray-700">Available physical stock count</td>
                      </tr>
                      <tr>
                        <td className="p-2 font-sans font-semibold text-emerald-800">description</td>
                        <td className="p-2 text-gray-500">Text</td>
                        <td className="p-2 text-gray-500">Optional</td>
                        <td className="p-2 font-sans text-gray-700">Harvest notes, provenance or description</td>
                      </tr>
                      <tr>
                        <td className="p-2 font-sans font-semibold text-emerald-800">image_url</td>
                        <td className="p-2 text-gray-500">URL</td>
                        <td className="p-2 text-gray-500">Optional</td>
                        <td className="p-2 font-sans text-gray-700">Direct image URL for storefront display</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setShowSheetModal(false)}
                    className="btn-secondary flex-1 text-sm"
                  >
                    Close
                  </button>
                  <button
                    onClick={handleDownloadCsvTemplate}
                    className="btn-primary flex-1 text-sm flex items-center justify-center gap-2"
                  >
                    <Download className="h-4 w-4" /> Download Blank CSV Template
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Product Add/Edit Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="card w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-gray-900">{editing ? 'Edit Product' : 'Add Product'}</h2>
              <button onClick={() => setShowModal(false)} className="text-gray-400">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700">Name *</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="input-field mt-1"
                  placeholder="Product name"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Description</label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="input-field mt-1"
                  rows={2}
                  placeholder="Brief description"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">Category</label>
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="input-field mt-1"
                    placeholder="e.g. Vegetables"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Unit</label>
                  <select
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    className="input-field mt-1"
                  >
                    <option value="kg">kg</option>
                    <option value="500g">500g</option>
                    <option value="250g">250g</option>
                    <option value="100g">100g</option>
                    <option value="litre">litre</option>
                    <option value="dozen">dozen</option>
                    <option value="piece">piece</option>
                    <option value="bunch">bunch</option>
                    <option value="200g">200g</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">Price (Rs.) *</label>
                  <input
                    type="number"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    className="input-field mt-1"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">MRP (Rs.)</label>
                  <input
                    type="number"
                    value={form.mrp}
                    onChange={(e) => setForm({ ...form, mrp: e.target.value })}
                    className="input-field mt-1"
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Stock</label>
                  <input
                    type="number"
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="input-field mt-1"
                    placeholder="0"
                  />
                </div>
              </div>
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-semibold text-gray-700">Product photo</label>
                  <span className="text-[11px] text-emerald-700 font-medium">Instant Photo Preview</span>
                </div>
                <p className="mt-1 text-xs leading-5 text-gray-500">
                  Upload or paste photo URL. View how it looks in customer catalog.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                  <div>
                    <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-200 bg-white px-3 py-2.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingImage ? 'Uploading...' : 'Upload product photo'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={handleImageUpload}
                        disabled={uploadingImage}
                      />
                    </label>
                    <input
                      type="url"
                      value={form.image_url}
                      onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                      className="input-field mt-1.5 text-xs"
                      placeholder="Or paste image URL"
                    />
                  </div>

                  {/* Photo Preview Card */}
                  {form.image_url ? (
                    <div className="rounded-xl bg-white border border-emerald-200 p-2.5 shadow-2xs flex items-center gap-2.5">
                      <div
                        className="relative h-14 w-14 shrink-0 rounded-lg overflow-hidden bg-gray-50 border border-gray-100 cursor-pointer group/prev"
                        onClick={() => setPreviewZoomImage({ url: form.image_url, title: `${form.name || 'New Product'} - Photo Preview` })}
                        title="Click to zoom photo"
                      >
                        <img
                          src={form.image_url}
                          alt="Product preview"
                          className="h-full w-full object-cover group-hover/prev:scale-105 transition"
                          onError={(e) => {
                            (e.target as HTMLElement).style.display = 'none';
                          }}
                        />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/prev:opacity-100 transition flex items-center justify-center text-white">
                          <Eye className="h-3.5 w-3.5" />
                        </div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-gray-900 truncate">
                          {form.name || 'Product Title'}
                        </p>
                        <p className="text-[11px] text-emerald-700 font-semibold">
                          ₹{form.price || '0'} / {form.unit || 'kg'}
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          <button
                            type="button"
                            onClick={() => setPreviewZoomImage({ url: form.image_url, title: `${form.name || 'New Product'} - Photo Preview` })}
                            className="text-[10px] text-emerald-700 hover:underline flex items-center gap-0.5"
                          >
                            <Eye className="h-3 w-3" /> Zoom
                          </button>
                          <span className="text-gray-300">•</span>
                          <button
                            type="button"
                            onClick={() => setForm({ ...form, image_url: '' })}
                            className="text-[10px] text-rose-500 hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/70 p-2.5 flex items-center justify-center text-center text-xs text-gray-400">
                      <ImageIcon className="h-4 w-4 mr-1.5 text-gray-300" />
                      <span>Photo preview will appear here</span>
                    </div>
                  )}
                </div>
              </div>
              {role === 'admin' && (
                <div>
                  <label className="text-sm font-medium text-gray-700">Store</label>
                  <select
                    value={form.store_id}
                    onChange={(e) => setForm({ ...form, store_id: e.target.value })}
                    className="input-field mt-1"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="h-4 w-4 rounded text-emerald-600"
                />
                Active (visible to customers)
              </label>
              <div className="rounded-xl border border-amber-100 bg-amber-50/30 p-3 space-y-2.5">
                <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_bulk_available}
                    onChange={(e) => setForm({ ...form, is_bulk_available: e.target.checked })}
                    className="h-4 w-4 rounded text-emerald-600"
                  />
                  Enable bulk pricing for this product
                </label>
                {form.is_bulk_available && (
                  <div className="grid grid-cols-2 gap-3 ml-6">
                    <div>
                      <label className="text-xs font-medium text-gray-600">Bulk Price (Rs.)</label>
                      <input
                        type="number"
                        value={form.bulk_price}
                        onChange={(e) => setForm({ ...form, bulk_price: e.target.value })}
                        className="input-field mt-1"
                        placeholder="e.g. 35"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-gray-600">Min Qty for Bulk</label>
                      <input
                        type="number"
                        value={form.bulk_min_qty}
                        onChange={(e) => setForm({ ...form, bulk_min_qty: e.target.value })}
                        className="input-field mt-1"
                        placeholder="e.g. 10"
                      />
                    </div>
                  </div>
                )}
                {form.is_bulk_available && (
                  <p className="text-xs text-gray-400 ml-6">
                    Customers ordering {form.bulk_min_qty || '0'}+ units get the bulk price instead of the regular price.
                  </p>
                )}
              </div>

              {/* Product-Wise Delivery Charges Settings */}
              <div className="rounded-xl border border-sky-100 bg-sky-50/40 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Truck className="h-4 w-4 text-sky-600" />
                    <span className="text-sm font-semibold text-gray-800">Delivery Charge (Product-Wise)</span>
                  </div>
                  <span className="text-[11px] text-sky-700 font-medium">Item Shipping Rules</span>
                </div>
                <p className="text-xs text-gray-500">
                  Set whether this product ships free, uses standard store cart tiers, or carries a fixed surcharge.
                </p>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  {[
                    { type: 'standard' as const, label: 'Standard', desc: 'Store cart slabs' },
                    { type: 'free' as const, label: '100% Free', desc: 'Free delivery' },
                    { type: 'fixed' as const, label: 'Surcharge', desc: 'Fixed item fee' },
                  ].map((option) => (
                    <button
                      key={option.type}
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          delivery_charge_type: option.type,
                          is_free_delivery: option.type === 'free',
                        })
                      }
                      className={`p-2 rounded-lg border text-left transition ${
                        form.delivery_charge_type === option.type
                          ? 'border-sky-500 bg-white shadow-2xs ring-1 ring-sky-400'
                          : 'border-gray-200 bg-white/70 hover:bg-white text-gray-600'
                      }`}
                    >
                      <p className="text-xs font-bold text-gray-900">{option.label}</p>
                      <p className="text-[10px] text-gray-500 leading-tight mt-0.5">{option.desc}</p>
                    </button>
                  ))}
                </div>

                {form.delivery_charge_type === 'fixed' && (
                  <div className="pt-2 border-t border-sky-100">
                    <label className="text-xs font-semibold text-gray-700 block mb-1">
                      Fixed Delivery Surcharge (₹) *
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-bold">₹</span>
                      <input
                        type="number"
                        min="0"
                        value={form.delivery_charge}
                        onChange={(e) => setForm({ ...form, delivery_charge: e.target.value })}
                        className="input-field pl-7 text-xs"
                        placeholder="e.g. 30"
                      />
                    </div>
                    <p className="text-[10px] text-gray-400 mt-1">
                      Extra handling fee applied when customer adds this bulky or fragile product to cart.
                    </p>
                  </div>
                )}

                {form.delivery_charge_type === 'free' && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2 text-[11px] text-emerald-800 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>This item will show a <strong>Free Delivery</strong> badge and won't incur shipping fees!</span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 flex gap-3">
              <button onClick={() => setShowModal(false)} className="btn-secondary flex-1">
                Cancel
              </button>
              <button onClick={handleSave} className="btn-primary flex-1">
                {editing ? 'Save Changes' : 'Add Product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Set Delivery Charges Modal */}
      {showBulkDeliveryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowBulkDeliveryModal(false)}
        >
          <div
            className="card w-full max-w-md p-5 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <Truck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-bold text-gray-900">Bulk Delivery Charges</h3>
                  <p className="text-xs text-gray-500">Apply to {selectedIds.size} selected products</p>
                </div>
              </div>
              <button
                onClick={() => setShowBulkDeliveryModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3.5 py-4">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-gray-600 block mb-2">
                  Choose Delivery Fee Rule
                </label>
                <div className="space-y-2">
                  {[
                    {
                      type: 'free' as const,
                      title: '100% Free Delivery',
                      desc: 'Customers pay ₹0 delivery for these items',
                    },
                    {
                      type: 'fixed' as const,
                      title: 'Fixed Item Delivery Surcharge',
                      desc: 'Adds a specific handling charge (e.g. bulky bags, oils)',
                    },
                    {
                      type: 'standard' as const,
                      title: 'Store Standard (Default)',
                      desc: 'Calculated normally according to store cart slabs',
                    },
                  ].map((opt) => (
                    <label
                      key={opt.type}
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        bulkDeliveryType === opt.type
                          ? 'border-emerald-600 bg-emerald-50/50 ring-1 ring-emerald-500'
                          : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="bulk_delivery_type"
                        checked={bulkDeliveryType === opt.type}
                        onChange={() => setBulkDeliveryType(opt.type)}
                        className="mt-1 h-4 w-4 text-emerald-600"
                      />
                      <div>
                        <p className="text-sm font-bold text-gray-900">{opt.title}</p>
                        <p className="text-xs text-gray-500 mt-0.5">{opt.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {bulkDeliveryType === 'fixed' && (
                <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3">
                  <label className="text-xs font-semibold text-gray-700 block mb-1">
                    Delivery Surcharge per Product (₹)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-xs">₹</span>
                    <input
                      type="number"
                      min="0"
                      value={bulkDeliveryFee}
                      onChange={(e) => setBulkDeliveryFee(e.target.value)}
                      className="input-field pl-7 text-sm"
                      placeholder="e.g. 30"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowBulkDeliveryModal(false)}
                className="btn-secondary flex-1 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyBulkDelivery}
                className="btn-primary flex-1 text-sm"
              >
                Apply to {selectedIds.size} Products
              </button>
            </div>
          </div>
        </div>
      )}

      {/* High-Resolution Product Photo Lightbox Preview */}
      {previewZoomImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fade-in"
          onClick={() => setPreviewZoomImage(null)}
        >
          <div
            className="relative max-w-xl w-full bg-gray-900 rounded-2xl overflow-hidden shadow-2xl border border-gray-800"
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
                className="max-h-[60vh] w-auto max-w-full rounded-lg object-contain shadow-md"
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
    </div>
  );
}
