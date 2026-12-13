#!/usr/bin/env node
// The share poster directions (SL-128, step 0): writes each direction's template pack and renders it with synthetic
// seed content, in headless Chromium, through the same drawPoster code the app uses.
//
//   node scripts/poster-directions.mjs            write the packs (public/share-templates/<name>/) and render them
//   node scripts/poster-directions.mjs --render   render only (after editing a template.json by hand)
//
// The plates and overlays are drawn here from gradients, rules and noise: no stock or copied artwork. Renders go to
// docs/design/research/posters/<name>-<layout>.png at the 1200×630 preview size.
import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const frontend = join(dirname(fileURLToPath(import.meta.url)), '..');
const packsDir = join(frontend, 'public/share-templates');
const rendersDir = join(frontend, '../docs/design/research/posters');
const ORIGIN = 'http://poster.local';
const W = 2400;
const H = 1260;

const ICE = '#99d9d9';
const WHITE = '#ffffff';
const GREY = '#9a9a9a';
const INK = '#0b0b0b';
const display = (size, minSize, extra = {}) => ({ style: 'italic', weight: 900, stretch: 'expanded', size, minSize, lineHeight: 1, tracking: -0.01, ...extra });
const label = (size, extra = {}) => ({ style: 'normal', weight: 700, stretch: 'semi-expanded', size, minSize: Math.round(size * 0.7), lineHeight: 1.1, tracking: 0.12, ...extra });
const playerShadow = { color: 'rgba(0,0,0,0.55)', blur: 60, x: 0, y: 24 };
const grain = { name: 'grain', kind: 'grain', src: '../grain.png', alpha: 0.07, blend: 'overlay' };
const FONT = { family: 'Poster Archivo', files: { normal: '../fonts/archivo.woff2', italic: '../fonts/archivo-italic.woff2' } };

// ---- Templates -------------------------------------------------------------------------------------------------
// Coordinates are on the 2400×1260 master; x/y is the anchor point.
function floodlight() {
  const centre = [
    { name: 'kicker', kind: 'text', source: 'kicker', x: 1200, y: 150, w: 980, h: 60, anchor: 'center', font: label(42), color: ICE, case: 'upper' },
    { name: 'homeName', kind: 'text', source: 'home.name', x: 1200, y: 420, w: 980, h: 120, anchor: 'center', font: display(100, 56), color: WHITE, case: 'upper' },
    { name: 'versus', kind: 'text', text: 'v', x: 1200, y: 515, w: 200, h: 60, anchor: 'center', font: display(52, 52), color: GREY },
    { name: 'awayName', kind: 'text', source: 'away.name', x: 1200, y: 610, w: 980, h: 120, anchor: 'center', font: display(100, 56), color: WHITE, case: 'upper' },
    { name: 'time', kind: 'text', source: 'time', x: 1200, y: 800, w: 980, h: 210, anchor: 'center', font: display(210, 120), color: ICE },
    { name: 'date', kind: 'text', source: 'dateline', x: 1200, y: 945, w: 980, h: 70, anchor: 'center', font: label(50, { weight: 800 }), color: WHITE, case: 'upper' },
    { name: 'footer', kind: 'text', source: 'footer', x: 1200, y: 1170, w: 980, h: 50, anchor: 'center', font: label(34), color: GREY, case: 'upper' },
  ];
  const overlay = { name: 'overlay', kind: 'overlay', src: 'overlay.png' };
  return {
    name: 'floodlight', label: 'Floodlight', size: [W, H], plate: 'plate.png', font: FONT,
    notes: 'Two half figures at the outer edges under one overhead light; the time is the largest text, on the centre axis.',
    layouts: {
      players: [
        { name: 'homeLogo', kind: 'logo', source: 'home.logo', x: 1110, y: 270, w: 140, h: 140, anchor: 'center', align: 'center' },
        { name: 'awayLogo', kind: 'logo', source: 'away.logo', x: 1290, y: 270, w: 140, h: 140, anchor: 'center', align: 'center' },
        { name: 'homePlayer', kind: 'player', source: 'home.player.image', x: 400, y: 1260, w: 800, h: 800, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.6, shadow: playerShadow },
        { name: 'awayPlayer', kind: 'player', source: 'away.player.image', x: 2000, y: 1260, w: 800, h: 800, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.6, shadow: playerShadow },
        overlay, grain, ...centre,
      ],
      logos: [
        { name: 'homeLogo', kind: 'logo', source: 'home.logo', x: 380, y: 640, w: 520, h: 520, anchor: 'center', align: 'center', shadow: playerShadow },
        { name: 'awayLogo', kind: 'logo', source: 'away.logo', x: 2020, y: 640, w: 520, h: 520, anchor: 'center', align: 'center', shadow: playerShadow },
        overlay, grain, ...centre.map((s) => (s.name === 'kicker' ? { ...s, y: 230 } : s)),
      ],
    },
  };
}

