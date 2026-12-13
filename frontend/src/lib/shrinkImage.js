// Makes a picture smaller before it is uploaded: scaled down so its longer side is at most `maxSide` (never enlarged,
// never cropped), and for photographs re-encoded as JPEG, which chat apps can show as a link preview. Anything that
// cannot be read, an animation, or a result no smaller than the original goes up as it was chosen.
// Player portraits are not passed through here: the player crops and uploads their own picture.

export const LOGO_SIDE = 256;
const SMALL_PHOTO = 300 * 1024;

export async function shrinkImage(file, { maxSide, photo = false } = {}) {
  if (!file || file.type === 'image/gif' || typeof window.createImageBitmap !== 'function') return file;
  let bitmap;
  try {
    bitmap = await window.createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && (!photo || file.size <= SMALL_PHOTO)) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (photo) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); }
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const type = photo ? 'image/jpeg' : 'image/png';
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, type, 0.85); });
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.\w+$/, '') + (photo ? '.jpg' : '.png');
    return new File([blob], name, { type });
  } catch {
    return file;
  } finally {
    bitmap?.close?.();
  }
}
