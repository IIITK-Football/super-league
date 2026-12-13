#!/usr/bin/env node
// The share poster directions (SL-128, step 0): writes each direction's template pack and renders it with synthetic
// seed content, in headless Chromium (or WebKit with --webkit), through the same drawPoster code the app uses.
//
//   node scripts/poster-directions.mjs            write the packs (public/share-templates/<name>/) and render them
//   node scripts/poster-directions.mjs --render   render only (after editing a template.json by hand)
//
// The plates and overlays are drawn here from gradients, rules, dots and light: no stock or copied artwork. The
// effects on the players (floor shadow, back glow, outer glow, colour grade, rim light), the beams and the grain are
// template operations that drawPoster runs for every fixture. Renders go to docs/design/research/posters/ at the
// 1200×630 preview size: <name>-players.png, <name>-logos.png and <name>-long-names.png.
import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const frontend = join(dirname(fileURLToPath(import.meta.url)), '..');
const packsDir = join(frontend, 'public/share-templates');
const rendersDir = join(frontend, '../docs/design/research/posters');
const ORIGIN = 'http://poster.local';
const W = 2400;
const H = 1260;

const ICE = '#99d9d9';
const WHITE = '#ffffff';
const GREY = '#a3a3a3';
const display = (size, minSize, extra = {}) => ({ style: 'italic', weight: 900, stretch: 'expanded', size, minSize, lineHeight: 1, tracking: -0.01, ...extra });
const label = (size, extra = {}) => ({ style: 'normal', weight: 700, stretch: 'semi-expanded', size, minSize: Math.round(size * 0.7), lineHeight: 1.1, tracking: 0.14, ...extra });
const FONT = { family: 'Poster Archivo', files: { normal: '../fonts/archivo.woff2', italic: '../fonts/archivo-italic.woff2' } };
const typeShadow = { color: 'rgba(0,0,0,0.7)', blur: 36, y: 12 };

// The player treatment, shared by both directions. `side` is home or away; the light comes from above the centre.
const playerFx = (side, angle) => ({
  tint: `${side}.color`,
  floorShadow: { width: 0.5, height: 0.07, y: 0.985, alpha: 0.85 },
  backGlow: { y: 0.42, radius: 0.72, alpha: 0.42 },
  outerGlow: { blur: 70, alpha: 0.55 },
  grade: { stops: ['#05080a', `${side}.color`, '#f4fcfc'], mix: 0.4 },
  rim: { angle, width: 7, blur: 22, alpha: 0.6, color: '#eafcfc' },
});
const logoFx = (side) => ({ tint: `${side}.color`, backGlow: { y: 0.5, radius: 0.85, alpha: 0.35 }, outerGlow: { blur: 50, alpha: 0.45 }, floorShadow: { width: 0.4, height: 0.05, y: 1.08, alpha: 0.7 } });
// Giant outlined club names set behind each player: the players overlap the type.
const ghost = (side, x) => ({ name: `${side}Ghost`, kind: 'backtext', source: `${side}.shortName`, x, y: 470, w: 760, h: 340, anchor: 'center',
  font: display(330, 60), stroke: { width: 4, color: `${side}.color` }, alpha: 0.55, case: 'upper' });

