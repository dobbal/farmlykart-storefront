import type { SocietyProgramPhoto } from './types';
import { supabase, resilientInsert, resilientUpdate } from './supabase';
import { getAdminAuthHeaders } from './adminSession';

export const SOCIETY_PROGRAM_CATEGORIES: Record<
  SocietyProgramPhoto['category'],
  { label: string; badgeColor: string; icon: string }
> = {
  harvest_festival: {
    label: 'Harvest Festival',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-200',
    icon: '🌾',
  },
  farmer_training: {
    label: 'Farmer Training',
    badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    icon: '📚',
  },
  society_meet: {
    label: 'Society Member Meet',
    badgeColor: 'bg-blue-100 text-blue-800 border-blue-200',
    icon: '🤝',
  },
  procurement: {
    label: 'Procurement Drive',
    badgeColor: 'bg-purple-100 text-purple-800 border-purple-200',
    icon: '⚖️',
  },
  processing: {
    label: 'Processing & Quality',
    badgeColor: 'bg-teal-100 text-teal-800 border-teal-200',
    icon: '⚙️',
  },
};

export const DEFAULT_SOCIETY_PROGRAM_PHOTOS: Omit<SocietyProgramPhoto, 'id' | 'created_at'>[] = [
  {
    store_id: 'default',
    title: 'Kisan Organic Harvest Mela & Direct Produce Fair',
    program_name: 'Annual Society Harvest Festival',
    description: 'Farming society members displaying natural, residue-free seasonal vegetables and heirloom grains harvested this season.',
    image_url: 'https://images.unsplash.com/photo-1595974482597-4b8da8879bc5?auto=format&fit=crop&w=1000&q=80',
    media_type: 'photo',
    date: 'Harvest Season',
    category: 'harvest_festival',
    is_active: true,
  },
  {
    store_id: 'default',
    title: 'Society Soil Health & Natural Farming Workshop',
    program_name: 'Zero-Budget Natural Farming Training',
    description: 'Expert agronomists training over 80 society farmer members in bio-fertilizers, neem-based pest control, and drip irrigation.',
    image_url: 'https://images.unsplash.com/photo-1592982537447-7440770cbfc9?auto=format&fit=crop&w=1000&q=80',
    media_type: 'photo',
    date: 'Recent Program',
    category: 'farmer_training',
    is_active: true,
  },
  {
    store_id: 'default',
    title: 'Farming Society General Body & Dividend Meet',
    program_name: 'Member Transparency & Planning Meet',
    description: 'Society members reviewing seasonal yields, digital UPI payouts, and welfare funds distribution for member families.',
    image_url: 'https://images.unsplash.com/photo-1628352081506-83c43123ed6d?auto=format&fit=crop&w=1000&q=80',
    media_type: 'photo',
    date: 'Annual Meet',
    category: 'society_meet',
    is_active: true,
  },
  {
    store_id: 'default',
    title: 'Farmgate Weighing & Direct Fair Price Procurement',
    program_name: 'Kisan Produce Procurement Drive',
    description: 'Electronic weighing and spot digital settlement at the farming society collection center with 0% middleman deduction.',
    image_url: 'https://images.unsplash.com/photo-1615811361523-6bd03d7748e7?auto=format&fit=crop&w=1000&q=80',
    media_type: 'photo',
    date: 'Daily Morning Drive',
    category: 'procurement',
    is_active: true,
  },
  {
    store_id: 'default',
    title: 'Society Cold-Pressed Oil & Grain Sorting Unit',
    program_name: 'Agri-Processing & Eco-Packaging Operations',
    description: 'Wood-churned traditional oil extraction and clean grain grading conducted directly at the farming society processing facility.',
    image_url: 'https://images.unsplash.com/photo-1500937386664-56d1dfef3854?auto=format&fit=crop&w=1000&q=80',
    media_type: 'photo',
    date: 'Facility Operations',
    category: 'processing',
    is_active: true,
  },
];

const LOCAL_STORAGE_KEY = 'farmlykart_society_photos_v1';
const SERVER_ENDPOINT = '/api/society-photos';

interface PersistedSocietyMediaState {
  items: SocietyProgramPhoto[];
  deletedIds: string[];
}

export interface ParsedProgramVideo {
  kind: 'direct' | 'youtube' | 'vimeo';
  src: string;
  embedUrl?: string;
  thumbnailUrl?: string;
}

