#!/usr/bin/env node
// Synthetic media fixtures for LOCAL and STAGING: nothing here is copied from, or points at, production.
//
//   node scripts/media-fixtures.mjs local            print the plan (nothing is written)
//   node scripts/media-fixtures.mjs local --apply    generate, upload to the sl-local-* buckets, point the home page at it
//   node scripts/media-fixtures.mjs staging --apply  the same for sl-staging-intro and sl-staging-screenshot
//   node scripts/media-fixtures.mjs staging --apply --remove-old-video
//                                                    also delete the unknown home-v1 objects from sl-staging-intro
//
// What it makes (ffmpeg and wrangler must be installed):
// - the home video: a generated test pattern stored sideways, encoded with the ladder the dictator screen documents
//   (frontend/src/components/admin/homeSettings.js): silent, three qualities, master.m3u8, v0..v2/index.m3u8 and chunks.
//   The folder is home-v2 in both (a folder is never overwritten: browsers cache video files for a year, so a new clip takes a new folder name);
// - images drawn here (gradients, stripes, rings, dots, plain shapes; no text, no real names): a share image per page,
//   and, locally, a portrait, a team logo, news images and generic play-style icons.
// Uploads go through `wrangler r2 object put` into the environment's own sl-* buckets only: a guard refuses any other
// bucket, `backup` and the other environment's. Keys and tokens are never printed.
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { deflateSync } from 'node:zlib';
import { loadEnvText, verifyTarget } from './staging-checks.mjs';
import { accessHeaders } from './staging-media-check.mjs';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const PAGE_IMAGES = ['home', 'matches', 'standings', 'clubs', 'statistics', 'rules', 'fantasy', 'legends', 'wc'];
// The files the app requires in a home video folder (api/src/lib/homeVideo.ts VIDEO_FILES; a test keeps them equal).
export const VIDEO_LAYOUT = ['master.m3u8', 'v0/index.m3u8', 'v0/chunk_000.ts', 'v1/index.m3u8', 'v1/chunk_000.ts', 'v2/index.m3u8', 'v2/chunk_000.ts'];
const TARGETS = {
  local: { folder: 'home-v2', starts: [0, 4, 8] },
  staging: { folder: 'home-v2', starts: [0, 4, 8] },
};
const LADDER = [{ width: 1440, crf: 16, max: 30 }, { width: 1080, crf: 18, max: 16 }, { width: 720, crf: 20, max: 8 }];

const typeOf = (key) => (key.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : key.endsWith('.ts') ? 'video/mp2t' : 'image/png');

// Refuses any bucket that is not this environment's own sl-* bucket.
export function assertBucket(target, bucket) {
  if (!TARGETS[target]) throw new Error('Refusing: the target must be local or staging.');
  if (!new RegExp(`^sl-${target}-[a-z][a-z-]*$`).test(bucket) || /backup/.test(bucket)) {
    throw new Error(`Refusing bucket "${bucket}": only sl-${target}-* buckets (never backup) may be written for ${target}.`);
  }
}

export function playStyleFiles() {
  const source = readFileSync(join(root, 'frontend/src/data/playStyles.js'), 'utf8');
  return [...source.matchAll(/image: '([^']+)'/g)].map((m) => m[1]);
}

// Everything that will be written: { bucket, key, type, make? } (images are drawn from `make`, video files come from ffmpeg).
export function fixturePlan(target, videoFiles = VIDEO_LAYOUT) {
  if (!TARGETS[target]) throw new Error('The target must be local or staging.');
  const { folder } = TARGETS[target];
  const plan = [];
  const add = (bucket, key, make) => { assertBucket(target, bucket); plan.push({ bucket, key, type: typeOf(key), ...(make ? { make } : {}) }); };
  for (const file of videoFiles) add(`sl-${target}-intro`, `${folder}/${file}`);
  PAGE_IMAGES.forEach((page, i) => add(`sl-${target}-screenshot`, `${page}.png`, { w: 1200, h: 630, style: ['stripes', 'rings', 'dots', 'grid'][i % 4], index: i + 1 }));
  if (target === 'local') {
    playStyleFiles().forEach((file, i) => add('sl-local-playstyles', file, { w: 256, h: 256, style: 'badge', index: i + 1 }));
    for (const n of [1, 2, 3]) {
      add('sl-local-news-images', `news/fixture-${n}.png`, { w: 1200, h: 675, style: ['stripes', 'rings', 'grid'][n - 1], index: n + 2 });
      add('sl-local-player-images', `players/fixture-${n}.png`, { w: 500, h: 500, style: 'bust', index: n });
      add('sl-local-team-logos', `teams/fixture-${n}/logo.png`, { w: 256, h: 256, style: 'badge', index: n + 4 });
    }
  }
  return plan;
}

// ---- PNG drawing (deterministic, no dependencies) ----
const PALETTE = [
  [[20, 83, 45], [74, 222, 128]], [[30, 58, 138], [56, 189, 248]], [[124, 45, 18], [251, 146, 60]], [[88, 28, 135], [232, 121, 249]],
  [[19, 78, 74], [45, 212, 191]], [[127, 29, 29], [248, 113, 113]], [[49, 46, 129], [129, 140, 248]], [[54, 83, 20], [190, 242, 100]],
];
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const WHITE = [255, 255, 255];

