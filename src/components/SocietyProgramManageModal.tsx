import { useState, useEffect, useCallback, useRef, type ChangeEvent } from 'react';
import {
  X,
  Upload,
  Plus,
  Trash2,
  Sparkles,
  Loader2,
  Eye,
  Pencil,
  Video as VideoIcon,
  Image as ImageIcon,
  Play,
  Check,
  Clock,
} from 'lucide-react';
import type { SocietyProgramPhoto } from '@/lib/types';
import {
  getSocietyProgramPhotos,
  addSocietyProgramPhoto,
  updateSocietyProgramPhoto,
  deleteSocietyProgramPhoto,
  SOCIETY_PROGRAM_CATEGORIES,
  isProgramVideo,
  parseProgramVideoUrl,
  isSafeMediaUrl,
  formatVideoDuration,
} from '@/lib/societyPrograms';
import { uploadMarketingAsset, uploadMarketingVideo } from '@/lib/storage';
import { useToast } from '@/context/ToastContext';

interface SocietyProgramManageModalProps {
  open?: boolean;
  isOpen?: boolean;
  onClose: () => void;
  storeId?: string;
  storeName?: string;
}

const getDefaultDateTag = () =>
  new Date().toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

const createEmptyForm = () => ({
  title: '',
  program_name: '',
  description: '',
  media_type: 'photo' as 'photo' | 'video',
  image_url: '',
  video_url: '',
  duration_seconds: 0,
  date: getDefaultDateTag(),
  category: 'harvest_festival' as SocietyProgramPhoto['category'],
});

