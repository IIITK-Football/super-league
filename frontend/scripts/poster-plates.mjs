#!/usr/bin/env node
// The share poster plates (SL-128): treats the licensed photographs listed in poster-photos.json into 2400×1260
// JPEG plates for the template packs, repeatably, in headless Chromium.
//
//   node scripts/poster-plates.mjs
//
// The originals are downloaded once, at full resolution, into scripts/.poster-photos/ (git-ignored; credits in
// docs/design/research/posters/CREDITS.md). Each recipe crops the photo (optionally mirrored, so the light falls
// from both sides), grades it onto the site palette with a gradient map, blurs and darkens the middle where the type
// sits, adds haze where the light is and a vignette, then writes public/share-templates/<pack>/plate-<name>.jpg at
// the highest quality that stays under 1 MB.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const frontend = join(dirname(fileURLToPath(import.meta.url)), '..');
const cache = join(frontend, 'scripts/.poster-photos');
const packs = join(frontend, 'public/share-templates');
const { photos } = JSON.parse(readFileSync(join(frontend, 'scripts/poster-photos.json'), 'utf8'));
const MAX_BYTES = 1024 * 1024;

// The grade: near-black, deep teal, the ice blue and near-white (DESIGN.md), dark to light.
const GRADE = ['#030404', '#08191a', '#1f5354', '#6fb7b7', '#e6f8f8'];

// focus: the point of the photo kept at the plate's centre (0..1); zoom: 1 fills the plate; mirror: the left half of
// the crop is repeated, flipped, on the right. lift/gamma shape the light before the grade; mix is how much of the
// grade is used. text: the box whose middle is blurred and darkened for the type. haze: soft light added back.
export const RECIPES = {
  floodlight: {
    text: { x: 1200, y: 640, rx: 560, ry: 560, blur: 16, dark: 0.55 },
    plates: {
      fog: { photo: 'YERcZ48CyVc', focus: [0.5, 0.42], zoom: 1.5, gamma: 1.1, mix: 0.82, haze: [[1060, 160, 520, 0.04], [1440, 200, 460, 0.03]] },
      stadium: { photo: 'ldE6ETLt430', focus: [0.5, 0.5], zoom: 1.15, gamma: 0.75, mix: 0.86, haze: [[1200, 420, 700, 0.06]] },
    },
  },
  'centre-circle': {
    text: { x: 1200, y: 650, rx: 420, ry: 420, blur: 12, dark: 0.5 },
    pitch: true,
    plates: {
      beams: { photo: 'RxUuJwnBH0U', focus: [0.5, 0.42], zoom: 1, crop: [0, 0, 0.62, 1], mirror: true, gamma: 1, mix: 0.75, haze: [[1200, 260, 600, 0.06]] },
      turf: { photo: 'HgwY_YQ1m0w', focus: [0.5, 0.55], zoom: 1, gamma: 1.9, mix: 0.92, haze: [[1200, 0, 900, 0.1]] },
      streaks: { photo: 'cBvayl5Uvn8', focus: [0.5, 0.5], zoom: 1, crop: [0, 0, 0.55, 1], mirror: true, gamma: 1.05, mix: 0.8, haze: [] },
    },
  },
};