function pixel(style, index, x, y, w, h) {
  const [c1, c2] = PALETTE[(index - 1) % PALETTE.length];
  let rgb = mix(c1, c2, (x / w + y / h) / 2);
  const unit = h / 6;
  if (style === 'stripes') {
    if (((x + y) / unit) % 2 < 1) rgb = mix(rgb, WHITE, 0.14);
  } else if (style === 'rings') {
    const r = Math.hypot(x - 0.15 * w, y - 0.95 * h) / (h / 5);
    if (r > 0.5 && Math.floor(r) % 2 === 0) rgb = mix(rgb, WHITE, 0.2);
  } else if (style === 'dots') {
    if (Math.hypot((x % unit) - unit / 2, (y % unit) - unit / 2) < unit / 5) rgb = mix(rgb, WHITE, 0.3);
  } else if (style === 'grid') {
    if (x % unit < 2 || y % unit < 2) rgb = mix(rgb, WHITE, 0.25);
  } else if (style === 'badge') {
    const d = Math.hypot(x - w / 2, y - h / 2) / (Math.min(w, h) / 2);
    if (d > 1) return [15, 23, 42];
    if (d > 0.82 && d < 0.9) rgb = mix(rgb, WHITE, 0.55);
    else if (d < 0.5) rgb = mix(rgb, WHITE, 0.22);
  } else if (style === 'bust') {
    const head = Math.hypot((x - w / 2) / (w * 0.17), (y - h * 0.38) / (h * 0.2));
    const shoulders = Math.hypot((x - w / 2) / (w * 0.42), (y - h * 1.02) / (h * 0.42));
    if (head < 1) rgb = [225, 180, 130];
    else if (shoulders < 1) rgb = [15, 23, 42];
  }
  return rgb;
}

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return (buffer) => {
    let c = 0xffffffff;
    for (const byte of buffer) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(CRC(body), 8 + data.length);
  return out;
}

export function makePng(w, h, style, index) {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y += 1) {
    const row = y * (1 + w * 3);
    raw[row] = 0;
    for (let x = 0; x < w; x += 1) raw.set(pixel(style, index, x, y, w, h), row + 1 + x * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---- Video ----
function buildVideo(outDir, folder) {
  const source = join(outDir, 'showcase.mp4');
  const quiet = ['-y', '-hide_banner', '-loglevel', 'error'];
  // A 14 s test pattern stored sideways (landscape file); the colour changes every 4 s so start times are visible.
  execFileSync('ffmpeg', [...quiet, '-f', 'lavfi', '-i', 'testsrc2=size=1600x900:rate=30:duration=14', '-vf', "hue=h='floor(t/4)*90'",
    '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-an', source], { stdio: 'inherit' });
  const video = join(outDir, 'video');
  mkdirSync(join(video, folder), { recursive: true });
  execFileSync('ffmpeg', [...quiet, '-i', source,
    '-filter_complex', `[0:v]split=3[a][b][c];${LADDER.map(({ width }, i) => `[${'abc'[i]}]scale=w='min(${width},iw)':h=-2:flags=lanczos[q${i}]`).join(';')}`,
    '-map', '[q0]', '-map', '[q1]', '-map', '[q2]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    ...LADDER.flatMap(({ crf, max }, i) => [`-crf:v:${i}`, String(crf), `-maxrate:v:${i}`, `${max}M`, `-bufsize:v:${i}`, `${max * 2}M`]),
    '-force_key_frames', 'expr:gte(t,n_forced*2)', '-sc_threshold', '0',
    '-f', 'hls', '-hls_time', '4', '-hls_playlist_type', 'vod', '-hls_flags', 'independent_segments',
    '-hls_segment_filename', `${folder}/v%v/chunk_%03d.ts`, '-master_pl_name', 'master.m3u8',
    '-var_stream_map', 'v:0 v:1 v:2', `${folder}/v%v/index.m3u8`], { cwd: video, stdio: 'inherit' });
  const files = [];
  const walk = (dir) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else files.push(relative(join(video, folder), path)); } };
  walk(join(video, folder));
  for (const needed of VIDEO_LAYOUT) if (!files.includes(needed)) throw new Error(`ffmpeg did not produce ${needed}`);
  return { dir: join(video, folder), files: files.sort() };
}

// ---- Uploads and settings ----
const wrangler = (args) => run('pnpm', ['--dir', 'api', 'exec', 'wrangler', ...args], { cwd: root, maxBuffer: 1 << 24 });

async function pool(items, size, worker) {
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (next < items.length) { const item = items[next]; next += 1; await worker(item); } }));
}

