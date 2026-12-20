// Draw a fixture poster from a template pack and the poster's slots (posterSlots), in the browser. One 2400×1260 canvas
// is reused for every poster (about 3 MP, inside iOS Safari's limit), layered in a fixed order: the background plate,
// the logos, any type set behind the players, the players' portraits, the light and overlay, then the text. It returns
// the master PNG and the 1200×630 JPEG for link previews, under 300 KB.
//
// The effects are part of the template (template.json), not of any one poster, so every fixture gets the same
// treatment: a player slot can carry a floor shadow, a back glow, an outer glow, a gradient map (colour grade) and a
// rim light; 'light' slots draw beams and haze over the players; text can have depth; and the finish adds grain.
// Everything is drawn with plain canvas operations and pixel arithmetic (no ctx.filter, no blend-mode grain), so it
// looks the same in Chromium and WebKit.
//
// Every picture must come from the same origin (/api/media, /api/local-media) or a data: URL, or the canvas cannot be
// exported. Nothing here is React: the dashboards, bulk creation and /design call the same code.
import { boxOf, fitText, layoutSlots, placeImage, POSTER_HEIGHT, POSTER_WIDTH, valueAt } from './layout';
import { fitJpeg } from './fitJpeg';

export const PREVIEW_WIDTH = 1200;
export const PREVIEW_HEIGHT = 630;
const FALLBACK_TINT = '#99d9d9';

let master = null;
let preview = null;
let scratch = null;
const canvasOf = (w, h) => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
};
// A working canvas for one player's effects, reused and grown as needed.
function work(w, h) {
  scratch ??= canvasOf(1, 1);
  if (scratch.width < w || scratch.height < h) { scratch.width = Math.max(scratch.width, w); scratch.height = Math.max(scratch.height, h); }
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, scratch.width, scratch.height);
  return ctx;
}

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

/**
 * Read a template pack: its template.json, relative to the pack's folder. A template lists its background plates
 * (`plates`, each { name, file }); `plate` picks one by name, otherwise the template's default is used.
 */
export async function loadPack(base, { plate } = {}) {
  const root = base.endsWith('/') ? base : `${base}/`;
  const revision = typeof __POSTER_BUILD_COMMIT__ === 'string' ? `?v=${__POSTER_BUILD_COMMIT__}` : '';
  const response = await fetch(`${root}template.json${revision}`);
  if (!response.ok) throw new Error(`The share template could not be loaded (HTTP ${response.status}).`);
  const template = await response.json();
  return { base: root, template, plate: plateFile(template, plate) };
}