async function download() {
  mkdirSync(cache, { recursive: true });
  for (const photo of photos) {
    const file = join(cache, `${photo.id}.jpg`);
    if (existsSync(file)) continue;
    const response = await fetch(photo.original);
    if (!response.ok) throw new Error(`${photo.id}: HTTP ${response.status}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    console.log(`downloaded ${photo.id}`);
  }
}

// Runs in the page: draws one plate and returns it as JPEG data URLs at falling quality.
async function treat({ src, recipe, text, pitch, grade }) {
  const W = 2400, H = 1260;
  const image = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src; });
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  // The crop: a region of the photo (fractions), then cover-fit around the focus.
  const [cx0, cy0, cx1, cy1] = recipe.crop ?? [0, 0, 1, 1];
  const sx0 = cx0 * image.naturalWidth, sy0 = cy0 * image.naturalHeight;
  const sw = (cx1 - cx0) * image.naturalWidth, sh = (cy1 - cy0) * image.naturalHeight;
  const targetW = recipe.mirror ? W / 2 : W;
  const scale = Math.max(targetW / sw, H / sh) * (recipe.zoom ?? 1);
  const vw = targetW / scale, vh = H / scale;
  const fx = recipe.mirror ? 0 : recipe.focus[0];
  const vx = Math.min(Math.max(sx0 + sw * fx - vw * (recipe.mirror ? 0 : 0.5), sx0), sx0 + sw - vw);
  const vy = Math.min(Math.max(sy0 + sh * recipe.focus[1] - vh / 2, sy0), sy0 + sh - vh);
  ctx.drawImage(image, vx, vy, vw, vh, 0, 0, targetW, H);
  if (recipe.mirror) {
    ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(image, vx, vy, vw, vh, 0, 0, targetW, H); ctx.restore();
  }
  // The grade: a gradient map on luminance (after gamma), mixed with the photo.
  const rgb = grade.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  const lut = new Float32Array(256 * 3);
  for (let i = 0; i < 256; i += 1) {
    const t = Math.pow(i / 255, recipe.gamma ?? 1) * (rgb.length - 1);
    const k = Math.min(Math.floor(t), rgb.length - 2), f = t - k;
    for (let c = 0; c < 3; c += 1) lut[i * 3 + c] = rgb[k][c] + (rgb[k + 1][c] - rgb[k][c]) * f;
  }
  const data = ctx.getImageData(0, 0, W, H); const px = data.data; const mix = recipe.mix ?? 0.85;
  for (let i = 0; i < px.length; i += 4) {
    const l = Math.round(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]);
    // The photo's own colour is kept only as dark as the grade (no green turf or orange lamps).
    const g = Math.min(1, Math.pow(l / 255, recipe.gamma ?? 1) / Math.max(l / 255, 1e-3));
    for (let c = 0; c < 3; c += 1) px[i + c] = lut[l * 3 + c] * mix + px[i + c] * g * (1 - mix);
  }
  ctx.putImageData(data, 0, 0);
  // Depth: the middle, where the type sits, blurred and darkened.
  const blurred = document.createElement('canvas'); blurred.width = W; blurred.height = H;
  const b = blurred.getContext('2d');
  b.filter = `blur(${text.blur}px)`; b.drawImage(canvas, 0, 0); b.filter = 'none';
  b.globalCompositeOperation = 'destination-in';
  const mask = b.createRadialGradient(text.x, text.y, 0, text.x, text.y, text.rx);
  mask.addColorStop(0, 'rgba(0,0,0,1)'); mask.addColorStop(0.6, 'rgba(0,0,0,0.8)'); mask.addColorStop(1, 'rgba(0,0,0,0)');
  b.save(); b.translate(text.x, text.y); b.scale(1, text.ry / text.rx); b.translate(-text.x, -text.y); b.fillStyle = mask; b.fillRect(0, 0, W, H * 3); b.restore();
  ctx.drawImage(blurred, 0, 0);
  ctx.save(); ctx.translate(text.x, text.y); ctx.scale(1.25, 1); ctx.translate(-text.x, -text.y);
  const dark = ctx.createRadialGradient(text.x, text.y, 0, text.x, text.y, text.rx);
  dark.addColorStop(0, `rgba(3,4,4,${text.dark})`); dark.addColorStop(0.7, `rgba(3,4,4,${text.dark * 0.5})`); dark.addColorStop(1, 'rgba(3,4,4,0)');
  ctx.fillStyle = dark; ctx.fillRect(-W, -H, W * 3, H * 3); ctx.restore();
  // Haze where the light is.
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, y, r, a] of recipe.haze ?? []) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(210,245,245,${a})`); g.addColorStop(1, 'rgba(210,245,245,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
  // The centre circle and halfway line as ice rules; the line stops at the circle, clear of the time and date.
  if (pitch) {
    ctx.strokeStyle = 'rgba(153,217,217,0.5)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(1200, 150); ctx.lineTo(1200, 270); ctx.moveTo(1200, 1030); ctx.lineTo(1200, 1140); ctx.stroke();
    ctx.beginPath(); ctx.arc(1200, 650, 380, 0, Math.PI * 2); ctx.stroke();
  }
  // Vignette and a floor that falls to near-black for the footer.
  const v = ctx.createRadialGradient(1200, 600, 700, 1200, 600, 1500); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.7)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  const floor = ctx.createLinearGradient(0, 980, 0, H); floor.addColorStop(0, 'rgba(5,6,6,0)'); floor.addColorStop(1, 'rgba(5,6,6,0.85)');
  ctx.fillStyle = floor; ctx.fillRect(0, 980, W, H - 980);
  const out = [];
  for (let q = 0.9; q >= 0.6; q -= 0.04) out.push([Math.round(q * 100) / 100, canvas.toDataURL('image/jpeg', q)]);
  return out;
}

await download();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route('http://plates.local/**', (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name === '') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
    const file = join(cache, name);
    return existsSync(file) ? route.fulfill({ contentType: 'image/jpeg', body: readFileSync(file) }) : route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://plates.local/');
  for (const [pack, { text, pitch, plates }] of Object.entries(RECIPES)) {
    mkdirSync(join(packs, pack), { recursive: true });
    for (const [name, recipe] of Object.entries(plates)) {
      const tries = await page.evaluate(treat, { src: `http://plates.local/${recipe.photo}.jpg`, recipe, text, pitch: Boolean(pitch), grade: GRADE });
      const [quality, url] = tries.map(([q, u]) => [q, Buffer.from(u.split(',')[1], 'base64')]).find(([, bytes]) => bytes.length <= MAX_BYTES) ?? [];
      if (!url) throw new Error(`${pack}/${name}: no quality fits under 1 MB`);
      writeFileSync(join(packs, pack, `plate-${name}.jpg`), url);
      console.log(`${pack}/plate-${name}.jpg: ${Math.round(url.length / 1024)} KB at q${quality}`);
    }
  }
} finally {
  await browser.close();
}