function scoreboard() {
  const board = [
    { name: 'homeName', kind: 'text', source: 'home.name', x: 500, y: 700, w: 920, h: 130, anchor: 'center-left', textAlign: 'left', font: display(104, 60), color: WHITE, case: 'upper' },
    { name: 'awayName', kind: 'text', source: 'away.name', x: 500, y: 980, w: 920, h: 130, anchor: 'center-left', textAlign: 'left', font: display(104, 60), color: WHITE, case: 'upper' },
    { name: 'time', kind: 'text', source: 'time', x: 1850, y: 800, w: 600, h: 190, anchor: 'center', font: display(170, 96), color: INK },
    { name: 'date', kind: 'text', source: 'date', x: 1850, y: 960, w: 600, h: 64, anchor: 'center', font: label(50, { weight: 800 }), color: INK },
    { name: 'zone', kind: 'text', source: 'zone', x: 1850, y: 640, w: 600, h: 50, anchor: 'center', font: label(38, { weight: 800 }), color: INK },
    { name: 'footer', kind: 'text', source: 'footer', x: 200, y: 1190, w: 1000, h: 50, anchor: 'center-left', textAlign: 'left', font: label(34), color: GREY, case: 'upper' },
    { name: 'venue', kind: 'text', source: 'venue', x: 2200, y: 1190, w: 900, h: 50, anchor: 'center-right', textAlign: 'right', font: label(34), color: GREY, case: 'upper' },
  ];
  const logos = [
    { name: 'homeLogo', kind: 'logo', source: 'home.logo', x: 350, y: 700, w: 190, h: 190, anchor: 'center', align: 'center' },
    { name: 'awayLogo', kind: 'logo', source: 'away.logo', x: 350, y: 980, w: 190, h: 190, anchor: 'center', align: 'center' },
  ];
  const overlay = { name: 'overlay', kind: 'overlay', src: 'overlay.png' };
  return {
    name: 'scoreboard', label: 'Scoreboard', size: [W, H], plate: 'plate.png', font: FONT,
    notes: 'The fixture set as a board, the time in an ice panel; the players stand behind the board.',
    layouts: {
      players: [
        ...logos,
        { name: 'homePlayer', kind: 'player', source: 'home.player.image', x: 760, y: 640, w: 640, h: 640, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.3, shadow: playerShadow },
        { name: 'awayPlayer', kind: 'player', source: 'away.player.image', x: 1640, y: 640, w: 640, h: 640, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.3, shadow: playerShadow },
        overlay, grain,
        { name: 'kicker', kind: 'text', source: 'kicker', x: 1200, y: 300, w: 520, h: 60, anchor: 'center', font: label(42), color: ICE, case: 'upper' },
        ...board,
      ],
      logos: [
        ...logos, overlay, grain,
        { name: 'kicker', kind: 'text', source: 'kicker', x: 1200, y: 300, w: 1900, h: 200, anchor: 'center', font: display(170, 90), color: WHITE, case: 'upper' },
        ...board,
      ],
    },
  };
}

