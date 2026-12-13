import { useEffect, useState, type ChangeEvent } from 'react';
import { Plus, Trash2, X, Video as VideoIcon, Upload, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useToast } from '@/context/ToastContext';
import type { StoreVideo, Store } from '@/lib/types';
import { LoadingSpinner, EmptyState } from '@/components/Common';
import { uploadMarketingVideo } from '@/lib/storage';

export function AdminVideosPage() {
  const { role, storeId } = useAdminAuth();
  const { showToast } = useToast();
  const [videos, setVideos] = useState<StoreVideo[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [activeStoreId, setActiveStoreId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ title: '', video_url: '', thumbnail_url: '', duration_seconds: 0, sort_order: 0, is_active: true });

  useEffect(() => {
    if (role === 'admin') loadStores();
    if (role === 'store_manager' && storeId) {
      setActiveStoreId(storeId);
      loadVideos(storeId);
    }
  }, [role, storeId]);

  const loadStores = async () => {
    const { data } = await supabase.from('stores').select('*').order('name');
    setStores(data || []);
    if (data && data.length > 0) {
      setActiveStoreId(data[0].id);
      loadVideos(data[0].id);
    }
    setLoading(false);
  };

  const loadVideos = async (sid: string) => {
    setLoading(true);
    const { data, error } = await supabase
      .from('store_videos')
      .select('*')
      .eq('store_id', sid)
      .order('sort_order', { ascending: true });
    if (error) console.error('Error loading videos:', error);
    setVideos(data || []);
    setLoading(false);
  };

  const openAdd = () => {
    setForm({ title: '', video_url: '', thumbnail_url: '', duration_seconds: 0, sort_order: videos.length, is_active: true });
    setShowModal(true);
  };

  const handleVideoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const { url, durationSeconds } = await uploadMarketingVideo(file, 'videos');
      setForm((current) => ({ ...current, video_url: url, duration_seconds: durationSeconds }));
      showToast('Video uploaded successfully');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not upload the video', 'error');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  const handleSave = async () => {
    if (!form.video_url) {
      showToast('Please upload a video or paste a video URL', 'error');
      return;
    }
    const payload = {
      store_id: activeStoreId,
      title: form.title || 'Marketing Video',
      video_url: form.video_url,
      thumbnail_url: form.thumbnail_url,
      duration_seconds: form.duration_seconds,
      sort_order: form.sort_order,
      is_active: form.is_active,
    };
    const { error } = await supabase.from('store_videos').insert(payload);
    if (error) { showToast('Failed to save video', 'error'); return; }
    showToast('Video added');
    setShowModal(false);
    loadVideos(activeStoreId);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this video?')) return;
    const { error } = await supabase.from('store_videos').delete().eq('id', id);
    if (error) { showToast('Failed to delete', 'error'); return; }
    showToast('Video deleted');
    loadVideos(activeStoreId);
  };

  const toggleActive = async (video: StoreVideo) => {
    const { error } = await supabase.from('store_videos').update({ is_active: !video.is_active }).eq('id', video.id);
    if (error) { showToast('Failed to update', 'error'); return; }
    loadVideos(activeStoreId);
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Marketing Videos</h1>
          <p className="text-sm text-gray-400 mt-0.5">Up to 60 seconds each</p>
        </div>
        <button onClick={openAdd} className="btn-primary text-sm" disabled={!activeStoreId}>
          <Plus className="h-4 w-4" /> Add Video
        </button>
      </div>

      {role === 'admin' && stores.length > 0 && (
        <div className="card p-3 mb-4 flex items-center gap-3">
          <VideoIcon className="h-4 w-4 text-emerald-600 shrink-0" />
          <select
            value={activeStoreId}
            onChange={(e) => { setActiveStoreId(e.target.value); loadVideos(e.target.value); }}
            className="input-field flex-1"
          >
            {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}

      {videos.length === 0 ? (
        <EmptyState icon={VideoIcon} title="No videos yet" subtitle="Upload short marketing videos (up to 60 seconds) to showcase your store" />
      ) : (
        <div className="space-y-3">
          {videos.map((video) => (
            <div key={video.id} className="card overflow-hidden">
              <div className="relative aspect-video bg-gray-900">
                <video
                  src={video.video_url}
                  poster={video.thumbnail_url || undefined}
                  className="h-full w-full object-cover"
                  controls
                  preload="metadata"
                />
                {video.duration_seconds > 0 && (
                  <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-medium text-white">
                    {Math.floor(video.duration_seconds / 60)}:{String(video.duration_seconds % 60).padStart(2, '0')}
                  </span>
                )}
              </div>
              <div className="p-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-gray-900">{video.title}</p>
                  <p className="text-xs text-gray-400">Order: {video.sort_order}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => toggleActive(video)}
                    className={`badge ${video.is_active ? 'bg-emerald-50 text-emerald-600 border-emerald-200' : 'bg-gray-50 text-gray-400 border-gray-200'}`}
                  >
                    {video.is_active ? 'Active' : 'Hidden'}
                  </button>
                  <button onClick={() => handleDelete(video.id)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-500 hover:bg-rose-100">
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
              <h2 className="font-bold text-gray-900">Add Marketing Video</h2>
              <button onClick={() => setShowModal(false)} className="text-gray-400"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium text-gray-700">Title</label>
                <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="input-field mt-1" placeholder="e.g. Fresh Harvest Tour" />
              </div>
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3">
                <label className="text-sm font-semibold text-gray-700">Video file</label>
                <p className="mt-1 text-xs leading-5 text-gray-500">MP4 or WebM, up to 60 seconds, 50 MB max.</p>
                <label className="mt-2 flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-200 bg-white px-3 py-2.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50">
                  {uploading ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading...</> : <><Upload className="h-3.5 w-3.5" /> Upload video</>}
                  <input type="file" accept="video/mp4,video/webm" className="hidden" onChange={handleVideoUpload} disabled={uploading} />
                </label>
                {form.video_url && (
                  <div className="mt-2 rounded-lg overflow-hidden aspect-video bg-gray-900">
                    <video src={form.video_url} className="h-full w-full object-cover" controls preload="metadata" />
                  </div>
                )}
                <input type="url" value={form.video_url} onChange={(e) => setForm({ ...form, video_url: e.target.value })} className="input-field mt-2 text-xs" placeholder="Or paste video URL" />
              </div>
              <div>
                <label className="text-sm font-medium text-gray-700">Thumbnail URL (optional)</label>
                <input type="url" value={form.thumbnail_url} onChange={(e) => setForm({ ...form, thumbnail_url: e.target.value })} className="input-field mt-1" placeholder="Image URL for video poster" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">Display Order</label>
                  <input type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })} className="input-field mt-1" placeholder="0" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700">Duration (seconds)</label>
                  <input type="number" value={form.duration_seconds} onChange={(e) => setForm({ ...form, duration_seconds: Number(e.target.value) })} className="input-field mt-1" placeholder="0" disabled />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} className="h-4 w-4 rounded text-emerald-600" />
                Active (visible on storefront)
              </label>
            </div>
            <div className="mt-5 flex gap-3">
              <button onClick={() => setShowModal(false)} className="btn-secondary flex-1">Cancel</button>
              <button onClick={handleSave} className="btn-primary flex-1">Add Video</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