/**
 * Validates that a user-provided image/video URL uses a safe protocol.
 */
export function isSafeMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Determines whether a program media item is a short video.
 */
export function isProgramVideo(item: Partial<SocietyProgramPhoto>): boolean {
  return item.media_type === 'video' || Boolean(item.video_url && item.video_url.trim());
}

/**
 * Parses direct MP4/WebM URLs, YouTube / YouTube Shorts links, or Vimeo links into safe playable sources.
 */
export function parseProgramVideoUrl(rawUrl?: string | null): ParsedProgramVideo | null {
  if (!rawUrl || !isSafeMediaUrl(rawUrl)) return null;
  const trimmed = rawUrl.trim();

  // YouTube (standard watch, shorts, youtu.be, embed)
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
  );
  if (ytMatch?.[1]) {
    const id = ytMatch[1];
    return {
      kind: 'youtube',
      src: trimmed,
      embedUrl: `https://www.youtube.com/embed/${id}?rel=0&modestbranding=1`,
      thumbnailUrl: `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
    };
  }

  // Vimeo
  const vimeoMatch = trimmed.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeoMatch?.[1]) {
    const id = vimeoMatch[1];
    return {
      kind: 'vimeo',
      src: trimmed,
      embedUrl: `https://player.vimeo.com/video/${id}`,
    };
  }

  // Direct video URL (MP4, WebM, MOV, Supabase Storage, etc.)
  return {
    kind: 'direct',
    src: trimmed,
  };
}

/**
 * Formats seconds into mm:ss for short video duration badges.
 */
export function formatVideoDuration(seconds?: number): string {
  if (!seconds || seconds <= 0 || !Number.isFinite(seconds)) return '';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function normalizePersistedState(raw: unknown): PersistedSocietyMediaState {
  if (!raw) return { items: [], deletedIds: [] };
  if (Array.isArray(raw)) {
    return { items: raw as SocietyProgramPhoto[], deletedIds: [] };
  }
  if (typeof raw === 'object') {
    const obj = raw as Partial<PersistedSocietyMediaState>;
    return {
      items: Array.isArray(obj.items) ? obj.items : [],
      deletedIds: Array.isArray(obj.deletedIds) ? obj.deletedIds : [],
    };
  }
  return { items: [], deletedIds: [] };
}

function getStoredLocalState(): PersistedSocietyMediaState {
  if (typeof window === 'undefined') return { items: [], deletedIds: [] };
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return { items: [], deletedIds: [] };
    return normalizePersistedState(JSON.parse(raw));
  } catch {
    return { items: [], deletedIds: [] };
  }
}

function saveLocalState(state: PersistedSocietyMediaState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent('farmlykart_society_photos_updated'));
  } catch {
    // ignore storage quota issues
  }
}

async function readServerState(): Promise<PersistedSocietyMediaState | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch(SERVER_ENDPOINT, { method: 'GET' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data) return null;
    return normalizePersistedState(data);
  } catch {
    return null;
  }
}

async function writeServerState(state: PersistedSocietyMediaState): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await fetch(SERVER_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAdminAuthHeaders(),
      },
      body: JSON.stringify(state),
    });
  } catch {
    // ignore when offline
  }
}

function mergeStates(
  serverState: PersistedSocietyMediaState | null,
  localState: PersistedSocietyMediaState
): PersistedSocietyMediaState {
  if (!serverState) return localState;
  const deletedSet = new Set<string>([...serverState.deletedIds, ...localState.deletedIds]);
  const map = new Map<string, SocietyProgramPhoto>();

  for (const item of localState.items) {
    if (!deletedSet.has(item.id)) map.set(item.id, item);
  }
  // Server state takes precedence for cross-device consistency
  for (const item of serverState.items) {
    if (!deletedSet.has(item.id)) map.set(item.id, item);
  }

  return {
    items: Array.from(map.values()),
    deletedIds: Array.from(deletedSet),
  };
}

/**
 * Loads program photos and short videos for a given store ID, merging database, shared server state,
 * local cache, and editable default showcase items.
 */