export function SocietyProgramManageModal({
  open = true,
  isOpen = true,
  onClose,
  storeId = 'default',
  storeName = 'Farming Society',
}: SocietyProgramManageModalProps) {
  const isModalOpen = open && isOpen;
  const { showToast } = useToast();
  const formRef = useRef<HTMLFormElement | null>(null);

  const [photos, setPhotos] = useState<SocietyProgramPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingItem, setEditingItem] = useState<SocietyProgramPhoto | null>(null);
  const [previewItem, setPreviewItem] = useState<SocietyProgramPhoto | null>(null);
  const [mediaFilter, setMediaFilter] = useState<'all' | 'photo' | 'video'>('all');
  const [form, setForm] = useState(createEmptyForm);

  const loadPhotos = useCallback(async () => {
    setLoading(true);
    const data = await getSocietyProgramPhotos(storeId);
    setPhotos(data);
    setLoading(false);
  }, [storeId]);

  useEffect(() => {
    if (isModalOpen) {
      loadPhotos();
    } else {
      setEditingItem(null);
      setPreviewItem(null);
      setForm(createEmptyForm());
    }
  }, [isModalOpen, loadPhotos]);

  if (!isModalOpen) return null;

  const resetForm = () => {
    setEditingItem(null);
    setForm(createEmptyForm());
  };

  const handleStartEdit = (item: SocietyProgramPhoto) => {
    const isVid = isProgramVideo(item);
    setEditingItem(item);
    setForm({
      title: item.title || '',
      program_name: item.program_name || '',
      description: item.description || '',
      media_type: isVid ? 'video' : 'photo',
      image_url: item.image_url || '',
      video_url: item.video_url || '',
      duration_seconds: item.duration_seconds || 0,
      date: item.date || getDefaultDateTag(),
      category: item.category || 'harvest_festival',
    });
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleImageFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const url = await uploadMarketingAsset(file, 'banners');
      setForm((prev) => ({ ...prev, image_url: url }));
      showToast(
        form.media_type === 'video'
          ? 'Video cover photo uploaded successfully'
          : 'Program photo uploaded successfully'
      );
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Image upload failed', 'error');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleVideoFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingVideo(true);
    try {
      const { url, durationSeconds } = await uploadMarketingVideo(file, 'videos');
      setForm((prev) => ({
        ...prev,
        media_type: 'video',
        video_url: url,
        duration_seconds: durationSeconds,
      }));
      showToast(`Short video uploaded (${formatVideoDuration(durationSeconds) || `${durationSeconds}s`})`);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Video upload failed', 'error');
    } finally {
      setUploadingVideo(false);
      e.target.value = '';
    }
  };

  const handleVideoUrlChange = (value: string) => {
    const parsed = parseProgramVideoUrl(value);
    setForm((prev) => ({
      ...prev,
      video_url: value,
      image_url: prev.image_url || parsed?.thumbnailUrl || '',
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      showToast(`Please enter a ${form.media_type === 'video' ? 'video' : 'photo'} title`, 'error');
      return;
    }

    if (form.media_type === 'photo') {
      if (!form.image_url.trim()) {
        showToast('Please upload or paste a photo URL', 'error');
        return;
      }
      if (!isSafeMediaUrl(form.image_url)) {
        showToast('Please enter a valid http(s) photo URL', 'error');
        return;
      }
    } else {
      if (!form.video_url.trim()) {
        showToast('Please upload a short video or paste a video link', 'error');
        return;
      }
      if (!isSafeMediaUrl(form.video_url)) {
        showToast('Please enter a valid http(s) video URL', 'error');
        return;
      }
      if (form.image_url.trim() && !isSafeMediaUrl(form.image_url)) {
        showToast('Thumbnail URL must be a valid http(s) link', 'error');
        return;
      }
    }

    setSaving(true);
    const parsedVideo = form.media_type === 'video' ? parseProgramVideoUrl(form.video_url) : null;
    const payload = {
      store_id: editingItem?.store_id || storeId,
      title: form.title.trim(),
      program_name: form.program_name.trim() || 'Farming Society Program',
      description: form.description.trim() || 'Field initiative supporting member farmers.',
      media_type: form.media_type,
      image_url:
        form.image_url.trim() ||
        (form.media_type === 'video' ? parsedVideo?.thumbnailUrl || '' : ''),
      video_url: form.media_type === 'video' ? form.video_url.trim() : '',
      duration_seconds:
        form.media_type === 'video' ? Math.max(0, Math.min(60, Number(form.duration_seconds) || 0)) : undefined,
      date: form.date.trim(),
      category: form.category,
      is_active: true,
    };

    const res = editingItem
      ? await updateSocietyProgramPhoto(editingItem.id, payload)
      : await addSocietyProgramPhoto(payload);

    setSaving(false);
    if (res.success) {
      showToast(
        editingItem
          ? `${form.media_type === 'video' ? 'Short video' : 'Program photo'} updated!`
          : `${form.media_type === 'video' ? 'Short video' : 'Program photo'} saved!`
      );
      resetForm();
      loadPhotos();
    } else {
      showToast(res.message || 'Failed to save', 'error');
    }
  };

  const handleDelete = async (item: SocietyProgramPhoto) => {
    await deleteSocietyProgramPhoto(item.id);
    if (editingItem?.id === item.id) {
      resetForm();
    }
    showToast(isProgramVideo(item) ? 'Short video removed' : 'Program photo removed');
    loadPhotos();
  };

  const photoCount = photos.filter((p) => !isProgramVideo(p)).length;
  const videoCount = photos.filter((p) => isProgramVideo(p)).length;
  const filteredItems = photos.filter((item) => {
    if (mediaFilter === 'photo') return !isProgramVideo(item);
    if (mediaFilter === 'video') return isProgramVideo(item);
    return true;
  });

  const liveParsedVideo = form.media_type === 'video' ? parseProgramVideoUrl(form.video_url) : null;
  const previewParsedVideo = previewItem && isProgramVideo(previewItem) ? parseProgramVideoUrl(previewItem.video_url) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white shadow-2xl flex flex-col">
        {/* Header */}
        <div className="sticky top-0 z-20 flex items-center justify-between border-b border-gray-100 bg-white/95 backdrop-blur-sm p-4 px-6">
          <div>
            <h2 className="text-base font-black text-gray-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-600" />
              <span>Society Program Photos &amp; Short Videos</span>
            </h2>
            <p className="text-xs text-gray-500">
              Add, edit, or manage field photos &amp; short videos (up to 60s) for {storeName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-gray-100 text-gray-500 transition"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Add / Edit Photo or Short Video Form */}
          <form
            ref={formRef}
            onSubmit={handleSubmit}
            className={`rounded-2xl border p-4 space-y-3.5 transition-colors ${
              editingItem
                ? 'border-amber-300 bg-amber-50/40 ring-1 ring-amber-200'
                : 'border-emerald-200 bg-emerald-50/40'
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-black uppercase tracking-wider text-emerald-950 flex items-center gap-1.5">
                {editingItem ? (
                  <>
                    <Pencil className="h-4 w-4 text-amber-600" />
                    <span className="text-amber-950">Editing: {editingItem.title}</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4 text-emerald-700" />
                    <span>Add New Society Program Media</span>
                  </>
                )}
              </h3>
              {editingItem && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-bold text-gray-600 hover:text-gray-900 bg-white border border-gray-200 rounded-lg px-2.5 py-1 transition"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            {/* Media Type Toggle: Photo vs Short Video */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-white border border-gray-200">
              <button
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, media_type: 'photo' }))}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition ${
                  form.media_type === 'photo'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>Program Photo</span>
              </button>
              <button
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, media_type: 'video' }))}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition ${
                  form.media_type === 'video'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                <VideoIcon className="h-3.5 w-3.5" />
                <span>Short Video (up to 60s)</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  {form.media_type === 'video' ? 'Short Video Title *' : 'Photo Title *'}
                </label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder={
                    form.media_type === 'video'
                      ? 'e.g. Morning Harvest & Packing Reel'
                      : 'e.g. Organic Tomato Harvest Celebration'
                  }
                  className="input-field text-xs"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Program / Initiative Name
                </label>
                <input
                  type="text"
                  value={form.program_name}
                  onChange={(e) => setForm({ ...form, program_name: e.target.value })}
                  placeholder="e.g. Annual Farmer Harvest Mela"
                  className="input-field text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Program Category
                </label>
                <select
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value as SocietyProgramPhoto['category'] })
                  }
                  className="input-field text-xs font-medium"
                >
                  {Object.entries(SOCIETY_PROGRAM_CATEGORIES).map(([catKey, meta]) => (
                    <option key={catKey} value={catKey}>
                      {meta.icon} {meta.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Date / Season Tag
                </label>
                <input
                  type="text"
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                  placeholder="e.g. Nov 2026 / Harvest 2026"
                  className="input-field text-xs"
                />
              </div>
            </div>

            {/* Short Video Upload / URL Fields */}
            {form.media_type === 'video' && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="block text-xs font-bold text-indigo-950">
                    Short Video File or Link *
                  </label>
                  <span className="text-[10px] font-semibold text-indigo-700">
                    MP4 / WebM (≤60s, 50 MB) or YouTube Shorts / Vimeo link
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-indigo-300 bg-white px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-50 transition shrink-0">
                    {uploadingVideo ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Uploading...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5" />
                        <span>Upload Video</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="video/mp4,video/webm"
                      onChange={handleVideoFileUpload}
                      disabled={uploadingVideo}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="url"
                    value={form.video_url}
                    onChange={(e) => handleVideoUrlChange(e.target.value)}
                    placeholder="Or paste MP4 / YouTube Shorts / Vimeo URL"
                    className="input-field text-xs flex-1"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-gray-600 flex items-center gap-1">
                    <Clock className="h-3 w-3 text-indigo-500" />
                    Duration (seconds, max 60):
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={form.duration_seconds || ''}
                    onChange={(e) =>
                      setForm({ ...form, duration_seconds: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })
                    }
                    placeholder="e.g. 30"
                    className="input-field text-xs w-24 py-1"
                  />
                </div>

                {/* Live Video Preview */}
                {liveParsedVideo && (
                  <div className="mt-2 rounded-xl overflow-hidden border border-indigo-200 bg-black aspect-video max-h-44">
                    {liveParsedVideo.kind === 'direct' ? (
                      <video
                        src={liveParsedVideo.src}
                        poster={form.image_url || undefined}
                        className="h-full w-full object-contain"
                        controls
                        preload="metadata"
                      />
                    ) : (
                      <iframe
                        src={liveParsedVideo.embedUrl}
                        title="Video preview"
                        className="h-full w-full"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Photo Upload or Video Thumbnail Cover */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                {form.media_type === 'video' ? 'Cover / Thumbnail Photo (optional)' : 'Program Photo *'}
              </label>
              <div className="flex items-center gap-2">
                <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50 transition shrink-0">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadingImage ? 'Uploading...' : 'Upload Image'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageFileUpload}
                    disabled={uploadingImage}
                    className="hidden"
                  />
                </label>
                <input
                  type="url"
                  value={form.image_url}
                  onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                  placeholder={
                    form.media_type === 'video'
                      ? 'Auto-filled for YouTube, or paste thumbnail URL'
                      : 'Or paste photo image URL (https://...)'
                  }
                  className="input-field text-xs flex-1"
                />
              </div>

              {form.image_url && isSafeMediaUrl(form.image_url) && (
                <div className="mt-2 relative h-20 w-36 rounded-xl overflow-hidden border border-emerald-200 bg-gray-100">
                  <img
                    src={form.image_url}
                    alt="Preview"
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, image_url: '' }))}
                    className="absolute top-1 right-1 rounded-full bg-black/60 text-white p-0.5 hover:bg-black"
                    title="Clear image"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Description / Highlights
              </label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Brief note on farmer participation, crops showcased, or training takeaways"
                className="input-field text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              {editingItem && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="btn-secondary text-xs px-3 py-2"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={saving || uploadingImage || uploadingVideo}
                className="btn-primary text-xs px-4 py-2 flex items-center gap-1.5 shadow-sm"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                  </>
                ) : editingItem ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> Update {form.media_type === 'video' ? 'Short Video' : 'Photo'}
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" /> Save {form.media_type === 'video' ? 'Short Video' : 'Program Photo'}
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Existing Program Photos & Short Videos List */}
          <div>
            <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-gray-600">
                  Existing Program Media ({photos.length})
                </h3>
                <p className="text-[11px] text-gray-400">
                  Click the pencil icon on any photo or video to edit it
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-gray-100 p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setMediaFilter('all')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    mediaFilter === 'all' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  All ({photos.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMediaFilter('photo')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    mediaFilter === 'photo' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Photos ({photoCount})
                </button>
                <button
                  type="button"
                  onClick={() => setMediaFilter('video')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    mediaFilter === 'video' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Videos ({videoCount})
                </button>
              </div>
            </div>

            {loading ? (
              <div className="py-8 text-center">
                <Loader2 className="h-5 w-5 animate-spin mx-auto text-emerald-600" />
              </div>
            ) : filteredItems.length === 0 ? (
              <p className="text-xs text-gray-400 italic py-4 text-center">
                No {mediaFilter === 'video' ? 'short videos' : mediaFilter === 'photo' ? 'program photos' : 'program media'} available yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredItems.map((item) => {
                  const catMeta =
                    SOCIETY_PROGRAM_CATEGORIES[item.category] ||
                    SOCIETY_PROGRAM_CATEGORIES.harvest_festival;
                  const isVid = isProgramVideo(item);
                  const isBeingEdited = editingItem?.id === item.id;
                  const durationLabel = formatVideoDuration(item.duration_seconds);

                  return (
                    <div
                      key={item.id}
                      className={`flex items-center gap-3 p-2.5 rounded-2xl bg-white border shadow-2xs group transition ${
                        isBeingEdited
                          ? 'border-amber-400 ring-2 ring-amber-200 bg-amber-50/30'
                          : 'border-gray-200'
                      }`}
                    >
                      <div
                        onClick={() => setPreviewItem(item)}
                        className="relative h-16 w-20 shrink-0 cursor-pointer overflow-hidden rounded-xl bg-gray-900 border border-gray-200"
                        title={isVid ? 'Play short video' : 'Preview photo'}
                      >
                        {item.image_url ? (
                          <img
                            src={item.image_url}
                            alt={item.title}
                            className="h-full w-full object-cover transition-transform group-hover:scale-105"
                          />
                        ) : isVid && item.video_url ? (
                          <video
                            src={item.video_url}
                            className="h-full w-full object-cover"
                            preload="metadata"
                            muted
                          />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-gray-400">
                            <VideoIcon className="h-5 w-5" />
                          </div>
                        )}

                        {isVid ? (
                          <>
                            <div className="absolute inset-0 bg-black/30 flex items-center justify-center text-white">
                              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600/90 shadow-md">
                                <Play className="h-3.5 w-3.5 fill-white ml-0.5" />
                              </span>
                            </div>
                            {durationLabel && (
                              <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 py-0.2 text-[9px] font-bold text-white">
                                {durationLabel}
                              </span>
                            )}
                          </>
                        ) : (
                          <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                            <Eye className="h-3.5 w-3.5" />
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1 flex-wrap">
                          {isVid && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              <VideoIcon className="h-2.5 w-2.5" /> Video
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${catMeta.badgeColor}`}
                          >
                            {catMeta.icon} {catMeta.label}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-gray-900 truncate mt-1">
                          {item.title}
                        </p>
                        <p className="text-[10px] text-gray-400 truncate">
                          {item.program_name} {item.date ? `• ${item.date}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-col gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(item)}
                          className={`p-1.5 rounded-lg transition ${
                            isBeingEdited
                              ? 'bg-amber-100 text-amber-700'
                              : 'text-gray-400 hover:text-emerald-700 hover:bg-emerald-50'
                          }`}
                          title={isVid ? 'Edit Short Video' : 'Edit Photo'}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="text-gray-400 hover:text-rose-600 p-1.5 rounded-lg hover:bg-rose-50 transition"
                          title={isVid ? 'Delete Short Video' : 'Delete Photo'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Media Lightbox (Photo Zoom or Video Player) */}
        {previewItem && (
          <div
            className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4"
            onClick={() => setPreviewItem(null)}
          >
            <div
              className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-white p-2 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {isProgramVideo(previewItem) && previewParsedVideo ? (
                <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                  {previewParsedVideo.kind === 'direct' ? (
                    <video
                      src={previewParsedVideo.src}
                      poster={previewItem.image_url || undefined}
                      className="h-full w-full object-contain"
                      controls
                      autoPlay
                      playsInline
                    />
                  ) : (
                    <iframe
                      src={previewParsedVideo.embedUrl}
                      title={previewItem.title}
                      className="h-full w-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  )}
                </div>
              ) : (
                <img
                  src={previewItem.image_url}
                  alt={previewItem.title}
                  className="w-full max-h-[75vh] object-contain rounded-xl"
                />
              )}

              <div className="px-2 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-gray-900 truncate">{previewItem.title}</p>
                  <p className="text-[11px] text-gray-500 truncate">{previewItem.program_name}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const target = previewItem;
                    setPreviewItem(null);
                    handleStartEdit(target);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700 shrink-0"
                >
                  <Pencil className="h-3 w-3" /> Edit
                </button>
              </div>

              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="absolute top-4 right-4 bg-black/60 text-white rounded-full p-1 hover:bg-black"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