/** The file of the named plate, or of the template's default plate. */
export function plateFile(template, name) {
  const plates = template.plates ?? [];
  return (plates.find((p) => p.name === name) ?? plates.find((p) => p.name === template.plate) ?? plates[0])?.file ?? template.plate;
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
    for (const slot of layout) if (slot.font) used.add(fontString(pack, slot.font, slot.font.size));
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

// ---- Colour ------------------------------------------------------------------------------------------------------
/** A template colour: a literal (#hex, rgb()) or a slot path such as 'home.color', with a fallback. */
function colourOf(value, slots, fallback = FALLBACK_TINT) {
  if (!value) return fallback;
  if (/^(#|rgb|hsl)/i.test(value)) return value;
  const found = valueAt(slots, value);
  return typeof found === 'string' && /^#[0-9a-f]{6}$/i.test(found) ? found : fallback;
}
function rgbOf(hex) {
  const h = /^#([0-9a-f]{6})$/i.exec(hex)?.[1] ?? '99d9d9';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
const rgba = (hex, alpha) => { const [r, g, b] = rgbOf(hex); return `rgba(${r},${g},${b},${alpha})`; };
/** Lift a dark team colour so it still reads as light on near-black. */
function lifted(hex, floor = 0.42) {
  const [r, g, b] = rgbOf(hex);
  const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (luma >= floor) return hex;
  const t = (floor - luma) / (1 - luma);
  const mix = (c) => Math.round(c + (255 - c) * t).toString(16).padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

// A seeded generator, so grain is the same in every browser and every redraw.
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
}

// ---- Players and logos -------------------------------------------------------------------------------------------
const isVector = (src) => /^data:image\/svg|\.svg(\?|$)/i.test(src);

/** The picture as an opaque-where-drawn silhouette in one colour, on the work canvas at 0,0. */
function silhouette(ctx, image, w, h, colour) {
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(image, 0, 0, w, h);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
}

/** A gradient map over the picture: luminance → the stops (dark to light), mixed in by `mix`. Pixel maths only. */
function gradeInPlace(ctx, w, h, stops, mix) {
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  const lut = new Uint8ClampedArray(256 * 3);
  const rgb = stops.map(rgbOf);
  for (let i = 0; i < 256; i += 1) {
    const t = (i / 255) * (rgb.length - 1);
    const k = Math.min(Math.floor(t), rgb.length - 2);
    const f = t - k;
    for (let c = 0; c < 3; c += 1) lut[i * 3 + c] = rgb[k][c] + (rgb[k + 1][c] - rgb[k][c]) * f;
  }
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const l = Math.round(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]);
    for (let c = 0; c < 3; c += 1) px[i + c] = px[i + c] + (lut[l * 3 + c] - px[i + c]) * mix;
  }
  ctx.putImageData(data, 0, 0);
}

// Rasterize the whole source before measuring transparency. SVG crop coordinates otherwise vary by browser.
function trimPortrait(image) {
  const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
  const source = canvasOf(Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)));
  source.getContext('2d').drawImage(image, 0, 0, source.width, source.height);
  const size = 128;
  const sample = canvasOf(size, size).getContext('2d', { willReadFrequently: true });
  sample.drawImage(source, 0, 0, size, size);
  const data = sample.getImageData(0, 0, size, size).data;
  let left = size;
  let top = size;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (data[(y * size + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  if (left >= right || top >= bottom) return source;
  // Keep a margin around the measured shape for fine hair and antialiased edges.
  const inset = 3;
  const x = Math.floor(Math.max(0, left - inset) * source.width / size);
  const y = Math.floor(Math.max(0, top - inset) * source.height / size);
  const width = Math.ceil(Math.min(size, right + inset) * source.width / size) - x;
  const height = Math.ceil(Math.min(size, bottom + inset) * source.height / size) - y;
  const cropped = canvasOf(width, height);
  cropped.getContext('2d').drawImage(source, -x, -y);
  return cropped;
}

function fadePortrait(ctx, w, h, { start, color }) {
  const tint = ctx.createLinearGradient(0, h * start, 0, h);
  tint.addColorStop(0, rgba(color, 0));
  tint.addColorStop(1, rgba(color, 0.85));
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, w, h);

  const opacity = ctx.createLinearGradient(0, h * start, 0, h);
  opacity.addColorStop(0, 'rgba(0,0,0,0)');
  opacity.addColorStop(0.6, 'rgba(0,0,0,0.28)');
  opacity.addColorStop(1, '#000');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = opacity;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
}

async function drawImageSlot(ctx, slot, src, slots) {
  if (!src) return;
  const loaded = await loadImage(src);
  const image = slot.trim ? trimPortrait(loaded) : loaded;
  const nw = image.naturalWidth || image.width || slot.w;
  const nh = image.naturalHeight || image.height || slot.h;
  const box = boxOf(slot);
  const at = placeImage(box, nw, nh, { fit: slot.fit ?? 'contain', anchor: slot.align ?? 'bottom-center', maxScale: isVector(src) ? Infinity : slot.maxScale ?? Infinity });
  const fx = slot.effects ?? {};
  const tint = lifted(colourOf(fx.tint, slots));
  const w = Math.max(1, Math.round(at.w));
  const h = Math.max(1, Math.round(at.h));

  ctx.save();
  if (slot.clip) { ctx.beginPath(); ctx.rect(box.left, box.top, box.w, box.h); ctx.clip(); }

  // Under the player: a floor shadow and a soft glow of light behind them.
  if (fx.floorShadow) {
    const f = fx.floorShadow;
    const cx = at.x + at.w / 2;
    const cy = at.y + at.h * (f.y ?? 0.98);
    const rx = at.w * (f.width ?? 0.55);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, (f.height ?? 0.12) / (f.width ?? 0.55) * (at.h / at.w));
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(0,0,0,${f.alpha ?? 0.7})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
    ctx.restore();
  }
  if (fx.backGlow) {
    const b = fx.backGlow;
    const cx = at.x + at.w / 2;
    const cy = at.y + at.h * (b.y ?? 0.45);
    const r = at.w * (b.radius ?? 0.7);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, rgba(tint, b.alpha ?? 0.5));
    g.addColorStop(0.45, rgba(tint, (b.alpha ?? 0.5) * 0.35));
    g.addColorStop(1, rgba(tint, 0));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  }

  // The outer glow: the silhouette drawn far off-canvas with its shadow brought back under the player, so only the
  // soft halo lands (the same in every engine).
  if (fx.outerGlow) {
    const o = fx.outerGlow;
    const w2 = work(w, h);
    silhouette(w2, image, w, h, rgba(tint, 1));
    ctx.save();
    ctx.shadowColor = rgba(o.color ? colourOf(o.color, slots) : tint, o.alpha ?? 0.6);
    ctx.shadowBlur = o.blur ?? 60;
    ctx.shadowOffsetX = POSTER_WIDTH * 2;
    ctx.drawImage(scratch, 0, 0, w, h, at.x - POSTER_WIDTH * 2, at.y, w, h);
    ctx.restore();
  }
  if (slot.shadow) {
    const s = slot.shadow;
    ctx.save();
    ctx.shadowColor = s.color ?? 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = s.blur ?? 0;
    ctx.shadowOffsetX = (s.x ?? 0) + POSTER_WIDTH * 2;
    ctx.shadowOffsetY = s.y ?? 0;
    const w2 = work(w, h);
    silhouette(w2, image, w, h, '#000');
    ctx.drawImage(scratch, 0, 0, w, h, at.x - POSTER_WIDTH * 2, at.y, w, h);
    ctx.restore();
  }

  // The player, colour graded on the work canvas, then the rim light along the edge facing the light.
  const p = work(w, h);
  p.drawImage(image, 0, 0, w, h);
  if (fx.grade) gradeInPlace(p, w, h, fx.grade.stops.map((c) => lifted(colourOf(c, slots), 0)), fx.grade.mix ?? 0.5);
  if (fx.bottomFade) fadePortrait(p, w, h, fx.bottomFade);
  if (slot.alpha != null) ctx.globalAlpha = slot.alpha;
  ctx.drawImage(scratch, 0, 0, w, h, at.x, at.y, w, h);
  ctx.globalAlpha = 1;

  if (fx.rim) {
    const r = fx.rim;
    const d = (r.width ?? 10) * (w / 800);
    const angle = ((r.angle ?? -60) * Math.PI) / 180; // where the light comes from: -90 is straight above
    const dx = Math.cos(angle) * d;
    const dy = Math.sin(angle) * d;
    const rc = work(w, h);
    silhouette(rc, image, w, h, rgba(r.color ? colourOf(r.color, slots) : '#ffffff', 1));
    // Keep only the edge: remove the silhouette moved away from the light.
    rc.globalCompositeOperation = 'destination-out';
    rc.drawImage(image, -dx, -dy, w, h);
    rc.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = r.alpha ?? 0.8;
    ctx.shadowColor = rgba(r.color ? colourOf(r.color, slots) : '#ffffff', 0.9);
    ctx.shadowBlur = (r.blur ?? 14) * (w / 800);
    ctx.drawImage(scratch, 0, 0, w, h, at.x, at.y, w, h);
    ctx.restore();
  }
  ctx.restore();
}