// ---- Templates -------------------------------------------------------------------------------------------------
// Coordinates are on the 2400×1260 master; x/y is the anchor point.
function floodlight() {
  const centre = [
    { name: 'kicker', kind: 'text', source: 'kicker', x: 1200, y: 150, w: 980, h: 60, anchor: 'center', font: label(42), color: ICE, case: 'upper' },
    { name: 'homeName', kind: 'text', source: 'home.name', x: 1200, y: 405, w: 1000, h: 130, anchor: 'center', font: display(100, 58), maxLines: 2, color: WHITE, case: 'upper', shadow: typeShadow },
    { name: 'versus', kind: 'text', text: 'v', x: 1200, y: 505, w: 200, h: 60, anchor: 'center', font: display(52, 52), color: ICE },
    { name: 'awayName', kind: 'text', source: 'away.name', x: 1200, y: 605, w: 1000, h: 130, anchor: 'center', font: display(100, 58), maxLines: 2, color: WHITE, case: 'upper', shadow: typeShadow },
    { name: 'time', kind: 'text', source: 'time', x: 1200, y: 810, w: 1000, h: 230, anchor: 'center', font: display(230, 130), color: ICE,
      depth: { size: 0.05, color: '#1d3f3f' }, shadow: { color: 'rgba(0,0,0,0.75)', blur: 50, y: 18 } },
    { name: 'date', kind: 'text', source: 'dateline', x: 1200, y: 960, w: 980, h: 70, anchor: 'center', font: label(52, { weight: 800 }), color: WHITE, case: 'upper', shadow: typeShadow },
    { name: 'footer', kind: 'text', source: 'footer', x: 1200, y: 1180, w: 980, h: 50, anchor: 'center', font: label(34), color: GREY, case: 'upper' },
  ];
  const light = { name: 'floodlights', kind: 'light',
    beams: [
      { x: 230, y: 70, angle: 38, spread: 16, length: 1700, alpha: 0.15 },
      { x: 230, y: 70, angle: 62, spread: 10, length: 1500, alpha: 0.11 },
      { x: 2170, y: 70, angle: 142, spread: 16, length: 1700, alpha: 0.15 },
      { x: 2170, y: 70, angle: 118, spread: 10, length: 1500, alpha: 0.11 },
    ],
    haze: [{ x: 1200, y: 760, r: 1000, alpha: 0.06 }, { x: 230, y: 70, r: 260, alpha: 0.35 }, { x: 2170, y: 70, r: 260, alpha: 0.35 }] };
  const overlay = { name: 'overlay', kind: 'overlay', src: 'overlay.png' };
  return {
    name: 'floodlight', label: 'Floodlight (recommended)', size: [W, H], plate: 'plate.png', font: FONT, finish: { grain: 16 },
    notes: 'Two players at the outer edges under two floodlight banks, rim-lit and graded in their club colour, standing over their club names; the time is the largest text, with depth, on the centre axis.',
    layouts: {
      players: [
        { name: 'homeLogo', kind: 'logo', source: 'home.logo', x: 1105, y: 265, w: 130, h: 130, anchor: 'center', align: 'center' },
        { name: 'awayLogo', kind: 'logo', source: 'away.logo', x: 1295, y: 265, w: 130, h: 130, anchor: 'center', align: 'center' },
        ghost('home', 400), ghost('away', 2000),
        { name: 'homePlayer', kind: 'player', source: 'home.player.image', x: 400, y: 1260, w: 820, h: 820, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.65, effects: playerFx('home', -45) },
        { name: 'awayPlayer', kind: 'player', source: 'away.player.image', x: 2000, y: 1260, w: 820, h: 820, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.65, effects: playerFx('away', -135) },
        light, overlay, ...centre,
      ],
      logos: [
        ghost('home', 400), ghost('away', 2000),
        { name: 'homeLogo', kind: 'logo', source: 'home.logo', x: 400, y: 660, w: 500, h: 500, anchor: 'center', align: 'center', effects: logoFx('home') },
        { name: 'awayLogo', kind: 'logo', source: 'away.logo', x: 2000, y: 660, w: 500, h: 500, anchor: 'center', align: 'center', effects: logoFx('away') },
        light, overlay, ...centre.map((s) => (s.name === 'kicker' ? { ...s, y: 230 } : s)),
      ],
    },
  };
}

