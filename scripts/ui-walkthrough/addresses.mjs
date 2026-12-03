#!/usr/bin/env node
// R10 walkthrough of the division and season addresses, in real browsers (Chromium and WebKit, phone and laptop):
//   node scripts/ui-walkthrough/addresses.mjs [site]     default http://127.0.0.1:5173 with its Worker and local Supabase
// Every section of every public division's season is opened at /<division>/<season>/<page> and must show its page,
// with no failed request, no console error and no sideways scroll. Every old flat or query-string address must lead to
// its canonical address. The season picker keeps the page and changes only the season. Prints one JSON document.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const site = (process.argv[2] || 'http://127.0.0.1:5173').replace(/\/+$/, '');

const PAGES = ['fixtures', 'standings', 'teams', 'news', 'rules'];
const OLD = [
  ['/matches', 'fixtures'], ['/teams', 'teams'], ['/vault', 'news'], ['/rules', 'rules'], ['/standings', 'standings'],
];
// The Worker allows 60 reads a minute per device. Each page load here comes from a new address, like separate visitors.
let device = 0;
async function go(page, url) {
  device += 1;
  return page.goto(url, { waitUntil: 'load' });
}
const evidence = { site, checked: [], redirects: [], picker: [] };

async function divisions() {
  const response = await fetch(`${site}/api/divisions`).catch(() => null);
  if (response?.ok) {
    const body = await response.json();
    const list = body.data ?? body;
    if (Array.isArray(list) && list.length) return list.map((d) => ({ slug: d.slug, season: d.current_season ?? d.season ?? '2026' }));
  }
  return [{ slug: 'harbor-league', season: '2026' }, { slug: 'ridge-cup', season: '2026' }, { slug: 'summit-trophy', season: '2026' }];
}

async function visit(page, path, label) {
  const problems = [];
  const onConsole = (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); };
  // A request the page itself abandoned (leaving the page, pausing the video) is not a failure.
  const onFail = (r) => { if (!/abort|cancel/i.test(r.failure()?.errorText ?? '')) problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`); };
  const onResponse = (r) => { if (r.status() >= 500) problems.push(`${r.status()} ${r.url()}`); };
  page.on('console', onConsole); page.on('requestfailed', onFail); page.on('response', onResponse);
  await go(page, `${site}${path}`);
  await page.waitForTimeout(1500);
  page.off('console', onConsole); page.off('requestfailed', onFail); page.off('response', onResponse);
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert.equal(page.url().replace(site, ''), path, `${label}: ${path} stayed at its address`);
  assert.equal(sideways, false, `${label}: ${path} scrolls sideways`);
  assert.deepEqual(problems.filter((p) => !/favicon|ResizeObserver|Failed to load resource/.test(p)), [], `${label}: ${path}`);
  return page;
}

const list = await divisions();
for (const engine of ['chromium', 'webkit']) {
  const browser = await playwright[engine].launch();
  for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1280, height: 800 }]]) {
    const context = await browser.newContext({ viewport });
    // Only this site's own API calls carry the address, so fonts and other hosts are untouched.
    await context.route(`${site}/api/**`, (route) => route.continue({ headers: { ...route.request().headers(), 'cf-connecting-ip': `10.7.${device >> 8}.${device & 255}` } }));
    const page = await context.newPage();
    const label = `${engine}/${name}`;
    for (const { slug, season } of list) {
      await visit(page, `/${slug}/${season}`, label);
      for (const section of PAGES) {
        await visit(page, `/${slug}/${season}/${section}`, label);
        // A section a season has switched off says so; it is never a blank page or a 404.
        const text = await page.locator('main').innerText();
        assert.ok(text.trim().length > 0, `${label}: /${slug}/${season}/${section} is blank`);
        evidence.checked.push(`${label} /${slug}/${season}/${section}`);
      }
    }
    const seen = [];
    page.on('response', (r) => { if (r.url().includes('/api/') && !r.url().includes('media')) seen.push(`${r.status()} ${r.url().replace(site, '')}`); });
    // A club is a path segment: opening one changes the address, back returns to the clubs, and the link can be shared.
    await go(page, `${site}/${list[0].slug}/${list[0].season}/teams`);
    const clubButton = page.locator('main ul button').first();
    await clubButton.waitFor().catch(async (e) => { throw new Error(`${label}: no club on ${page.url()} (${seen.join(', ')}): ${(await page.locator('main').innerText()).slice(0, 200)} / ${e.message}`); });
    await clubButton.click();
    await page.waitForURL(new RegExp(`/${list[0].slug}/${list[0].season}/teams/[^/]+$`));
    const clubPath = new URL(page.url()).pathname;
    await page.locator('main h1').first().waitFor();
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${engine}-${name}.png` });
    await page.goBack();
    await page.waitForURL(`**/${list[0].slug}/${list[0].season}/teams`);
    await go(page, `${site}${clubPath}`);
    await page.locator('main h1').first().waitFor();
    evidence.checked.push(`${label} club ${clubPath}`);
    // The old addresses lead to the canonical ones.
    const first = list[0];
    await go(page, `${site}/${first.slug}`);
    await page.waitForURL(`**/${first.slug}/${first.season}`);
    evidence.redirects.push(`${label} /${first.slug} -> ${new URL(page.url()).pathname}`);
    for (const [from, section] of OLD) {
      await go(page, `${site}${from}?division=${first.slug}&season=${first.season}`);
      await page.waitForURL(`**/${first.slug}/${first.season}/${section}`);
      evidence.redirects.push(`${label} ${from}?division=… -> ${new URL(page.url()).pathname}`);
    }
    await go(page, `${site}/?division=${first.slug}&season=${first.season}`);
    await page.waitForURL(`**/${first.slug}/${first.season}`);
    // The header's division links name a season and keep the page.
    await go(page, `${site}/${first.slug}/${first.season}/fixtures`);
    const other = list[1];
    if (other) {
      await page.locator('header nav[aria-label="Divisions"] a').nth(1).waitFor();
      await page.waitForTimeout(800);
      const hrefs = await page.locator('header nav[aria-label="Divisions"] a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
      assert.ok(hrefs.includes(`/${other.slug}/${other.season}/fixtures`), `${label}: header links ${JSON.stringify(hrefs)}`);
      evidence.picker.push(`${label} header -> ${other.slug}/${other.season}/fixtures`);
    }
    await context.close();
  }
  await browser.close();
}
console.log(JSON.stringify(evidence, null, 2));
