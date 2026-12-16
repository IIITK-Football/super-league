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

// The framing library also reports rounded source pixels. Keep its fractional rectangle so an upscaled
// thumbnail or a heavily zoomed crop doesn't jump by a whole source pixel when the preview is rendered.
export function portraitCropRectangle(width, height, area, rotation) {
  const sideways = rotation % 180 !== 0;
  const rotatedWidth = sideways ? height : width;
  const rotatedHeight = sideways ? width : height;
  const side = Math.min(rotatedWidth, rotatedHeight, rotatedWidth * area.width / 100, rotatedHeight * area.height / 100);
  if (!Number.isFinite(side) || side <= 0 || !Number.isFinite(area.x) || !Number.isFinite(area.y)) {
    throw new Error('This crop could not be prepared.');
  }
  return {
    side,
    x: Math.max(0, Math.min(rotatedWidth - side, rotatedWidth * area.x / 100)),
    y: Math.max(0, Math.min(rotatedHeight - side, rotatedHeight * area.y / 100)),
    rotatedWidth,
    rotatedHeight,
  };
}

export async function renderPortrait(image, area, rotation) {
  const { naturalWidth: width, naturalHeight: height } = image;
  const { side, x, y, rotatedWidth, rotatedHeight } = portraitCropRectangle(width, height, area, rotation);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PORTRAIT_SIZE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const scale = PORTRAIT_SIZE / side;
  ctx.scale(scale, scale);
  ctx.translate(rotatedWidth / 2 - x, rotatedHeight / 2 - y);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.drawImage(image, -width / 2, -height / 2);
  return encodePortrait(canvas);
}

const SVG_LONG_SIDE = 1000;

// A vector portrait (the seeded art is a viewBox-only SVG) has no intrinsic size: the browser lays it out by its
// viewBox but a canvas draws it into a default 300 x 150 box, which shrinks and lifts the figure. Give it a real
// size first so the cropper and the renderer see the same picture.
export function sizedSvg(text) {
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (root?.localName !== 'svg') throw new Error('This image could not be opened.');
  const box = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  let ratioW = box.length === 4 ? box[2] : parseFloat(root.getAttribute('width'));
  let ratioH = box.length === 4 ? box[3] : parseFloat(root.getAttribute('height'));
  if (!(ratioW > 0) || !(ratioH > 0)) throw new Error('This image could not be opened.');
  const scale = SVG_LONG_SIDE / Math.max(ratioW, ratioH);
  const width = Math.round(ratioW * scale);
  const height = Math.round(ratioH * scale);
  root.setAttribute('width', String(width));
  root.setAttribute('height', String(height));
  return { markup: new XMLSerializer().serializeToString(root), width, height };
}

export async function isSvgBlob(blob) {
  if (blob.type === 'image/svg+xml') return true;
  if (blob.type && blob.type !== 'text/plain' && blob.type !== 'application/octet-stream') return false;
  return /<svg[\s>]/i.test(await blob.slice(0, 2048).text());
}

// Photos pass through untouched; a vector image becomes a PNG at its real size.
export async function rasterizePortraitSource(blob) {
  if (!(await isSvgBlob(blob))) return blob;
  const { markup, width, height } = sizedSvg(await blob.text());
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(image, 0, 0, width, height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('This image could not be opened.'))), 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function removePortraitBackground(photo, signal) {
  if (signal.aborted) return Promise.reject(new DOMException('Cancelled', 'AbortError'));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./portraitSegmenter.worker.js', import.meta.url), { type: 'module' });
    const finish = (error, result) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(new File([result], 'portrait-cutout.png', { type: 'image/png' }));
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
  if (playerId && /^https?:/i.test(url)) {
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