// ---- Light, text and finish --------------------------------------------------------------------------------------
function drawLight(ctx, slot, slots) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const beam of slot.beams ?? []) {
    const colour = colourOf(beam.color, slots, '#e8fbfb');
    const angle = ((beam.angle ?? 90) * Math.PI) / 180;
    const half = ((beam.spread ?? 12) * Math.PI) / 360;
    const length = beam.length ?? 1400;
    const ex = beam.x + Math.cos(angle) * length;
    const ey = beam.y + Math.sin(angle) * length;
    const g = ctx.createLinearGradient(beam.x, beam.y, ex, ey);
    g.addColorStop(0, rgba(colour, beam.alpha ?? 0.18));
    g.addColorStop(0.55, rgba(colour, (beam.alpha ?? 0.18) * 0.35));
    g.addColorStop(1, rgba(colour, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(beam.x, beam.y);
    ctx.lineTo(beam.x + Math.cos(angle - half) * length, beam.y + Math.sin(angle - half) * length);
    ctx.lineTo(beam.x + Math.cos(angle + half) * length, beam.y + Math.sin(angle + half) * length);
    ctx.closePath();
    ctx.fill();
  }
  // A colour wash in each club's colour, strongest at its own edge.
  for (const wash of slot.washes ?? []) {
    const colour = lifted(colourOf(wash.color, slots));
    const g = ctx.createLinearGradient(wash.from[0], wash.from[1], wash.to[0], wash.to[1]);
    g.addColorStop(0, rgba(colour, wash.alpha ?? 0.2));
    g.addColorStop(1, rgba(colour, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  }
  for (const haze of slot.haze ?? []) {
    const colour = colourOf(haze.color, slots, '#e8fbfb');
    const g = ctx.createRadialGradient(haze.x, haze.y, 0, haze.x, haze.y, haze.r);
    g.addColorStop(0, rgba(colour, haze.alpha ?? 0.12));
    g.addColorStop(1, rgba(colour, 0));
    ctx.fillStyle = g;
    ctx.fillRect(haze.x - haze.r, haze.y - haze.r, haze.r * 2, haze.r * 2);
  }
  ctx.restore();
}

function drawTextSlot(ctx, pack, slot, value, slots) {
  let text = String(value ?? '');
  if (!text) return;
  if (slot.case === 'upper') text = text.toUpperCase();
  const box = boxOf(slot);
  const measure = (t, size) => { setFont(ctx, pack, slot.font, size); return ctx.measureText(t).width; };
  const lineHeight = slot.font.lineHeight ?? 1;
  const { size, minSize, wrapMinSize } = slot.font;
  const fit = fitText(text, { size, minSize, wrapMinSize, maxLines: slot.maxLines ?? 1, lineHeight }, box, measure);
  // The big lettering behind a player is decoration: a name that would be cut there is left out.
  if (slot.kind === 'backtext' && fit.cut) return;
  ctx.save();
  setFont(ctx, pack, slot.font, fit.size);
  ctx.textBaseline = 'alphabetic';
  const align = slot.textAlign ?? 'center';
  ctx.textAlign = align;
  const x = align === 'left' ? box.left : align === 'right' ? box.left + box.w : box.left + box.w / 2;
  const block = fit.lines.length * fit.size * lineHeight;
  const valign = slot.valign ?? 'center';
  const top = valign === 'top' ? box.top : valign === 'bottom' ? box.top + box.h - block : box.top + (box.h - block) / 2;
  const baselines = fit.lines.map((_, i) => top + (i * lineHeight + 0.5 * lineHeight + 0.35) * fit.size);
  if (slot.alpha != null) ctx.globalAlpha = slot.alpha;
  // Depth: the type extruded down and to the right in a darker tone, under a soft shadow.
  if (slot.depth) {
    const steps = Math.max(1, Math.round((slot.depth.size ?? 0.06) * fit.size));
    ctx.fillStyle = slot.depth.color ?? '#050505';
    if (slot.shadow) { ctx.shadowColor = slot.shadow.color ?? 'rgba(0,0,0,0.6)'; ctx.shadowBlur = slot.shadow.blur ?? 30; ctx.shadowOffsetY = slot.shadow.y ?? 10; }
    fit.lines.forEach((line, i) => ctx.fillText(line, x + steps, baselines[i] + steps));
    ctx.shadowColor = 'transparent';
    for (let s = steps - 1; s >= 1; s -= 1) fit.lines.forEach((line, i) => ctx.fillText(line, x + s, baselines[i] + s));
  } else if (slot.shadow) {
    ctx.shadowColor = slot.shadow.color ?? 'rgba(0,0,0,0.6)'; ctx.shadowBlur = slot.shadow.blur ?? 30; ctx.shadowOffsetY = slot.shadow.y ?? 10;
  }
  if (slot.stroke) {
    ctx.strokeStyle = lifted(colourOf(slot.stroke.color, slots, '#ffffff'));
    ctx.lineWidth = slot.stroke.width ?? 3;
    ctx.lineJoin = 'round';
    fit.lines.forEach((line, i) => ctx.strokeText(line, x, baselines[i]));
  }
  if (!slot.stroke || slot.color) {
    ctx.fillStyle = colourOf(slot.color, slots, '#ffffff');
    fit.lines.forEach((line, i) => ctx.fillText(line, x, baselines[i]));
  }
  ctx.restore();
}

/** Grain added to the pixels themselves (monochrome, seeded), so it looks the same in every engine. */
function grain(ctx, amount) {
  const data = ctx.getImageData(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  const px = data.data;
  const random = seeded(20261213);
  for (let i = 0; i < px.length; i += 4) {
    const n = (random() + random() - 1) * amount;
    px[i] += n; px[i + 1] += n; px[i + 2] += n;
  }
  ctx.putImageData(data, 0, 0);
}

/** Draw the poster on the shared master canvas and return it (for /design, which shows it without exporting). */
export async function paintPoster(pack, slots, canvas) {
  const target = canvas ?? (master ??= canvasOf(POSTER_WIDTH, POSTER_HEIGHT));
  const ctx = target.getContext('2d', { willReadFrequently: true });
  await loadFonts(pack);
  const list = layoutSlots(pack.template, slots.layout);
  // Load every picture first, so a missing one fails before anything is drawn.
  const sources = list.map((slot) => (slot.kind === 'logo' || slot.kind === 'player' ? valueAt(slots, slot.source) : null));
  const plate = url(pack, pack.plate ?? plateFile(pack.template));
  await Promise.all([
    loadImage(plate),
    ...list.filter((s) => s.kind === 'overlay').map((s) => loadImage(url(pack, s.src))),
    ...sources.filter(Boolean).map(loadImage),
  ]);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(await loadImage(plate), 0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  for (const [i, slot] of list.entries()) {
    if (slot.kind === 'logo' || slot.kind === 'player') await drawImageSlot(ctx, slot, sources[i], slots);
    else if (slot.kind === 'overlay') {
      const image = await loadImage(url(pack, slot.src));
      ctx.save();
      if (slot.alpha != null) ctx.globalAlpha = slot.alpha;
      ctx.drawImage(image, 0, 0, POSTER_WIDTH, POSTER_HEIGHT);
      ctx.restore();
    } else if (slot.kind === 'light') drawLight(ctx, slot, slots);
    else if (slot.kind === 'text' || slot.kind === 'backtext') drawTextSlot(ctx, pack, slot, slot.text ?? valueAt(slots, slot.source), slots);
  }
  if (pack.template.finish?.grain) grain(ctx, pack.template.finish.grain);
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