function centreCircle() {
  const text = [
    { name: 'kicker', kind: 'text', source: 'kicker', x: 1200, y: 96, w: 640, h: 56, anchor: 'center', font: label(38), color: GREY, case: 'upper' },
    { name: 'homeName', kind: 'text', source: 'home.name', x: 270, y: 160, w: 720, h: 230, anchor: 'center-left', textAlign: 'left', font: display(84, 50), maxLines: 3, color: WHITE, case: 'upper', shadow: typeShadow },
    { name: 'awayName', kind: 'text', source: 'away.name', x: 2130, y: 160, w: 720, h: 230, anchor: 'center-right', textAlign: 'right', font: display(84, 50), maxLines: 3, color: WHITE, case: 'upper', shadow: typeShadow },
    { name: 'date', kind: 'text', source: 'date', x: 1200, y: 535, w: 520, h: 60, anchor: 'center', font: label(46, { weight: 800 }), color: ICE, case: 'upper', shadow: typeShadow },
    { name: 'time', kind: 'text', source: 'time', x: 1200, y: 650, w: 600, h: 170, anchor: 'center', font: display(160, 90), color: WHITE,
      depth: { size: 0.05, color: '#2b3a3a' }, shadow: { color: 'rgba(0,0,0,0.75)', blur: 44, y: 14 } },
    { name: 'zone', kind: 'text', source: 'zone', x: 1200, y: 770, w: 300, h: 50, anchor: 'center', font: label(40, { weight: 800 }), color: ICE },
    { name: 'footer', kind: 'text', source: 'footer', x: 1200, y: 1196, w: 900, h: 48, anchor: 'center', font: label(32), color: GREY, case: 'upper' },
  ];
  const smallLogos = [
    { name: 'homeLogo', kind: 'logo', source: 'home.logo', x: 100, y: 160, w: 150, h: 150, anchor: 'center-left', align: 'center' },
    { name: 'awayLogo', kind: 'logo', source: 'away.logo', x: 2300, y: 160, w: 150, h: 150, anchor: 'center-right', align: 'center' },
  ];
  const light = { name: 'spotlight', kind: 'light',
    beams: [
      { x: 1200, y: -120, angle: 90, spread: 30, length: 1500, alpha: 0.12 },
      { x: 1200, y: -120, angle: 112, spread: 9, length: 1500, alpha: 0.1 },
      { x: 1200, y: -120, angle: 68, spread: 9, length: 1500, alpha: 0.1 },
    ],
    haze: [{ x: 1200, y: 650, r: 560, alpha: 0.08 }] };
  const overlay = { name: 'overlay', kind: 'overlay', src: 'overlay.png' };
  return {
    name: 'centre-circle', label: 'Centre circle (alternative)', size: [W, H], plate: 'plate.png', font: FONT, finish: { grain: 16 },
    notes: 'The centre circle and halfway line as thin ice rules under one overhead spotlight; the players, rim-lit and graded in their club colour, meet at the circle, with the time inside it.',
    layouts: {
      players: [
        ...smallLogos,
        { name: 'homePlayer', kind: 'player', source: 'home.player.image', x: 660, y: 1260, w: 820, h: 820, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.65, effects: playerFx('home', -60) },
        { name: 'awayPlayer', kind: 'player', source: 'away.player.image', x: 1740, y: 1260, w: 820, h: 820, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.65, effects: playerFx('away', -120) },
        light, overlay, ...text,
      ],
      logos: [
        ...smallLogos,
        { name: 'homeBadge', kind: 'logo', source: 'home.logo', x: 500, y: 700, w: 460, h: 460, anchor: 'center', align: 'center', effects: logoFx('home') },
        { name: 'awayBadge', kind: 'logo', source: 'away.logo', x: 1900, y: 700, w: 460, h: 460, anchor: 'center', align: 'center', effects: logoFx('away') },
        light, overlay, ...text,
      ],
    },
  };
}

const TEMPLATES = [floodlight(), centreCircle()];

