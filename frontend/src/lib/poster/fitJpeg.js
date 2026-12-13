// The link-preview JPEG must stay under 300 KB (WhatsApp's safe size). Encode at a high quality first and step down
// until it fits. encode(quality) returns a Blob (canvas.toBlob in the browser, a stub in tests).

export const MAX_PREVIEW_BYTES = 300 * 1024;

export async function fitJpeg(encode, { maxBytes = MAX_PREVIEW_BYTES, start = 0.9, step = 0.05, floor = 0.4 } = {}) {
  for (let quality = start; quality >= floor - 1e-9; quality = Math.round((quality - step) * 100) / 100) {
    const blob = await encode(quality);
    if (!blob) throw new Error('The browser could not make a JPEG.');
    if (blob.size <= maxBytes) return { blob, quality };
  }
  throw new Error(`The poster is still over ${Math.round(maxBytes / 1024)} KB at the lowest quality.`);
}
