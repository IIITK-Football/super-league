#!/usr/bin/env node
// R10 walkthrough of the home page video in a real browser:
//   node scripts/ui-walkthrough/home-video.mjs local     the running local site (http://localhost:5173)
//   node scripts/ui-walkthrough/home-video.mjs staging   the staging site, behind Cloudflare Access (Keychain token)
// Opens the home page, waits for the video, and records every media request: master, variant and segment answered with
// the right content types, no request to any bucket host (r2.dev), and whether the video is actually playing. Prints one
// JSON evidence line; nothing else is written. Exits non-zero when a check fails.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessHeaders, verifySite } from '../staging-media-check.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = createRequire(join(root, 'frontend/package.json'))('playwright');

const target = process.argv[2];
if (!['local', 'staging'].includes(target)) throw new Error('usage: node scripts/ui-walkthrough/home-video.mjs local|staging');
const site = (target === 'local' ? 'http://localhost:5173' : (process.env.STAGING_SITE_URL || 'https://develop.super-league.pages.dev')).replace(/\/+$/, '');
if (target === 'staging') { const issues = verifySite(site); if (issues.length) throw new Error(issues.join('; ')); }

// H.264 needs a browser that ships it: installed Chrome first, then the bundled Chromium (which may not play it).
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const context = await browser.newContext({ extraHTTPHeaders: target === 'staging' ? accessHeaders() : {} });
const page = await context.newPage();
const media = [];
const hosts = new Set();
page.on('response', (response) => {
  const url = new URL(response.url());
  hosts.add(url.host);
  if (url.pathname.startsWith('/api/media/')) media.push({ path: url.pathname, status: response.status(), type: response.headers()['content-type'] ?? '' });
});

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok: Boolean(ok), detail }); };
await page.goto(`${site}/`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('video', { timeout: 30000 }).catch(() => {});
await page.waitForResponse((r) => r.url().includes('/api/media/') && r.url().endsWith('.ts'), { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(6000);

const state = await page.evaluate(() => {
  const video = document.querySelector('video');
  return video ? { readyState: video.readyState, time: video.currentTime, paused: video.paused, error: video.error?.code ?? null, width: video.videoWidth } : null;
});
const find = (suffix) => media.find((m) => m.path.endsWith(suffix));
check('the home page has a video element', state);
check('master playlist 200 as a playlist', find('/master.m3u8')?.status === 200 && /mpegurl/.test(find('/master.m3u8').type), find('/master.m3u8')?.path);
check('a variant playlist 200 as a playlist', media.some((m) => /\/v\d\/index\.m3u8$/.test(m.path) && m.status === 200 && /mpegurl/.test(m.type)));
check('a segment 200 or 206 as video', media.some((m) => m.path.endsWith('.ts') && [200, 206].includes(m.status) && /mp2t/.test(m.type)));
check('no media request failed', media.every((m) => m.status < 400), media.filter((m) => m.status >= 400).map((m) => `${m.status} ${m.path}`).join(', '));
check('no request to a bucket host', ![...hosts].some((h) => /r2\.dev$/.test(h)), [...hosts].join(','));
check('the video is playing (time advanced)', state && state.time > 0 && !state.paused && state.error === null, JSON.stringify(state));
await browser.close();

const failed = checks.filter((c) => !c.ok);
console.log(JSON.stringify({ target, site, media: media.length, checks }, null, 1));
process.exit(failed.length ? 1 : 0);
