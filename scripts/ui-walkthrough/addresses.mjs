#!/usr/bin/env node
// R10 walkthrough of the division and season addresses, in real browsers (Chromium and WebKit, phone and laptop):
//   node scripts/ui-walkthrough/addresses.mjs local      the running local site (http://127.0.0.1:5173) and Worker
//   node scripts/ui-walkthrough/addresses.mjs staging    the staging site, behind Cloudflare Access (Keychain token)
// Every section of every public division's season is opened at /<division>/<season>/<page> and must show its page,
// with no failed request, no console error and no sideways scroll. A club opens as a path segment and the link can be
// opened again. Every old flat or query-string address leads to its canonical address, and the header's division links
// name a season and keep the page. Prints one JSON evidence document.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessHeaders, verifySite } from '../staging-media-check.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const target = process.argv[2];
if (!['local', 'staging'].includes(target)) throw new Error('usage: node scripts/ui-walkthrough/addresses.mjs local|staging');
const local = target === 'local';
const site = local ? 'http://127.0.0.1:5173' : (process.env.STAGING_SITE_URL || 'https://develop.super-league.pages.dev').replace(/\/+$/, '');
if (!local) {
  const issues = verifySite(site);
  if (issues.length) throw new Error(issues.join('; '));
}
const access = local ? {} : accessHeaders();

// The service token is sent only to the staging site, from here. The browser gets the site's own Access cookie, scoped to
// that host, so neither the token nor the cookie reaches a third-party host such as fonts or analytics.
let accessCookie = '';
if (!local) {
  const response = await fetch(`${site}/`, { headers: access, redirect: 'manual' });
  accessCookie = (response.headers.getSetCookie?.() ?? []).map((c) => /^CF_Authorization=([^;]+)/.exec(c)?.[1]).find(Boolean) ?? '';
  if (!accessCookie) throw new Error(`Cloudflare Access gave no session cookie (status ${response.status}); check the service token`);
}

const PAGES = ['fixtures', 'standings', 'teams', 'news', 'rules'];
const OLD = [['/matches', 'fixtures'], ['/teams', 'teams'], ['/vault', 'news'], ['/rules', 'rules'], ['/standings', 'standings']];
const evidence = { target, site, commit: null, checked: [], redirects: [], header: [] };

async function listDivisions() {
  const response = await fetch(`${site}/api/divisions`, { headers: access }).catch(() => null);
  const body = response?.ok ? await response.json().catch(() => null) : null;
  const list = (body?.data ?? body)?.filter?.((d) => d.slug);
  return list?.length ? list.map((d) => ({ slug: d.slug, season: d.current_season ?? d.season ?? '2026' }))
    : [{ slug: 'harbor-league', season: '2026' }, { slug: 'ridge-cup', season: '2026' }, { slug: 'summit-trophy', season: '2026' }];
}