export async function getSocietyProgramPhotos(storeId?: string): Promise<SocietyProgramPhoto[]> {
  const localState = getStoredLocalState();
  const serverState = await readServerState();
  const merged = mergeStates(serverState, localState);

  if (serverState) {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }

  const deletedSet = new Set(merged.deletedIds);
  const matchesStore = (item: SocietyProgramPhoto) =>
    !storeId || item.store_id === storeId || item.store_id === 'default';

  const dbItems: SocietyProgramPhoto[] = [];
  try {
    let query = supabase.from('society_program_photos').select('*').eq('is_active', true);
    if (storeId) {
      query = query.or(`store_id.eq.${storeId},store_id.eq.default`);
    }
    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      dbItems.push(...(data as SocietyProgramPhoto[]));
    }
  } catch {
    // fallback to shared server & local cache
  }

  // Build ordered map: saved edits/additions override defaults cleanly
  const byId = new Map<string, SocietyProgramPhoto>();

  // 1. Add user-saved / edited items from server+local state first (newest first)
  for (const item of merged.items) {
    if (!deletedSet.has(item.id) && matchesStore(item)) {
      byId.set(item.id, {
        ...item,
        media_type: isProgramVideo(item) ? 'video' : 'photo',
      });
    }
  }

  // 2. Merge Supabase items (preserving any richer local video fields if DB schema stripped them)
  for (const dbItem of dbItems) {
    if (deletedSet.has(dbItem.id) || !matchesStore(dbItem)) continue;
    const existing = byId.get(dbItem.id);
    if (existing) {
      byId.set(dbItem.id, {
        ...dbItem,
        ...existing,
        media_type: isProgramVideo(existing) || isProgramVideo(dbItem) ? 'video' : 'photo',
      });
    } else {
      byId.set(dbItem.id, {
        ...dbItem,
        media_type: isProgramVideo(dbItem) ? 'video' : 'photo',
      });
    }
  }

  // 3. Append default curated photos only if not already overridden or deleted
  for (let idx = 0; idx < DEFAULT_SOCIETY_PROGRAM_PHOTOS.length; idx++) {
    const dp = DEFAULT_SOCIETY_PROGRAM_PHOTOS[idx];
    const defaultId = `default-prog-${idx + 1}`;
    if (!deletedSet.has(defaultId) && !byId.has(defaultId)) {
      byId.set(defaultId, {
        ...dp,
        id: defaultId,
        store_id: storeId || 'default',
        created_at: new Date(Date.now() - idx * 86400000).toISOString(),
      });
    }
  }

  return Array.from(byId.values());
}

/**
 * Adds a new program photo or short video for a farming society store.
 */
