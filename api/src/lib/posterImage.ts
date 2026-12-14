// Fixture share posters: the Worker cannot see what a browser drew, so it checks what it can cheaply (no decoding, a
// few header bytes): the type from the file's own signature, the pixel size from its header, and the byte size.

export const PREVIEW = { width: 1200, height: 630, maxBytes: 300 * 1024 };
export const MASTER = { width: 2400, height: 1260, maxBytes: 10 * 1024 * 1024 };

export class PosterError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Width and height of a baseline or progressive JPEG, read from its first SOF marker; null when it is not a JPEG. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 3 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    let marker = bytes[at + 1];
    while (marker === 0xff && at + 2 < bytes.length) { at += 1; marker = bytes[at + 1]; }
    // Markers without a length: TEM and RST0..RST7.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return null; // end of image or start of scan before any frame header
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    if (length < 2) return null;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      if (at + 8 >= bytes.length) return null;
      return { height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8] };
    }
    at += 2 + length;
  }
  return null;
}

/** Width and height of a PNG from its IHDR chunk; null when it is not a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || signature.some((b, i) => bytes[i] !== b)) return null;
  if (String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR') return null;
  const read = (i: number) => ((bytes[i] << 24) >>> 0) + (bytes[i + 1] << 16) + (bytes[i + 2] << 8) + bytes[i + 3];
  return { width: read(16), height: read(20) };
}

/** PNG, JPEG or WebP dimensions for cover uploads. The Worker only reads the image header. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] === 0x89) return pngSize(bytes);
  if (bytes[0] === 0xff) return jpegSize(bytes);
  const ascii = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (bytes.length < 25 || ascii(0) !== 'RIFF' || ascii(8) !== 'WEBP') return null;
  const kind = ascii(12);
  const u24le = (offset: number) => bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
  if (kind === 'VP8L' && bytes[20] === 0x2f) {
    const bits = u24le(21) | (bytes[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (bytes.length < 30) return null;
  if (kind === 'VP8X') return { width: u24le(24) + 1, height: u24le(27) + 1 };
  if (kind === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return { width: u24le(26) & 0x3fff, height: (bytes[28] | (bytes[29] << 8)) & 0x3fff };
  }
  return null;
}

/** The preview JPEG and master PNG, checked; throws a PosterError naming what is wrong. */
export function checkPoster(jpeg: Uint8Array | null, png: Uint8Array | null) {
  if (!jpeg || !jpeg.length) throw new PosterError('Send the poster\'s 1200 × 630 JPEG.');
  if (!png || !png.length) throw new PosterError('Send the poster\'s 2400 × 1260 PNG.');
  if (jpeg.length > PREVIEW.maxBytes) throw new PosterError('The poster JPEG must be 300 KB or smaller.', 413);
  if (png.length > MASTER.maxBytes) throw new PosterError('The poster PNG must be 10 MB or smaller (the grain keeps it from compressing).', 413);
  const small = jpegSize(jpeg);
  if (!small) throw new PosterError('The preview must be a JPEG.');
  if (small.width !== PREVIEW.width || small.height !== PREVIEW.height) {
    throw new PosterError(`The preview must be 1200 × 630 pixels (received ${small.width} × ${small.height}).`);
  }
  const large = pngSize(png);
  if (!large) throw new PosterError('The master must be a PNG.');
  if (large.width !== MASTER.width || large.height !== MASTER.height) {
    throw new PosterError(`The master must be 2400 × 1260 pixels (received ${large.width} × ${large.height}).`);
  }
}

/** The content hash that names a poster version: 20 bytes of SHA-256 of the preview, in hex. */
export async function posterHash(jpeg: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', jpeg));
  return Array.from(digest.slice(0, 20), (b) => b.toString(16).padStart(2, '0')).join('');
}