// The Worker allows 60 reads a minute per device (address and user agent). Each group of pages below is its own
// device, like separate visitors, so the walkthrough never meets the limit that real visitors cannot reach.
let devices = 0;
async function device(browser, viewport) {
  devices += 1;
  const probe = await browser.newContext();
  const base = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${base} sl-walkthrough-${devices}` });
  if (!local) await context.addCookies([{ name: 'CF_Authorization', value: accessCookie, url: site, httpOnly: true, secure: true }]);
  return { context, page: await context.newPage() };
}

async function visit(page, path, label) {
  // Leaving the previous page aborts its requests, which WebKit reports as errors; settle that on a blank page first so
  // only this page's own requests are judged.
  await page.goto('about:blank');
  const problems = [];
  const onConsole = (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); };
  // A request the page itself abandoned (leaving the page, pausing the video) is not a failure.
  const onFail = (r) => { if (!/abort|cancel/i.test(r.failure()?.errorText ?? '')) problems.push(`request failed: ${r.url()} ${r.failure()?.errorText}`); };
  const onResponse = (r) => { if (r.status() >= 400 && r.url().startsWith(site) && !/\/api\/dev\//.test(r.url())) problems.push(`${r.status()} ${r.url()}`); };
  page.on('console', onConsole); page.on('requestfailed', onFail); page.on('response', onResponse);
  await page.goto(`${site}${path}`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  page.off('console', onConsole); page.off('requestfailed', onFail); page.off('response', onResponse);
  assert.equal(new URL(page.url()).pathname, path, `${label}: ${path} stayed at its address`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, `${label}: ${path} scrolls sideways`);
  // Third-party fonts and Cloudflare's analytics beacon are not this site's pages.
  assert.deepEqual(problems.filter((p) => !/favicon|ResizeObserver|Failed to load resource|fonts\.g|cloudflareinsights/.test(p)), [], `${label}: ${path}`);
}

const list = await listDivisions();
const first = list[0];
const other = list[1];
for (const engine of ['chromium', 'webkit']) {
  const browser = await playwright[engine].launch();
  for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1280, height: 800 }]]) {
    const label = `${engine}/${name}`;

    for (const { slug, season } of list) {
      const { context, page } = await device(browser, viewport);
      await visit(page, `/${slug}/${season}`, label);
      for (const section of PAGES) {
        await visit(page, `/${slug}/${season}/${section}`, label);
        // A section a season has switched off says so; it is never a blank page or a 404.
        await page.waitForFunction(() => (document.querySelector('main')?.innerText ?? '').trim().length > 0, null, { timeout: 20000 })
          .catch(() => assert.fail(`${label}: /${slug}/${season}/${section} is blank`));
        evidence.checked.push(`${label} /${slug}/${season}/${section}`);
      }
      await context.close();
    }

    {
      // A club is a path segment: opening one changes the address, back returns to the clubs, and the link opens again.
      const { context, page } = await device(browser, viewport);
      await page.goto(`${site}/${first.slug}/${first.season}/teams`, { waitUntil: 'load' });
      const button = page.locator('main ul button').first();
      await button.waitFor();
      await button.click();
      await page.waitForURL(new RegExp(`/${first.slug}/${first.season}/teams/[^/]+$`));
      const clubPath = new URL(page.url()).pathname;
      await page.locator('main h1').first().waitFor();
      await page.goBack();
      await page.waitForURL(`**/${first.slug}/${first.season}/teams`);
      await page.goto(`${site}${clubPath}`, { waitUntil: 'load' });
      await page.locator('main h1').first().waitFor();
      evidence.checked.push(`${label} club ${clubPath}`);
      await context.close();
    }

    {
      // The old addresses lead to the canonical ones.
      const { context, page } = await device(browser, viewport);
      await page.goto(`${site}/${first.slug}`, { waitUntil: 'load' });
      await page.waitForURL(`**/${first.slug}/${first.season}`);
      evidence.redirects.push(`${label} /${first.slug} -> ${new URL(page.url()).pathname}`);
      for (const [from, section] of OLD) {
        await page.goto(`${site}${from}?division=${first.slug}&season=${first.season}`, { waitUntil: 'load' });
        await page.waitForURL(`**/${first.slug}/${first.season}/${section}`);
        evidence.redirects.push(`${label} ${from}?division=… -> ${new URL(page.url()).pathname}`);
      }
      await page.goto(`${site}/?division=${first.slug}&season=${first.season}`, { waitUntil: 'load' });
      await page.waitForURL(`**/${first.slug}/${first.season}`);
      evidence.redirects.push(`${label} /?division=… -> ${new URL(page.url()).pathname}`);
      // The header's division links name a season and keep the page.
      if (other) {
        await page.goto(`${site}/${first.slug}/${first.season}/fixtures`, { waitUntil: 'load' });
        await page.locator('header nav[aria-label="Divisions"] a').nth(1).waitFor();
        await page.waitForTimeout(800);
        const hrefs = await page.locator('header nav[aria-label="Divisions"] a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
        assert.ok(hrefs.includes(`/${other.slug}/${other.season}/fixtures`), `${label}: header links ${JSON.stringify(hrefs)}`);
        evidence.header.push(`${label} header -> /${other.slug}/${other.season}/fixtures`);
      }
      await context.close();
    }
  }
  await browser.close();
}
const health = await fetch(`${site}/api/health`, { headers: access }).then((r) => r.json()).catch(() => null);
evidence.commit = health?.commit ?? null;
console.log(JSON.stringify(evidence, null, 2));