function centreCircle() {
  const text = [
    { name: 'kicker', kind: 'text', source: 'kicker', x: 1200, y: 96, w: 640, h: 56, anchor: 'center', font: label(38), color: GREY, case: 'upper' },
    { name: 'homeName', kind: 'text', source: 'home.name', x: 270, y: 160, w: 700, h: 200, anchor: 'center-left', textAlign: 'left', font: display(84, 54), maxLines: 2, color: WHITE, case: 'upper' },
    { name: 'awayName', kind: 'text', source: 'away.name', x: 2130, y: 160, w: 700, h: 200, anchor: 'center-right', textAlign: 'right', font: display(84, 54), maxLines: 2, color: WHITE, case: 'upper' },
    { name: 'date', kind: 'text', source: 'date', x: 1200, y: 520, w: 560, h: 60, anchor: 'center', font: label(46, { weight: 800 }), color: ICE, case: 'upper' },
    { name: 'time', kind: 'text', source: 'time', x: 1200, y: 640, w: 600, h: 170, anchor: 'center', font: display(160, 90), color: WHITE, shadow: { color: 'rgba(0,0,0,0.6)', blur: 40, y: 8 } },
    { name: 'zone', kind: 'text', source: 'zone', x: 1200, y: 760, w: 300, h: 50, anchor: 'center', font: label(40, { weight: 800 }), color: ICE },
    { name: 'footer', kind: 'text', source: 'footer', x: 1200, y: 1196, w: 900, h: 48, anchor: 'center', font: label(32), color: GREY, case: 'upper' },
  ];
  const smallLogos = [
    { name: 'homeLogo', kind: 'logo', source: 'home.logo', x: 100, y: 160, w: 150, h: 150, anchor: 'center-left', align: 'center' },
    { name: 'awayLogo', kind: 'logo', source: 'away.logo', x: 2300, y: 160, w: 150, h: 150, anchor: 'center-right', align: 'center' },
  ];
  const overlay = { name: 'overlay', kind: 'overlay', src: 'overlay.png' };
  return {
    name: 'centre-circle', label: 'Centre circle', size: [W, H], plate: 'plate.png', font: FONT,
    notes: 'The centre circle and halfway line as thin ice rules; the players meet at the circle, the time inside it.',
    layouts: {
      players: [
        ...smallLogos,
        { name: 'homePlayer', kind: 'player', source: 'home.player.image', x: 660, y: 1260, w: 820, h: 820, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.65, shadow: playerShadow },
        { name: 'awayPlayer', kind: 'player', source: 'away.player.image', x: 1740, y: 1260, w: 820, h: 820, anchor: 'bottom-center', align: 'bottom-center', maxScale: 1.65, shadow: playerShadow },
        overlay, grain, ...text,
      ],
      logos: [
        ...smallLogos,
        { name: 'homeBadge', kind: 'logo', source: 'home.logo', x: 520, y: 700, w: 480, h: 480, anchor: 'center', align: 'center', shadow: playerShadow },
        { name: 'awayBadge', kind: 'logo', source: 'away.logo', x: 1880, y: 700, w: 480, h: 480, anchor: 'center', align: 'center', shadow: playerShadow },
        overlay, grain, ...text,
      ],
    },
  };
}

const TEMPLATES = [floodlight(), scoreboard(), centreCircle()];