function supabaseFor(target) {
  if (target === 'local') {
    const out = execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const status = JSON.parse(out.slice(out.indexOf('{')));
    if (status.API_URL !== 'http://127.0.0.1:54321') throw new Error('Refusing: the API is not this repository\'s local stack.');
    return { url: status.API_URL, key: status.SECRET_KEY };
  }
  const file = join(root, '.env.staging.local');
  if (!existsSync(file)) throw new Error('.env.staging.local is missing');
  const env = loadEnvText(readFileSync(file, 'utf8'));
  const problems = verifyTarget(env);
  if (problems.length) throw new Error(`Refusing to run: ${problems.join('; ')}`);
  return { url: env.SUPABASE_URL.replace(/\/+$/, ''), key: env.SECRET_KEY ?? env.SUPABASE_SECRET_KEY };
}

async function pointHomeAt(target, version) {
  const { url, key } = supabaseFor(target);
  const response = await fetch(`${url}/rest/v1/home_settings?id=eq.true`, {
    method: 'PATCH',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ video_version: version, video_starts: TARGETS[target].starts }),
  });
  if (!response.ok) throw new Error(`Setting the home video answered ${response.status}`);
}

// Staging only: the keys of the old home-v1 folder, read through the site's own playlists.
async function oldStagingVideoKeys() {
  const site = (process.env.STAGING_SITE_URL || 'https://develop.super-league.pages.dev').replace(/\/+$/, '');
  const get = async (path) => {
    const response = await fetch(site + path, { headers: { ...accessHeaders(), 'user-agent': 'sl-media-fixtures' } });
    return response.ok ? response.text() : null;
  };
  const entries = (text) => text.split(/\r?\n/).filter((line) => line.startsWith('/api/media/home-v1/'));
  const master = await get('/api/media/home-v1/master.m3u8');
  if (!master) return [];
  const keys = new Set(['home-v1/master.m3u8']);
  for (const variant of entries(master)) {
    keys.add(variant.replace('/api/media/', ''));
    const playlist = await get(variant);
    for (const segment of playlist ? entries(playlist) : []) keys.add(segment.replace('/api/media/', ''));
  }
  return [...keys];
}

async function main() {
  const [target, ...flags] = process.argv.slice(2);
  if (!TARGETS[target]) throw new Error('usage: node scripts/media-fixtures.mjs local|staging [--apply] [--remove-old-video]');
  const apply = flags.includes('--apply');
  const preview = fixturePlan(target);
  console.log(`${target}: ${preview.length} files in ${[...new Set(preview.map((i) => i.bucket))].join(', ')} (video folder ${TARGETS[target].folder})`);
  if (!apply) { console.log('Nothing written. Add --apply to generate and upload.'); return; }

  for (const tool of ['ffmpeg', 'pnpm']) execFileSync(tool, ['-version'], { stdio: 'ignore' });
  const outDir = join(tmpdir(), `sl-media-fixtures-${target}`);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  // The clip is encoded once and cached; staging reuses the local files under its own folder name (--regenerate to redo it).
  const cache = join(tmpdir(), 'sl-media-fixtures-video');
  if (flags.includes('--regenerate') || !existsSync(join(cache, 'master.m3u8'))) {
    console.log('Encoding the test-pattern video...');
    rmSync(cache, { recursive: true, force: true });
    const built = buildVideo(outDir, 'cache');
    cpSync(built.dir, cache, { recursive: true });
  } else {
    console.log('Reusing the cached test-pattern video.');
  }
  const files = [];
  const walk = (dir) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else files.push(relative(cache, path)); } };
  walk(cache);
  const video = { dir: cache, files: files.sort() };
  const plan = fixturePlan(target, video.files);
  for (const item of plan) {
    if (item.make) {
      const file = join(outDir, 'images', item.bucket, item.key);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, makePng(item.make.w, item.make.h, item.make.style, item.make.index));
      item.file = file;
    } else {
      item.file = join(video.dir, item.key.slice(TARGETS[target].folder.length + 1));
    }
  }

  const mode = target === 'local' ? '--local' : '--remote';
  let done = 0;
  // The local store is a single SQLite file: writes go one at a time there, in parallel to the remote staging buckets.
  await pool(plan, target === 'local' ? 1 : 4, async (item) => {
    assertBucket(target, item.bucket);
    await wrangler(['r2', 'object', 'put', `${item.bucket}/${item.key}`, '--file', item.file, '--content-type', item.type, mode]);
    done += 1;
    if (done % 10 === 0 || done === plan.length) console.log(`  uploaded ${done}/${plan.length}`);
  });

  await pointHomeAt(target, Number(TARGETS[target].folder.replace('home-v', '')));
  console.log(`The home page now plays ${TARGETS[target].folder} (starts ${TARGETS[target].starts.join(', ')} s).`);

  if (target === 'staging' && flags.includes('--remove-old-video')) {
    const keys = await oldStagingVideoKeys();
    console.log(`Removing ${keys.length} old home-v1 objects from sl-staging-intro...`);
    await pool(keys, 4, async (key) => {
      if (!key.startsWith('home-v1/')) throw new Error(`Refusing to delete ${key}`);
      assertBucket('staging', 'sl-staging-intro');
      await wrangler(['r2', 'object', 'delete', `sl-staging-intro/${key}`, '--remote']);
    });
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
