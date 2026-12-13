import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, X, Factory } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useToast } from '@/context/ToastContext';
import type { ProcessingUnit, Store } from '@/lib/types';
import { LoadingSpinner, EmptyState } from '@/components/Common';

export function AdminProcessingPage() {
  const { role, storeId } = useAdminAuth();
  const { showToast } = useToast();
  const [units, setUnits] = useState<ProcessingUnit[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [activeStoreId, setActiveStoreId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<ProcessingUnit | null>(null);
  const [form, setForm] = useState({
    name: '',
    unit_type: '',
    description: '',
    capacity: '',
    is_active: true,
  });

  useEffect(() => {
    if (role === 'admin') loadStores();
    if (role === 'store_manager' && storeId) {
      setActiveStoreId(storeId);
      loadUnits(storeId);
    }
  }, [role, storeId]);

  const loadStores = async () => {
    const { data } = await supabase.from('stores').select('*').order('name');
    setStores(data || []);
    if (data && data.length > 0) {
      setActiveStoreId(data[0].id);
      loadUnits(data[0].id);
    }
    setLoading(false);
  };

  const loadUnits = async (sid: string) => {
    setLoading(true);
    const { data, error } = await supabase
      .from('processing_units')
      .select('*')
      .eq('store_id', sid)
      .order('created_at', { ascending: false });
    if (error) console.error('Error loading processing units:', error);
    setUnits(data || []);
    setLoading(false);
  };

  const openAdd = () => {
    setEditing(null);
    setForm({ name: '', unit_type: '', description: '', capacity: '', is_active: true });
    setShowModal(true);
  };

  const openEdit = (unit: ProcessingUnit) => {
    setEditing(unit);
    setForm({
      name: unit.name,
      unit_type: unit.unit_type,
      description: unit.description,
      capacity: unit.capacity,
      is_active: unit.is_active,
    });
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.name) {
      showToast('Please enter a unit name', 'error');
      return;
    }
    const payload = {
      store_id: activeStoreId,
      name: form.name,
      unit_type: form.unit_type,
      description: form.description,
      capacity: form.capacity,
      is_active: form.is_active,
    };

    if (editing) {
      const { error } = await supabase.from('processing_units').update(payload).eq('id', editing.id);
      if (error) { showToast('Failed to update unit', 'error'); return; }
      showToast('Processing unit updated');
    } else {
      const { error } = await supabase.from('processing_units').insert(payload);
      if (error) { showToast('Failed to add unit', 'error'); return; }
      showToast('Processing unit added');
    }
    setShowModal(false);
    loadUnits(activeStoreId);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this processing unit?')) return;
    const { error } = await supabase.from('processing_units').delete().eq('id', id);
    if (error) { showToast('Failed to delete', 'error'); return; }
    showToast('Processing unit deleted');
    loadUnits(activeStoreId);
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Processing Units</h1>
          <p className="text-sm text-gray-400 mt-0.5">{units.length} units</p>
        </div>
        <button onClick={openAdd} className="btn-primary text-sm" disabled={!activeStoreId}>
          <Plus className="h-4 w-4" /> Add Unit
        </button>
      </div>

      {role === 'admin' && stores.length > 0 && (
        <div className="card p-3 mb-4 flex items-center gap-3">
          <Factory className="h-4 w-4 text-emerald-600 shrink-0" />
          <select
            value={activeStoreId}
            onChange={(e) => { setActiveStoreId(e.target.value); loadUnits(e.target.value); }}
            className="input-field flex-1"
          >
            {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}

      {units.length === 0 ? (
        <EmptyState icon={Factory} title="No processing units" subtitle="Add a processing unit to enable bulk sales for this store" />
      ) : (
        <div className="space-y-3">
          {units.map((unit) => (
            <div key={unit.id} className="card p-4">
              <div className="flex items-start justify-between">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 shrink-0">
                    <Factory className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="font-bold text-gray-900">{unit.name}</p>
                    <p className="text-xs text-emerald-600 font-medium mt-0.5">{unit.unit_type || 'General'}</p>
                    {unit.description && <p className="text-xs text-gray-400 mt-1">{unit.description}</p>}
                    {unit.capacity && <p className="text-xs text-gray-400 mt-0.5">Capacity: {unit.capacity}</p>}
                    {!unit.is_active && <span className="badge bg-gray-50 text-gray-400 border-gray-200 mt-1">Inactive</span>}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button onClick={() => openEdit(unit)} className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-50 text-gray-600 hover:bg-gray-100">
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button onClick={() => handleDelete(unit.id)} className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-50 text-rose-500 hover:bg-rose-100">
                    <Trash2 className="h-4 w-4" />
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
              <h2 className="font-bold text-gray-900">{editing ? 'Edit Processing Unit' : 'Add Processing Unit'}</h2>
              <button onClick={() => setShowModal(false)} className="text-gray-400"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700">Unit Name *</label>
                <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field mt-1" placeholder="e.g. Rice Mill, Oil Extraction Unit" />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Type</label>
                <select value={form.unit_type} onChange={(e) => setForm({ ...form, unit_type: e.target.value })} className="input-field mt-1">
                  <option value="">Select type</option>
                  <option value="Mill">Mill (grain/rice)</option>
                  <option value="Oil Extraction">Oil Extraction</option>
                  <option value="Packaging">Packaging</option>
                  <option value="Processing">Processing</option>
                  <option value="Cold Storage">Cold Storage</option>
                  <option value="Drying">Drying / Dehydration</option>
                  <option value="Sorting Grading">Sorting & Grading</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Description</label>
                <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="input-field mt-1" rows={2} placeholder="What does this unit do?" />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Capacity</label>
                <input type="text" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} className="input-field mt-1" placeholder="e.g. 500 kg/day" />
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} className="h-4 w-4 rounded text-emerald-600" />
                Active
              </label>
            </div>
            <div className="mt-5 flex gap-3">
              <button onClick={() => setShowModal(false)} className="btn-secondary flex-1">Cancel</button>
              <button onClick={handleSave} className="btn-primary flex-1">{editing ? 'Save Changes' : 'Add Unit'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