// ---- Plates and overlays, drawn in the page --------------------------------------------------------------------
// Each painter runs in Chromium with (ctx, W, H, rand) and draws one 2400×1260 layer.
const PAINTERS = {
  grain: `(ctx, W, H, rand) => {
    const img = ctx.createImageData(W, H);
    for (let i = 0; i < img.data.length; i += 4) { const v = 128 + (rand() - 0.5) * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    ctx.putImageData(img, 0, 0);
  }`,
  'floodlight/plate': `(ctx, W, H) => {
    ctx.fillStyle = '#0b0b0b'; ctx.fillRect(0, 0, W, H);
    // The pitch: a slightly lighter floor below the horizon, mown in bands that widen towards the viewer.
    const floor = ctx.createLinearGradient(0, 760, 0, H); floor.addColorStop(0, 'rgba(255,255,255,0)'); floor.addColorStop(1, 'rgba(255,255,255,0.05)');
    ctx.fillStyle = floor; ctx.fillRect(0, 760, W, H - 760);
    let y = 780, band = 26, on = true;
    while (y < H) { if (on) { ctx.fillStyle = 'rgba(255,255,255,0.022)'; ctx.fillRect(0, y, W, band); } y += band; band *= 1.28; on = !on; }
    // One overhead light, cool white, falling on the centre.
    const light = ctx.createRadialGradient(1200, -260, 80, 1200, -260, 1500);
    light.addColorStop(0, 'rgba(225,245,245,0.30)'); light.addColorStop(0.45, 'rgba(200,235,235,0.10)'); light.addColorStop(1, 'rgba(200,235,235,0)');
    ctx.fillStyle = light; ctx.fillRect(0, 0, W, H);
    // Low side light behind each player.
    for (const x of [400, 2000]) { const g = ctx.createRadialGradient(x, 820, 20, x, 820, 620); g.addColorStop(0, 'rgba(153,217,217,0.10)'); g.addColorStop(1, 'rgba(153,217,217,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  }`,
  'floodlight/overlay': `(ctx, W, H) => {
    const fade = ctx.createLinearGradient(0, 900, 0, H); fade.addColorStop(0, 'rgba(11,11,11,0)'); fade.addColorStop(1, 'rgba(11,11,11,0.92)');
    ctx.fillStyle = fade; ctx.fillRect(0, 900, W, H - 900);
    const vignette = ctx.createRadialGradient(1200, 560, 700, 1200, 560, 1500); vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H);
  }`,
  'scoreboard/plate': `(ctx, W, H) => {
    ctx.fillStyle = '#101010'; ctx.fillRect(0, 0, W, H);
    for (let x = 0, on = true; x < W; x += 200, on = !on) if (on) { ctx.fillStyle = 'rgba(255,255,255,0.018)'; ctx.fillRect(x, 0, 200, H); }
    const light = ctx.createRadialGradient(1200, 0, 60, 1200, 0, 1300); light.addColorStop(0, 'rgba(225,245,245,0.16)'); light.addColorStop(1, 'rgba(225,245,245,0)');
    ctx.fillStyle = light; ctx.fillRect(0, 0, W, H);
    window.__board(ctx, false);
  }`,
  'scoreboard/overlay': `(ctx, W, H) => { window.__board(ctx, true); }`,
  'centre-circle/plate': `(ctx, W, H) => {
    ctx.fillStyle = '#0c0d0d'; ctx.fillRect(0, 0, W, H);
    const light = ctx.createRadialGradient(1200, 640, 40, 1200, 640, 1000); light.addColorStop(0, 'rgba(205,240,240,0.13)'); light.addColorStop(1, 'rgba(205,240,240,0)');
    ctx.fillStyle = light; ctx.fillRect(0, 0, W, H);
    window.__pitch(ctx, 0.5);
  }`,
  'centre-circle/overlay': `(ctx, W, H) => {
    window.__pitch(ctx, 0.22);
    const fade = ctx.createLinearGradient(0, 960, 0, H); fade.addColorStop(0, 'rgba(12,13,13,0)'); fade.addColorStop(1, 'rgba(12,13,13,0.9)');
    ctx.fillStyle = fade; ctx.fillRect(0, 960, W, H - 960);
    const vignette = ctx.createRadialGradient(1200, 640, 760, 1200, 640, 1500); vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H);
  }`,
};