export async function addSocietyProgramPhoto(
  photo: Omit<SocietyProgramPhoto, 'id' | 'created_at'>
): Promise<{
  success: boolean;
  photo?: SocietyProgramPhoto;
  message?: string;
}> {
  const mediaType = photo.media_type === 'video' || Boolean(photo.video_url?.trim()) ? 'video' : 'photo';
  const parsedVideo = mediaType === 'video' ? parseProgramVideoUrl(photo.video_url) : null;
  const resolvedThumb =
    photo.image_url?.trim() ||
    parsedVideo?.thumbnailUrl ||
    '';

  const newPhoto: SocietyProgramPhoto = {
    ...photo,
    image_url: resolvedThumb,
    media_type: mediaType,
    video_url: mediaType === 'video' ? photo.video_url?.trim() || '' : '',
    duration_seconds: mediaType === 'video' ? photo.duration_seconds || 0 : undefined,
    id: `prog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    created_at: new Date().toISOString(),
  };

  let savedItem = newPhoto;

  // Try saving to Supabase first (resilientInsert automatically drops columns not yet in DB schema)
  try {
    const { data, error } = await resilientInsert('society_program_photos', newPhoto);
    if (!error && data) {
      savedItem = {
        ...(data as SocietyProgramPhoto),
        media_type: newPhoto.media_type,
        video_url: newPhoto.video_url,
        duration_seconds: newPhoto.duration_seconds,
      };
    }
  } catch (err) {
    console.warn('[SocietyPrograms] Database insert fallback to shared server/local storage:', err);
  }

  const currentServer = await readServerState();
  const baseState = mergeStates(currentServer, getStoredLocalState());
  const nextState: PersistedSocietyMediaState = {
    items: [savedItem, ...baseState.items.filter((item) => item.id !== savedItem.id)],
    deletedIds: baseState.deletedIds.filter((id) => id !== savedItem.id),
  };

  saveLocalState(nextState);
  await writeServerState(nextState);

  return {
    success: true,
    photo: savedItem,
    message:
      mediaType === 'video'
        ? 'Society short video added successfully!'
        : 'Society program photo added successfully!',
  };
}

/**
 * Updates an existing society program photo or short video (including default showcase items).
 */
export async function updateSocietyProgramPhoto(
  photoId: string,
  updates: Partial<Omit<SocietyProgramPhoto, 'id' | 'created_at'>> & { store_id?: string }
): Promise<{
  success: boolean;
  photo?: SocietyProgramPhoto;
  message?: string;
}> {
  const currentServer = await readServerState();
  const baseState = mergeStates(currentServer, getStoredLocalState());

  // Locate existing item from saved state or defaults
  let existing = baseState.items.find((item) => item.id === photoId);
  if (!existing && photoId.startsWith('default-prog-')) {
    const idx = Number(photoId.replace('default-prog-', '')) - 1;
    const dp = DEFAULT_SOCIETY_PROGRAM_PHOTOS[idx];
    if (dp) {
      existing = {
        ...dp,
        id: photoId,
        store_id: updates.store_id || 'default',
        created_at: new Date(Date.now() - idx * 86400000).toISOString(),
      };
    }
  }

  const mergedCandidate: SocietyProgramPhoto = {
    id: photoId,
    store_id: updates.store_id || existing?.store_id || 'default',
    title: updates.title ?? existing?.title ?? 'Society Program',
    program_name: updates.program_name ?? existing?.program_name ?? 'Farming Society Program',
    description: updates.description ?? existing?.description ?? '',
    image_url: updates.image_url ?? existing?.image_url ?? '',
    media_type: updates.media_type ?? existing?.media_type ?? 'photo',
    video_url: updates.video_url ?? existing?.video_url ?? '',
    duration_seconds: updates.duration_seconds ?? existing?.duration_seconds,
    date: updates.date ?? existing?.date ?? '',
    category: updates.category ?? existing?.category ?? 'harvest_festival',
    is_active: updates.is_active ?? existing?.is_active ?? true,
    created_at: existing?.created_at || new Date().toISOString(),
  };

  const isVideo = mergedCandidate.media_type === 'video' || Boolean(mergedCandidate.video_url?.trim());
  const parsedVideo = isVideo ? parseProgramVideoUrl(mergedCandidate.video_url) : null;

  const updatedItem: SocietyProgramPhoto = {
    ...mergedCandidate,
    media_type: isVideo ? 'video' : 'photo',
    video_url: isVideo ? mergedCandidate.video_url?.trim() || '' : '',
    image_url: mergedCandidate.image_url?.trim() || parsedVideo?.thumbnailUrl || '',
    duration_seconds: isVideo ? mergedCandidate.duration_seconds || 0 : undefined,
  };

  // Attempt Supabase update when editing a DB-backed record
  if (!photoId.startsWith('default-prog-')) {
    try {
      await resilientUpdate('society_program_photos', 'id', photoId, updatedItem);
    } catch (err) {
      console.warn('[SocietyPrograms] Database update fallback to shared server/local storage:', err);
    }
  }

  const hasExistingInState = baseState.items.some((item) => item.id === photoId);
  const nextItems = hasExistingInState
    ? baseState.items.map((item) => (item.id === photoId ? updatedItem : item))
    : [updatedItem, ...baseState.items];

  const nextState: PersistedSocietyMediaState = {
    items: nextItems,
    deletedIds: baseState.deletedIds.filter((id) => id !== photoId),
  };

  saveLocalState(nextState);
  await writeServerState(nextState);

  return {
    success: true,
    photo: updatedItem,
    message:
      updatedItem.media_type === 'video'
        ? 'Society short video updated successfully!'
        : 'Society program photo updated successfully!',
  };
}

/**
 * Deletes a program photo or short video (including default showcase items).
 */
export async function deleteSocietyProgramPhoto(photoId: string): Promise<boolean> {
  if (!photoId.startsWith('default-prog-')) {
    try {
      await supabase.from('society_program_photos').delete().eq('id', photoId);
    } catch {
      // ignore
    }
  }

  const currentServer = await readServerState();
  const baseState = mergeStates(currentServer, getStoredLocalState());
  const nextDeleted = Array.from(new Set([...baseState.deletedIds, photoId]));

  const nextState: PersistedSocietyMediaState = {
    items: baseState.items.filter((p) => p.id !== photoId),
    deletedIds: nextDeleted,
  };

  saveLocalState(nextState);
  await writeServerState(nextState);
  return true;
}
