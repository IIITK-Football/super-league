import { fetchApi, sendSigned } from '../../../hooks/useApi';
import { API_BASE_URL } from '../../../lib/api';
import { encodePortrait } from '../../../lib/portraitImage';
import { PORTRAIT_SIZE } from '../../../lib/portraitSize';

const endpoint = '/admin/portrait-review';
const pixelLimit = 24_000_000;

export async function loadPortraitQueue(seasonId, signal) {
  const query = seasonId ? '?' + new URLSearchParams({ season: seasonId }) : '';
  return (await fetchApi(endpoint + query, { signal })).data;
}

export async function reviewPortraitSource(player, signal, currentOnly = false) {
  const query = new URLSearchParams({ player: player.id, image: player.imageUrl, wizard: '1' });
  if (currentOnly) query.set('currentOnly', '1');
  const response = await sendSigned(API_BASE_URL + endpoint + '/photo?' + query, { signal });
  if (!response.ok) {
    const message = (await response.json().catch(() => null))?.message;
    throw Object.assign(new Error(message || 'The saved photo could not be opened.'), { status: response.status });
  }
  const version = response.headers.get('X-Portrait-Version');
  if (!version) throw new Error('The saved photo could not be verified.');
  const blob = await response.blob();
  if (currentOnly) return { blob };
  const bitmap = await createImageBitmap(blob);
  try {
    if (bitmap.width * bitmap.height > pixelLimit) throw new Error('This photo is too large for background removal.');
    return { blob, version, recoverable: response.headers.get('X-Portrait-Recoverable') === 'true', protected: response.headers.get('X-Portrait-Protected') === 'true', transparent: blob.type !== 'image/jpeg' && hasTransparency(bitmap, signal) };
  } finally {
    bitmap.close();
  }
}

// Check native pixels before adding padding or resizing. Inspect at most one tile in memory at a time.
function hasTransparency(bitmap, signal) {
  const tile = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = tile;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  for (let y = 0; y < bitmap.height; y += tile) {
    for (let x = 0; x < bitmap.width; x += tile) {
      signal.throwIfAborted();
      const width = Math.min(tile, bitmap.width - x);
      const height = Math.min(tile, bitmap.height - y);
      context.clearRect(0, 0, width, height);
      context.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
      const rgba = context.getImageData(0, 0, width, height).data;
      for (let i = 3; i < rgba.length; i += 4) {
        if (rgba[i] < 255) return true;
      }
    }
  }
  return false;
}

export async function frameReviewPortrait(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PORTRAIT_SIZE;
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    const scale = PORTRAIT_SIZE / Math.max(bitmap.width, bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    context.drawImage(bitmap, (PORTRAIT_SIZE - width) / 2, (PORTRAIT_SIZE - height) / 2, width, height);
    return await encodePortrait(canvas);
  } finally {
    bitmap.close();
  }
}

export async function writePortraitReview(player, version, action, signal, file) {
  const body = new FormData();
  body.set('wizard', '1');
  body.set('player', player.id);
  body.set('source', player.imageUrl);
  body.set('version', version);
  body.set('action', action);
  if (file) body.set('image', file);
  return (await fetchApi(endpoint + '/photo', { method: 'POST', body, signal })).data;
}