// Shared drawing helpers for the painters.
const HELPERS = `
  window.__board = (ctx, holes) => {
    const r = 12, x = 200, y = 560, w = 2000, h = 560, split = 1500;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
    if (holes) { for (const cy of [700, 980]) { ctx.rect(350 + 110, cy - 110, -220, 220); } }
    ctx.fillStyle = '#171717'; ctx.fill('evenodd');
    ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.clip();
    ctx.fillStyle = '#99d9d9'; ctx.fillRect(split, y, x + w - split, h);
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(x, y + h / 2 - 1, split - x, 2);
    ctx.restore();
    ctx.strokeStyle = '#2a2a2a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(x + 1, y + 1, w - 2, h - 2, r); ctx.stroke();
  };
  window.__pitch = (ctx, alpha) => {
    ctx.save(); ctx.strokeStyle = 'rgba(153,217,217,' + alpha + ')'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(1200, 150); ctx.lineTo(1200, 1140); ctx.stroke();
    ctx.beginPath(); ctx.arc(1200, 640, 360, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(153,217,217,' + alpha + ')'; ctx.beginPath(); ctx.arc(1200, 640, 12, 0, Math.PI * 2); ctx.fill();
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

async function paint(page, painter, w = W, h = H) {
  const data = await page.evaluate(async ({ source, helpers, w, h }) => {
    (0, eval)(helpers);
    let seed = 20261213;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    (0, eval)(source)(canvas.getContext('2d'), w, h, rand);
    return canvas.toDataURL('image/png');
  }, { source: painter, helpers: HELPERS, w, h });
  return Buffer.from(data.split(',')[1], 'base64');
}

async function writePacks(page) {
  mkdirSync(packsDir, { recursive: true });
  writeFileSync(join(packsDir, 'grain.png'), await paint(page, PAINTERS.grain, 256, 256));
  for (const template of TEMPLATES) {
    const dir = join(packsDir, template.name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'template.json'), `${JSON.stringify(template, null, 2)}\n`);
    writeFileSync(join(dir, 'plate.png'), await paint(page, PAINTERS[`${template.name}/plate`]));
    writeFileSync(join(dir, 'overlay.png'), await paint(page, PAINTERS[`${template.name}/overlay`]));
  }
}

async function render(page) {
  mkdirSync(rendersDir, { recursive: true });
  const report = [];
  for (const template of TEMPLATES) {
    for (const layout of ['players', 'logos']) {
      const result = await page.evaluate(async ({ name, layout }) => {
        const { loadPack, drawPoster } = await import('/src/lib/poster/drawPoster.js');
        const { posterSlots } = await import('/src/lib/poster/posterSlots.js');
        const { SAMPLE_TEAMS, SAMPLE_PORTRAITS } = await import('/src/lib/poster/samples.js');
        const [home, away] = [SAMPLE_TEAMS[2], SAMPLE_TEAMS[1]];
        const roster = (side, from) => (layout === 'players' ? [{ id: `${side}1`, image: SAMPLE_PORTRAITS[from] }] : []);
        const match = {
          id: 'sample', date: '2026-12-20T11:00:00Z', venue: 'Main turf',
          home: { name: home.name, short_name: home.shortName, logo_url: home.logo },
          away: { name: away.name, short_name: away.shortName, logo_url: away.logo },
          stage: { name: 'Group A' }, division: { name: 'Ridge Cup' }, season: { name: '2026' },
        };
        const pack = await loadPack(`/public/share-templates/${name}/`);
        const slots = posterSlots(match, { home: roster('h', 0), away: roster('a', 3) });
        const { jpeg, png, quality } = await drawPoster(pack, slots);
        const small = document.createElement('canvas'); small.width = 1200; small.height = 630;
        small.getContext('2d').drawImage(await createImageBitmap(png), 0, 0, 1200, 630);
        return { preview: small.toDataURL('image/png'), jpegBytes: jpeg.size, pngBytes: png.size, quality };
      }, { name: template.name, layout });
      const file = join(rendersDir, `${template.name}-${layout}.png`);
      writeFileSync(file, Buffer.from(result.preview.split(',')[1], 'base64'));
      report.push(`${template.name}-${layout}: jpeg ${Math.round(result.jpegBytes / 1024)} KB at q${result.quality}, master png ${Math.round(result.pngBytes / 1024)} KB`);
    }
  }
  return report;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error('page error:', error.message));
  await serve(page);
  if (!process.argv.includes('--render')) await writePacks(page);
  for (const line of await render(page)) console.log(line);
} finally {
  await browser.close();
}
