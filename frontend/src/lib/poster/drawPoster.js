// Draw a fixture poster from a template pack and the poster's slots (posterSlots), in the browser. One 2400×1260 canvas
// is reused for every poster (about 3 MP, inside iOS Safari's limit), layered in a fixed order: the background plate,
// the logos, the players' portraits, the overlay, then the text. It returns the master PNG and the 1200×630 JPEG for
// link previews, under 300 KB.
//
// Every picture must come from the same origin (/api/media, /api/local-media) or a data: URL, or the canvas cannot be
// exported. Nothing here is React: the dashboards, bulk creation and /design call the same code.
import { boxOf, fitText, layoutSlots, placeImage, POSTER_HEIGHT, POSTER_WIDTH, valueAt } from './layout';
import { fitJpeg } from './fitJpeg';

export const PREVIEW_WIDTH = 1200;
export const PREVIEW_HEIGHT = 630;

let master = null;
let preview = null;
const canvasOf = (w, h) => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
};

const images = new Map();
/** Load an image once per address. A failure names the address. */
export function loadImage(src) {
  if (!images.has(src)) {
    images.set(src, new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () => { images.delete(src); reject(new Error(`A picture for the poster could not be loaded (${String(src).slice(0, 60)}).`)); };
      image.src = src;
    }));
  }
  return images.get(src);
}

/** Read a template pack: its template.json and its plate and overlay pictures, relative to the pack's folder. */
export async function loadPack(base) {
  const root = base.endsWith('/') ? base : `${base}/`;
  const response = await fetch(`${root}template.json`);
  if (!response.ok) throw new Error(`The share template could not be loaded (HTTP ${response.status}).`);
  const template = await response.json();
  return { base: root, template };
}

const url = (pack, file) => new URL(file, new URL(pack.base, window.location.href)).href;

async function loadFonts(pack) {
  const font = pack.template.font;
  if (!font || typeof FontFace === 'undefined') return;
  const faces = Object.entries(font.files ?? {}).map(([style, file]) => new FontFace(font.family, `url(${url(pack, file)})`, { style, weight: '100 900', stretch: '62% 125%' }));
  for (const face of faces) {
    if (![...document.fonts].some((f) => f.family === face.family && f.style === face.style)) document.fonts.add(await face.load());
  }
  // Wait for the exact faces the slots use, so nothing is drawn in a fallback face.
  const used = new Set();
  for (const layout of Object.values(pack.template.layouts ?? {})) {
    for (const slot of layout) if (slot.kind === 'text') used.add(fontString(pack, slot.font, slot.font.size));
  }
  await Promise.all([...used].map((f) => document.fonts.load(f)));
}

