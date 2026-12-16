// Player portraits: validation and upload for the portrait route (captains and dictators).
// Storage (the R2_PLAYERS binding) is needed only when an image is uploaded, so routes that do not upload work without it.
// Each upload has its own key so a preview can refer to the exact saved version.
import { boundBucket, IMAGE_EXTENSIONS, portBucket, StorageError, storageFor } from '../storage';
import { oldBuckets, parseOldUrl } from '../mediaPort';

export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

export class ImageError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

// A portrait is a 500 x 500 PNG of at most 5 MB (the size the FUT card expects).
export function validatePortrait(buffer: Buffer): void {
  if (buffer.length > MAX_IMAGE_SIZE) throw new ImageError('The image must be 5 MB or smaller.', 413);
  const isPng = buffer.length >= 24 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
  if (!isPng) throw new ImageError('Player images must be in PNG format.', 400);
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width !== 500 || height !== 500) throw new ImageError(`Player images must be 500 x 500 pixels (received ${width}x${height}).`, 400);
}

function storage() {
  try {
    return storageFor('players');
  } catch (error) {
    if (error instanceof StorageError) throw new ImageError('Player image storage is not configured on the server.', 503);
    throw error;
  }
}

export function isPortraitCutout(url: string): boolean {
  return /\/[0-9a-f-]{36}-cutout\.png$/.test(url);
}

export function portraitKey(owner: string, cutout: boolean, pending = false): string {
  return ['players', ...(pending ? ['pending'] : []), owner, crypto.randomUUID() + (cutout ? '-cutout.png' : '.png')].join('/');
}

export function preparedCutout(form: FormData): boolean {
  const file = form.get('image');
  return file instanceof File && file.name === 'portrait-cutout.png';
}

export async function uploadPortrait(key: string, buffer: Buffer): Promise<string> {
  const store = storage();
  await store.put(key, buffer, 'image/png');
  return store.publicUrl(key);
}

export async function readPortrait(form: FormData): Promise<Buffer | null> {
  const image = form.get('image');
  if (!(image instanceof File) || image.size === 0) return null;
  const buffer = Buffer.from(await image.arrayBuffer());
  validatePortrait(buffer);
  return buffer;
}

// Only a persisted player-card URL can reach this helper. Resolve known R2 bindings without fetching arbitrary URLs.
function portraitLocation(url: string) {
  const currentKey = storage().keyFromUrl(url);
  const legacy = currentKey ? null : parseOldUrl(url, oldBuckets(process.env.SL_ENVIRONMENT ?? 'local').filter((bucket) => bucket.purpose === 'players'));
  const key = currentKey || legacy?.key;
  if (!key || (currentKey && !key.startsWith('players/'))
    || key.split('/').some((part) => !part || part === '.' || part === '..')) return null;
  return { key, bucket: legacy ? portBucket(legacy.bucket.binding) : boundBucket('players') };
}

export function canReadPortrait(url: string): boolean {
  return Boolean(portraitLocation(url)?.bucket?.get);
}

export async function readPortraitSource(url: string, forReview = false): Promise<Response | null> {
  const location = portraitLocation(url);
  const object = await location?.bucket?.get?.(location.key);
  if (!object) return null;
  const type = object.httpMetadata?.contentType ?? '';
  if (!Object.hasOwn(IMAGE_EXTENSIONS, type) || (forReview && (!object.version || (object.size ?? Infinity) > MAX_IMAGE_SIZE || type === 'image/gif'))) {
    await object.body?.cancel();
    return null;
  }
  const body = object.body ?? ('arrayBuffer' in object ? await object.arrayBuffer() : null);
  if (!body) return null;
  return new Response(body, { headers: {
    'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    ...(forReview && object.version ? { 'X-Portrait-Version': object.version } : {}),
  } });
}