// ---- Plates and overlays, drawn in the page --------------------------------------------------------------------
// Each painter runs in Chromium with (ctx, W, H) and draws one 2400×1260 layer. Plates are quantised (see paint) so
// they stay well under 1 MB; the grain added when a poster is drawn hides any banding.
const PAINTERS = {
  'floodlight/plate': `(ctx, W, H) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#0a0d0e'); sky.addColorStop(0.55, '#0c1011'); sky.addColorStop(1, '#050606');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // The far stand: a band of haze along the horizon.
    const horizon = ctx.createLinearGradient(0, 640, 0, 900); horizon.addColorStop(0, 'rgba(190,230,230,0)'); horizon.addColorStop(0.5, 'rgba(190,230,230,0.07)'); horizon.addColorStop(1, 'rgba(190,230,230,0)');
    ctx.fillStyle = horizon; ctx.fillRect(0, 640, W, 260);
    // The pitch below the horizon, mown in bands that widen towards the viewer.
    let y = 800, band = 24, on = true;
    while (y < H) { if (on) { ctx.fillStyle = 'rgba(255,255,255,0.025)'; ctx.fillRect(0, y, W, band); } y += band; band *= 1.3; on = !on; }
    // Two floodlight banks: a grid of lamps under a bloom.
    for (const cx of [230, 2170]) {
      const bloom = ctx.createRadialGradient(cx, 70, 10, cx, 70, 420); bloom.addColorStop(0, 'rgba(235,252,252,0.35)'); bloom.addColorStop(1, 'rgba(235,252,252,0)');
      ctx.fillStyle = bloom; ctx.fillRect(cx - 420, 0, 840, 520);
      ctx.fillStyle = 'rgba(245,255,255,0.95)';
      for (let r = 0; r < 3; r += 1) for (let c = 0; c < 6; c += 1) { ctx.beginPath(); ctx.roundRect(cx - 105 + c * 36, 40 + r * 22, 26, 14, 3); ctx.fill(); }
    }
    window.__halftone(ctx, 0.06);
  }`,
  'floodlight/overlay': `(ctx, W, H) => {
    const fade = ctx.createLinearGradient(0, 940, 0, H); fade.addColorStop(0, 'rgba(6,7,7,0)'); fade.addColorStop(1, 'rgba(6,7,7,0.94)');
    ctx.fillStyle = fade; ctx.fillRect(0, 940, W, H - 940);
    const vignette = ctx.createRadialGradient(1200, 600, 760, 1200, 600, 1500); vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,0.6)');
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H);
  }`,
  'centre-circle/plate': `(ctx, W, H) => {
    const ground = ctx.createLinearGradient(0, 0, 0, H); ground.addColorStop(0, '#090b0c'); ground.addColorStop(1, '#050606');
    ctx.fillStyle = ground; ctx.fillRect(0, 0, W, H);
    const pool = ctx.createRadialGradient(1200, 650, 40, 1200, 650, 1000); pool.addColorStop(0, 'rgba(205,240,240,0.12)'); pool.addColorStop(1, 'rgba(205,240,240,0)');
    ctx.fillStyle = pool; ctx.fillRect(0, 0, W, H);
    window.__halftone(ctx, 0.05);
    window.__pitch(ctx, 0.5);
  }`,
  'centre-circle/overlay': `(ctx, W, H) => {
    window.__pitch(ctx, 0.2);
    const fade = ctx.createLinearGradient(0, 960, 0, H); fade.addColorStop(0, 'rgba(6,7,7,0)'); fade.addColorStop(1, 'rgba(6,7,7,0.92)');
    ctx.fillStyle = fade; ctx.fillRect(0, 960, W, H - 960);
    const vignette = ctx.createRadialGradient(1200, 640, 760, 1200, 640, 1500); vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H);
  }`,
};

// Shared drawing helpers for the painters.
const HELPERS = `
  // A halftone screen in the lower corners: dots that shrink towards the centre.
  window.__halftone = (ctx, alpha) => {
    ctx.save(); ctx.fillStyle = 'rgba(200,240,240,' + alpha + ')';
    const step = 22;
    for (let y = 560; y < 1260; y += step) for (let x = 0; x < 2400; x += step) {
      const edge = Math.min(x, 2400 - x) / 1100; const low = (y - 560) / 700;
      const r = Math.max(0, (1 - edge) * low) * step * 0.48;
      if (r > 0.6) { ctx.beginPath(); ctx.arc(x + (((y / step) & 1) ? step / 2 : 0), y, r, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
  };
  // The halfway line stops at the centre circle, so nothing crosses the time and date inside it.
  window.__pitch = (ctx, alpha) => {
    ctx.save(); ctx.strokeStyle = 'rgba(153,217,217,' + alpha + ')'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(1200, 150); ctx.lineTo(1200, 650 - 380); ctx.moveTo(1200, 650 + 380); ctx.lineTo(1200, 1140); ctx.stroke();
    ctx.beginPath(); ctx.arc(1200, 650, 380, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  };
`;

// ---- The page --------------------------------------------------------------------------------------------------
const TYPES = { '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.html': 'text/html' };
async function serve(page) {
  await page.route(`${ORIGIN}/**`, (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><body></body>' });
    let file = join(frontend, path);
    if (!existsSync(file) && existsSync(`${file}.js`)) file = `${file}.js`;
    if (!existsSync(file) || !statSync(file).isFile()) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
  });
  await page.goto(`${ORIGIN}/`);
}