function fontString(pack, font, size) {
  return `${font.style ?? 'normal'} ${font.weight ?? 400} ${font.stretch ?? 'normal'} ${size}px "${pack.template.font?.family ?? 'sans-serif'}"`;
}
function setFont(ctx, pack, font, size) {
  ctx.font = fontString(pack, font, size);
  if ('fontStretch' in ctx) ctx.fontStretch = font.stretch ?? 'normal';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${(font.tracking ?? 0) * size}px`;
}

function withShadow(ctx, shadow, draw) {
  ctx.save();
  if (shadow) {
    ctx.shadowColor = shadow.color ?? 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = shadow.blur ?? 0;
    ctx.shadowOffsetX = shadow.x ?? 0;
    ctx.shadowOffsetY = shadow.y ?? 0;
  }
  draw();
  ctx.restore();
}

const isVector = (src) => /^data:image\/svg|\.svg(\?|$)/i.test(src);

async function drawImageSlot(ctx, slot, src) {
  if (!src) return;
  const image = await loadImage(src);
  const nw = image.naturalWidth || slot.w;
  const nh = image.naturalHeight || slot.h;
  const box = boxOf(slot);
  const at = placeImage(box, nw, nh, { fit: slot.fit ?? 'contain', anchor: slot.align ?? 'bottom-center', maxScale: isVector(src) ? Infinity : slot.maxScale ?? Infinity });
  withShadow(ctx, slot.shadow, () => {
    if (slot.clip) { ctx.beginPath(); ctx.rect(box.left, box.top, box.w, box.h); ctx.clip(); }
    if (slot.alpha != null) ctx.globalAlpha = slot.alpha;
    ctx.drawImage(image, at.x, at.y, at.w, at.h);
  });
}

function drawTextSlot(ctx, pack, slot, value) {
  let text = String(value ?? '');
  if (!text) return;
  if (slot.case === 'upper') text = text.toUpperCase();
  const box = boxOf(slot);
  const measure = (t, size) => { setFont(ctx, pack, slot.font, size); return ctx.measureText(t).width; };
  const lineHeight = slot.font.lineHeight ?? 1;
  const fit = fitText(text, { size: slot.font.size, minSize: slot.font.minSize, maxLines: slot.maxLines ?? 1, lineHeight }, box, measure);
  setFont(ctx, pack, slot.font, fit.size);
  ctx.fillStyle = slot.color ?? '#ffffff';
  ctx.textBaseline = 'alphabetic';
  const align = slot.textAlign ?? 'center';
  ctx.textAlign = align;
  const x = align === 'left' ? box.left : align === 'right' ? box.left + box.w : box.left + box.w / 2;
  const block = fit.lines.length * fit.size * lineHeight;
  const valign = slot.valign ?? 'center';
  const top = valign === 'top' ? box.top : valign === 'bottom' ? box.top + box.h - block : box.top + (box.h - block) / 2;
  // The baseline of each line sits at about 0.8 of its line box for Archivo's caps.
  withShadow(ctx, slot.shadow, () => {
    fit.lines.forEach((line, i) => ctx.fillText(line, x, top + (i * lineHeight + 0.5 * lineHeight + 0.35) * fit.size));
  });
}

async function drawPattern(ctx, pack, slot) {
  const tile = await loadImage(url(pack, slot.src));
  ctx.save();
  ctx.globalAlpha = slot.alpha ?? 1;
  if (slot.blend) ctx.globalCompositeOperation = slot.blend;
  ctx.fillStyle = ctx.createPattern(tile, 'repeat');
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  ctx.restore();
}

/** Draw the poster on the shared master canvas and return it (for /design, which shows it without exporting). */
export async function paintPoster(pack, slots, canvas) {
  const target = canvas ?? (master ??= canvasOf(POSTER_WIDTH, POSTER_HEIGHT));
  const ctx = target.getContext('2d');
  await loadFonts(pack);
  const list = layoutSlots(pack.template, slots.layout);
  // Load every picture first, so a missing one fails before anything is drawn.
  const sources = list.map((slot) => (slot.kind === 'logo' || slot.kind === 'player' ? valueAt(slots, slot.source) : null));
  await Promise.all([
    loadImage(url(pack, pack.template.plate)),
    ...list.filter((s) => s.kind === 'overlay' || s.kind === 'grain').map((s) => loadImage(url(pack, s.src))),
    ...sources.filter(Boolean).map(loadImage),
  ]);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(await loadImage(url(pack, pack.template.plate)), 0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  for (const [i, slot] of list.entries()) {
    if (slot.kind === 'logo' || slot.kind === 'player') await drawImageSlot(ctx, slot, sources[i]);
    else if (slot.kind === 'overlay') {
      const image = await loadImage(url(pack, slot.src));
      ctx.save();
      if (slot.alpha != null) ctx.globalAlpha = slot.alpha;
      ctx.drawImage(image, 0, 0, POSTER_WIDTH, POSTER_HEIGHT);
      ctx.restore();
    } else if (slot.kind === 'grain') await drawPattern(ctx, pack, slot);
    else if (slot.kind === 'text') drawTextSlot(ctx, pack, slot, slot.text ?? valueAt(slots, slot.source));
  }
  ctx.restore();
  return target;
}

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/** The master PNG (2400×1260) and the link preview JPEG (1200×630, under 300 KB). */
export async function drawPoster(pack, slots, { maxBytes } = {}) {
  const drawn = await paintPoster(pack, slots);
  preview ??= canvasOf(PREVIEW_WIDTH, PREVIEW_HEIGHT);
  const small = preview.getContext('2d');
  small.imageSmoothingEnabled = true;
  small.imageSmoothingQuality = 'high';
  small.clearRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
  small.drawImage(drawn, 0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
  const png = await toBlob(drawn, 'image/png');
  if (!png) throw new Error('The browser could not export the poster.');
  const { blob: jpeg, quality } = await fitJpeg((q) => toBlob(preview, 'image/jpeg', q), maxBytes ? { maxBytes } : undefined);
  return { png, jpeg, quality };
}
