import { API_BASE_URL } from './api.js';
import { supabase } from './supabase.js';
import { PORTRAIT_SIZE } from './portraitSize.js';
export const PORTRAIT_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';

export function encodePortrait(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob || blob.size > 5 * 1024 * 1024) reject(new Error('This photo could not be prepared. Try another photo.'));
      else resolve(new File([blob], 'portrait.png', { type: 'image/png' }));
    }, 'image/png');
  });
}

export function renderPortrait(image, area, rotation) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PORTRAIT_SIZE;
  const ctx = canvas.getContext('2d');
  const sideways = rotation % 180 !== 0;
  const { naturalWidth: width, naturalHeight: height } = image;
  ctx.scale(PORTRAIT_SIZE / area.width, PORTRAIT_SIZE / area.height);
  ctx.translate((sideways ? height : width) / 2 - area.x, (sideways ? width : height) / 2 - area.y);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.drawImage(image, -width / 2, -height / 2);
  return encodePortrait(canvas);
}

export function removePortraitBackground(photo, signal) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./portraitSegmenter.worker.js', import.meta.url), { type: 'module' });
    const finish = (error, result) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(new File([result], 'portrait.png', { type: 'image/png' }));
    };
    const abort = () => finish(new DOMException('Cancelled', 'AbortError'));
    const timer = setTimeout(() => finish(new Error('Background removal timed out.')), 25000);
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => finish(data instanceof Blob ? null : new Error('Background removal failed.'), data);
    worker.onerror = () => finish(new Error('Background removal is unavailable.'));
    worker.postMessage(photo);
  });
}

export async function loadSavedPortrait(url, playerId, signal) {
  if (playerId && !url.startsWith('blob:')) {
    const { data: { session } } = await supabase.auth.getSession();
    if (session && !signal.aborted) {
      try {
        const response = await fetch(`${API_BASE_URL}/profile/player-portrait?player=${encodeURIComponent(playerId)}`, {
          headers: { Authorization: `Bearer ${session.access_token}` }, signal,
        });
        if (response.ok) return await response.blob();
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
  }
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Portrait unavailable.');
  return response.blob();
}
