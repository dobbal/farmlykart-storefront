import { useEffect, useState, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Eye,
  X,
  Calendar,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Award,
  ChevronLeft,
  ChevronRight,
  Play,
  Video as VideoIcon,
} from 'lucide-react';
import type { SocietyProgramPhoto } from '@/lib/types';
import {
  getSocietyProgramPhotos,
  isProgramVideo,
  parseProgramVideoUrl,
  formatVideoDuration,
} from '@/lib/societyPrograms';

interface SocietyProgramsGalleryProps {
  storeId?: string;
  storeName?: string;
  onOpenManage?: () => void;
  canManage?: boolean;
}

export function SocietyProgramsGallery({
  storeId,
  storeName,
  onOpenManage,
  canManage = false,
}: SocietyProgramsGalleryProps) {
  const { t } = useTranslation();
  const [photos, setPhotos] = useState<SocietyProgramPhoto[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [mediaFilter, setMediaFilter] = useState<'all' | 'photo' | 'video'>('all');
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [activePhoto, setActivePhoto] = useState<SocietyProgramPhoto | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadPhotos = useCallback(async () => {
    setLoading(true);
    const data = await getSocietyProgramPhotos(storeId);
    setPhotos(data);
    setLoading(false);
  }, [storeId]);

  useEffect(() => {
    loadPhotos();
    const handleUpdate = () => loadPhotos();
    window.addEventListener('farmlykart_society_photos_updated', handleUpdate);
    return () => window.removeEventListener('farmlykart_society_photos_updated', handleUpdate);
  }, [loadPhotos]);

  const videoCount = photos.filter((item) => isProgramVideo(item)).length;
  const photoCount = photos.length - videoCount;

  const visibleItems = photos.filter((item) => {
    if (mediaFilter === 'photo') return !isProgramVideo(item);
    if (mediaFilter === 'video') return isProgramVideo(item);
    return true;
  });

  // Reset index cleanly if filter or list size changes
  useEffect(() => {
    if (currentIndex >= visibleItems.length) {
      setCurrentIndex(0);
    }
  }, [visibleItems.length, currentIndex]);

  // Auto-slide carousel every 5 seconds when not paused
  useEffect(() => {
    if (visibleItems.length <= 1 || isPaused || activePhoto) return;

    timerRef.current = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % visibleItems.length);
    }, 5000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [visibleItems.length, isPaused, activePhoto]);

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev === 0 ? visibleItems.length - 1 : prev - 1));
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev + 1) % visibleItems.length);
  };

  if (loading) {
    return (
      <div className="p-8 text-center bg-gray-50 rounded-2xl border border-gray-100 animate-pulse">
        <RefreshCw className="h-5 w-5 animate-spin mx-auto text-emerald-600" />
        <p className="text-xs text-gray-400 mt-2 font-medium">Loading society program gallery...</p>
      </div>
    );
  }

  if (photos.length === 0) {
    return null;
  }

  const currentItem = visibleItems[currentIndex] || visibleItems[0] || photos[0];
  const currentIsVideo = isProgramVideo(currentItem);
  const currentDuration = formatVideoDuration(currentItem.duration_seconds);
  const activeParsedVideo =
    activePhoto && isProgramVideo(activePhoto) ? parseProgramVideoUrl(activePhoto.video_url) : null;

  return (
    <div className="space-y-3 pt-2">
      {/* Header with Title & Manage Button */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 border border-emerald-200">
            <Award className="h-3 w-3 text-emerald-600" />
            <span>{t('programs.badge')}</span>
          </div>
          <h2 className="text-sm font-black text-gray-900 mt-1 flex items-center gap-1.5 flex-wrap">
            <span>{t('programs.title')}</span>
            <span className="text-xs font-semibold text-gray-400">({photos.length})</span>
            {videoCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                <VideoIcon className="h-2.5 w-2.5" />
                {videoCount} Short {videoCount === 1 ? 'Video' : 'Videos'}
              </span>
            )}
          </h2>
          <p className="text-[11px] text-gray-500">{t('programs.subtitle')}</p>
        </div>

        {canManage && onOpenManage && (
          <button
            type="button"
            onClick={onOpenManage}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition shadow-2xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('programs.addPhotos')}</span>
          </button>
        )}
      </div>

      {/* Media Filter Bar when short videos exist */}
      {videoCount > 0 && photoCount > 0 && (
        <div className="flex items-center gap-1.5">
          {[
            { key: 'all' as const, label: `All (${photos.length})` },
            { key: 'photo' as const, label: `Photos (${photoCount})` },
            { key: 'video' as const, label: `Short Videos (${videoCount})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setMediaFilter(tab.key);
                setCurrentIndex(0);
              }}
              className={`rounded-full px-3 py-1 text-[11px] font-bold border transition ${
                mediaFilter === tab.key
                  ? tab.key === 'video'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Program Photos & Short Videos Slide Carousel */}
      <div
        className="relative overflow-hidden rounded-3xl bg-gray-900 shadow-md border border-gray-200/90 group"
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onTouchStart={() => setIsPaused(true)}
        onTouchEnd={() => setIsPaused(false)}
      >
        {/* Main Slide Media */}
        <div
          className="relative aspect-16/10 w-full cursor-pointer bg-black overflow-hidden"
          onClick={() => setActivePhoto(currentItem)}
        >
          {currentItem.image_url ? (
            <img
              src={currentItem.image_url}
              alt={currentItem.title}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-102"
              loading="lazy"
            />
          ) : currentIsVideo && currentItem.video_url ? (
            <video
              src={currentItem.video_url}
              className="h-full w-full object-cover"
              preload="metadata"
              muted
              playsInline
            />
          ) : (
            <div className="h-full w-full flex items-center justify-center bg-gray-900 text-gray-500">
              <VideoIcon className="h-10 w-10" />
            </div>
          )}

          {/* Scrim Gradient for Readability */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent pointer-events-none" />

          {/* Centered Play Button for Short Videos */}
          {currentIsVideo && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600/90 text-white shadow-xl ring-4 ring-white/30 backdrop-blur-xs transition-transform group-hover:scale-110">
                <Play className="h-6 w-6 fill-white ml-0.5" />
              </div>
            </div>
          )}

          {/* Slide Counter Pill */}
          <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-0.5 text-[10px] font-extrabold text-white backdrop-blur-md border border-white/20">
            {currentIsVideo ? (
              <VideoIcon className="h-3 w-3 text-indigo-300" />
            ) : (
              <ImageIcon className="h-3 w-3 text-emerald-400" />
            )}
            <span>
              {currentIndex + 1} / {visibleItems.length}
            </span>
          </div>

          {/* Action / Media Hint Badge */}
          <div className="absolute top-3 left-3 z-10 flex items-center gap-1.5">
            {currentIsVideo ? (
              <div className="flex items-center gap-1 rounded-full bg-indigo-600/95 px-2.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-md shadow-xs">
                <Play className="h-3 w-3 fill-white" />
                <span>Play Short Video{currentDuration ? ` • ${currentDuration}` : ''}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-0.5 text-[10px] font-bold text-gray-800 backdrop-blur-md shadow-xs opacity-90 group-hover:opacity-100">
                <Eye className="h-3 w-3 text-emerald-600" />
                <span>Tap to enlarge</span>
              </div>
            )}
          </div>

          {/* Slide Caption Info */}
          <div className="absolute bottom-0 left-0 right-0 p-4 text-white z-10">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              {currentItem.program_name}
            </p>
            <h3 className="text-sm font-extrabold text-white leading-snug line-clamp-2 mt-0.5">
              {currentItem.title}
            </h3>
            {currentItem.date && (
              <div className="mt-1 flex items-center gap-1 text-[10px] text-gray-300 font-medium">
                <Calendar className="h-3 w-3 text-emerald-400" />
                <span>{currentItem.date}</span>
              </div>
            )}
          </div>
        </div>

        {/* Carousel Navigation Arrows */}
        {visibleItems.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-white/80 text-gray-900 shadow-md backdrop-blur-xs transition hover:bg-white hover:scale-110 active:scale-90"
              aria-label="Previous slide"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-white/80 text-gray-900 shadow-md backdrop-blur-xs transition hover:bg-white hover:scale-110 active:scale-90"
              aria-label="Next slide"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}

        {/* Slide Dots / Pagination */}
        {visibleItems.length > 1 && (
          <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 pb-1 pointer-events-none">
            {visibleItems.map((item, idx) => (
              <span
                key={item.id || idx}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  idx === currentIndex
                    ? isProgramVideo(item)
                      ? 'w-5 bg-indigo-400 shadow-xs'
                      : 'w-5 bg-emerald-400 shadow-xs'
                    : 'w-1.5 bg-white/50'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Mini Thumbnails Strip */}
      {visibleItems.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-hide -mx-1 px-1">
          {visibleItems.map((item, idx) => {
            const isSelected = idx === currentIndex;
            const itemIsVideo = isProgramVideo(item);
            return (
              <button
                key={item.id || idx}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                className={`relative shrink-0 h-14 w-20 overflow-hidden rounded-xl border-2 bg-gray-900 transition-all duration-200 cursor-pointer ${
                  isSelected
                    ? itemIsVideo
                      ? 'border-indigo-600 ring-2 ring-indigo-300 shadow-xs scale-102'
                      : 'border-emerald-600 ring-2 ring-emerald-300 shadow-xs scale-102'
                    : 'border-transparent opacity-65 hover:opacity-100 hover:border-gray-300'
                }`}
              >
                {item.image_url ? (
                  <img
                    src={item.image_url}
                    alt={item.title}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : itemIsVideo && item.video_url ? (
                  <video
                    src={item.video_url}
                    className="h-full w-full object-cover"
                    preload="metadata"
                    muted
                  />
                ) : (
                  <div className="h-full w-full flex items-center justify-center text-gray-400">
                    <VideoIcon className="h-4 w-4" />
                  </div>
                )}

                {itemIsVideo && (
                  <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600/90 text-white shadow-sm">
                      <Play className="h-3 w-3 fill-white ml-0.5" />
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Lightbox Modal for Photo Details & Short Video Playback */}
      {activePhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-xs p-4 animate-fade-in"
          onClick={() => setActivePhoto(null)}
        >
          <div
            className="relative w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Media */}
            <div className="relative aspect-16/10 w-full bg-black">
              {isProgramVideo(activePhoto) && activeParsedVideo ? (
                activeParsedVideo.kind === 'direct' ? (
                  <video
                    src={activeParsedVideo.src}
                    poster={activePhoto.image_url || undefined}
                    className="h-full w-full object-contain"
                    controls
                    autoPlay
                    playsInline
                  />
                ) : (
                  <iframe
                    src={activeParsedVideo.embedUrl}
                    title={activePhoto.title}
                    className="h-full w-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                )
              ) : (
                <img
                  src={activePhoto.image_url}
                  alt={activePhoto.title}
                  className="h-full w-full object-contain"
                />
              )}
              <button
                type="button"
                onClick={() => setActivePhoto(null)}
                className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black transition cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {isProgramVideo(activePhoto) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                      <VideoIcon className="h-3 w-3" />
                      Short Video{formatVideoDuration(activePhoto.duration_seconds) ? ` • ${formatVideoDuration(activePhoto.duration_seconds)}` : ''}
                    </span>
                  )}
                  <p className="text-xs font-bold text-emerald-700 uppercase tracking-wide">
                    {activePhoto.program_name}
                  </p>
                </div>
                {activePhoto.date && (
                  <span className="text-[11px] font-semibold text-gray-500 flex items-center gap-1">
                    <Calendar className="h-3 w-3 text-gray-400" /> {activePhoto.date}
                  </span>
                )}
              </div>
              <h3 className="text-base font-black text-gray-900 leading-snug">
                {activePhoto.title}
              </h3>
              <p className="text-xs text-gray-600 leading-relaxed pt-1">
                {activePhoto.description ||
                  'Farming society collective initiative supporting rural farmer members and direct community farm-to-table access.'}
              </p>
              <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
                <span>{storeName || 'Farming Society'} Community Archive</span>
                <button
                  type="button"
                  onClick={() => setActivePhoto(null)}
                  className="font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  {isProgramVideo(activePhoto) ? 'Close Video' : 'Close Photo'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
