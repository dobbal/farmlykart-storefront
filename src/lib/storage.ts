import { supabase } from '@/lib/supabase';

const MAX_MARKETING_ASSET_SIZE = 5 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm']);
const MAX_VIDEO_DURATION_SECONDS = 60;

export async function uploadMarketingAsset(
  file: File,
  folder: 'stores' | 'products' | 'banners',
): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Choose a JPG, PNG, or WebP image.');
  }

  if (file.size > MAX_MARKETING_ASSET_SIZE) {
    throw new Error('Images must be 5 MB or smaller.');
  }

  const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const path = `${folder}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('marketing-assets').upload(path, file, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false,
  });

  if (error) {
    throw new Error('Could not upload the image. Please try again.');
  }

  const { data } = supabase.storage.from('marketing-assets').getPublicUrl(path);
  return data.publicUrl;
}

export async function uploadMarketingVideo(
  file: File,
  folder: 'videos',
): Promise<{ url: string; durationSeconds: number }> {
  if (!ALLOWED_VIDEO_TYPES.has(file.type)) {
    throw new Error('Choose an MP4 or WebM video.');
  }

  if (file.size > MAX_VIDEO_SIZE) {
    throw new Error('Videos must be 50 MB or smaller.');
  }

  const durationSeconds = await getVideoDuration(file);
  if (durationSeconds > MAX_VIDEO_DURATION_SECONDS) {
    throw new Error(`Videos must be 60 seconds or shorter. Yours is ${Math.round(durationSeconds)}s.`);
  }

  const extension = file.name.split('.').pop()?.toLowerCase() || 'mp4';
  const path = `${folder}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('marketing-assets').upload(path, file, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false,
  });

  if (error) {
    throw new Error('Could not upload the video. Please try again.');
  }

  const { data } = supabase.storage.from('marketing-assets').getPublicUrl(path);
  return { url: data.publicUrl, durationSeconds: Math.round(durationSeconds) };
}

function getVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(video.src);
      resolve(video.duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(video.src);
      reject(new Error('Could not read video duration. Make sure the file is a valid video.'));
    };
    video.src = URL.createObjectURL(file);
  });
}