async function paint(page, painter, quantise = false, w = W, h = H) {
  const data = await page.evaluate(async ({ source, helpers, w, h, quantise }) => {
    (0, eval)(helpers);
    let seed = 20261213;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    (0, eval)(source)(ctx, w, h, rand);
    // Quantise opaque layers to steps of 8 per channel: far smaller PNGs, and the drawn grain hides the steps.
    if (quantise) {
      const data = ctx.getImageData(0, 0, w, h);
      for (let i = 0; i < data.data.length; i += 4) for (let c = 0; c < 3; c += 1) data.data[i + c] = (data.data[i + c] >> 3) << 3;
      ctx.putImageData(data, 0, 0);
    }
    return canvas.toDataURL('image/png');
  }, { source: painter, helpers: HELPERS, w, h, quantise });
  return Buffer.from(data.split(',')[1], 'base64');
}

async function writePacks(page) {
  mkdirSync(packsDir, { recursive: true });
  for (const template of TEMPLATES) {
    const dir = join(packsDir, template.name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'template.json'), `${JSON.stringify(template, null, 2)}\n`);
    writeFileSync(join(dir, 'plate.png'), await paint(page, PAINTERS[`${template.name}/plate`], true));
    writeFileSync(join(dir, 'overlay.png'), await paint(page, PAINTERS[`${template.name}/overlay`]));
  }
}

async function render(page) {
  mkdirSync(rendersDir, { recursive: true });
  const report = [];
  for (const template of TEMPLATES) {
    for (const layout of ['players', 'logos', 'long-names']) {
      const result = await page.evaluate(async ({ name, layout }) => {
        const { loadPack, drawPoster } = await import('/src/lib/poster/drawPoster.js');
        const { posterSlots } = await import('/src/lib/poster/posterSlots.js');
        const { SAMPLE_TEAMS, SAMPLE_PORTRAITS } = await import('/src/lib/poster/samples.js');
        const long = layout === 'long-names';
        const [home, away] = long ? [SAMPLE_TEAMS[0], SAMPLE_TEAMS[3]] : [SAMPLE_TEAMS[2], SAMPLE_TEAMS[1]];
        const roster = (side, from) => (layout !== 'logos' ? [{ id: `${side}1`, image: SAMPLE_PORTRAITS[from] }] : []);
        const match = {
          id: 'sample', date: '2026-12-20T11:00:00Z', venue: 'Main turf',
          home: { name: long ? 'Royal Engineers Old Boys Association' : home.name, short_name: home.shortName, logo_url: home.logo, team_color: home.color },
          away: { name: long ? 'The Extraordinary Eleven of Slough' : away.name, short_name: away.shortName, logo_url: away.logo, team_color: away.color },
          stage: { name: 'Group A' }, division: { name: 'Ridge Cup' }, season: { name: '2026' },
        };
        const pack = await loadPack(`/public/share-templates/${name}/`);
        const slots = posterSlots(match, { home: roster('h', long ? 1 : 0), away: roster('a', long ? 5 : 3) });
        const { jpeg, png, quality } = await drawPoster(pack, slots);
        const small = document.createElement('canvas'); small.width = 1200; small.height = 630;
        small.getContext('2d').drawImage(await createImageBitmap(png), 0, 0, 1200, 630);
        return { preview: small.toDataURL('image/png'), jpegBytes: jpeg.size, pngBytes: png.size, quality };
      }, { name: template.name, layout });
      const file = join(rendersDir, `${template.name}-${layout}${engine === webkit ? '-webkit' : ''}.png`);
      writeFileSync(file, Buffer.from(result.preview.split(',')[1], 'base64'));
      report.push(`${template.name}-${layout}: jpeg ${Math.round(result.jpegBytes / 1024)} KB at q${result.quality}, master png ${Math.round(result.pngBytes / 1024)} KB`);
    }
  }
  return report;
}

const engine = process.argv.includes('--webkit') ? webkit : chromium;
const browser = await engine.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error('page error:', error.message));
  await serve(page);
  if (!process.argv.includes('--render')) await writePacks(page);
  for (const line of await render(page)) console.log(line);
} finally {
  await browser.close();
}
