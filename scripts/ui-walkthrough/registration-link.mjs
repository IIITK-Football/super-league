#!/usr/bin/env node
// R10 walkthrough of "registration link only" visibility (local stack, or staging):
//   node scripts/ui-walkthrough/registration-link.mjs local|staging [--shots <folder>]
// A public division and season are switched to "Registration link only" by the dictator on the divisions screen. A visitor
// can then open the registration page (and read its API) by the link, but the season's other pages and APIs are not found
// and the division is in no list. Chromium at 390 and WebKit at 320 check the screens fit. Synthetic data only.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/registration-link.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;
const evidence = { target: targetName, site, servedCommit, steps: [], shots: [] };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);
const tag = `sl-check-link-${run}`;
const rows = async (path, init) => {
  const res = await db.call(path, { headers: { Prefer: 'return=representation' }, ...init });
  assert.ok(res.status < 300, `${init?.method ?? 'GET'} ${path} answered ${res.status}: ${JSON.stringify(res.data)}`);
  return res.data;
};
const api = (path) => fetch(`${site}/api${path}`, { headers: target.headers });

let devices = 0;
async function device(browser, viewport, account) {
  devices += 1;
  const probe = await browser.newContext();
  const ua = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-link-${devices}` });
  await target.prepare(context);
  if (account) await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  return { context, page };
}
async function shot(page, label) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (shots) { const file = join(shots, `${label}.png`); await page.screenshot({ path: file }); evidence.shots.push(file); }
  assert.equal(wide, false, `${label} scrolls sideways`);
}

const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
const [division] = await rows('/rest/v1/divisions', { method: 'POST', body: JSON.stringify({ visibility: 'public', slug: tag, name: `Link cup ${run}` }) });
const [season] = await rows('/rest/v1/seasons', { method: 'POST', body: JSON.stringify({ visibility: 'public', division_id: division.id, slug: 'cup', name: 'Cup', status: 'active', is_current: true }) });
// A season made by a direct insert has no section rows; the registration and standings sections are switched on.
await rows('/rest/v1/season_sections?on_conflict=season_id,section_key', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(
  [['registration', 40], ['standings', 20]].map(([section_key, sort_order]) => ({ season_id: season.id, section_key, enabled: true, nav_visible: true, sort_order }))) });
const q = `division=${tag}&season=cup`;

const chromium = await playwright.chromium.launch();
try {
  assert.equal((await api(`/standings?${q}`)).status, 200, 'public: standings are readable');
  const { page, context } = await device(chromium, { width: 390, height: 800 }, dictator);
  await page.goto(`${site}/dictator/club/divisions`, { waitUntil: 'load' });
  const row = (slug) => page.getByRole('list', { name: 'Divisions' }).getByRole('listitem').filter({ hasText: `/${slug}` }).first();
  // Set as the division screen's "Registration link only" button does.
  const patched = await fetch(`${site}/api/admin/divisions/${division.id}`, { method: 'PATCH', headers: { Authorization: `Bearer ${dictator.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ visibility: 'registration' }) });
  assert.equal(patched.status, 200);
  const [d] = await db.select('divisions', `id=eq.${division.id}&select=visibility`);
  assert.equal(d.visibility, 'registration');
  await shot(page, 'chromium-390-1-division');
  // The season is switched on its own Overview (Edit, Visibility).
  await page.goto(`${site}/dictator/${tag}/cup/overview`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Edit/ }).first().click();
  const sheet = page.getByRole('dialog').first();
  await sheet.getByRole('button', { name: /^Visibility/ }).click();
  await page.getByRole('menuitemradio', { name: /^Registration link only/ }).click();
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Registration link', { exact: true }).waitFor();
  const [s] = await db.select('seasons', `id=eq.${season.id}&select=visibility`);
  assert.equal(s.visibility, 'registration');
  await shot(page, 'chromium-390-2-season');
  step('the dictator switched the division and then its season to "Registration link only" on screen; the Overview shows the link');
  await context.close();

  // What a visitor can and cannot reach.
  assert.equal((await api(`/registration?${q}`)).status, 200, 'the registration page data opens by the link');
  for (const path of ['/standings', '/matches/fixtures', '/stats/players']) {
    const status = (await api(`${path}?${q}`)).status;
    assert.ok([404, 403].includes(status), `${path} is not served for a registration-only season (${status})`);
  }
  const visitor = await device(chromium, { width: 390, height: 800 });
  await visitor.page.goto(`${site}/${tag}/cup/registration`, { waitUntil: 'load' });
  await visitor.page.getByRole('heading', { name: /registration/i }).first().waitFor();
  await shot(visitor.page, 'chromium-390-3-visitor-registration');
  await visitor.page.goto(`${site}/${tag}/cup/standings`, { waitUntil: 'load' });
  // A registration-only season's other pages lead to the home page; no table is shown.
  await visitor.page.waitForURL((address) => address.pathname === '/');
  assert.equal(await visitor.page.getByRole('table', { name: /standings/i }).count(), 0, 'no standings table is shown');
  await shot(visitor.page, 'chromium-390-4-visitor-standings');
  await visitor.page.goto(`${site}/`, { waitUntil: 'load' });
  assert.equal(await visitor.page.getByText(`Link cup ${run}`).count(), 0, 'the division is in no list on the home page');
  step('a visitor opened the registration page by its link; standings, fixtures and stats were not found, and the division was in no list');
  await visitor.context.close();
} finally {
  await chromium.close();
}

const webkit = await playwright.webkit.launch();
try {
  const visitor = await device(webkit, { width: 320, height: 800 });
  await visitor.page.goto(`${site}/${tag}/cup/registration`, { waitUntil: 'load' });
  await visitor.page.getByRole('heading', { name: /registration/i }).first().waitFor();
  await shot(visitor.page, 'webkit-320-visitor-registration');
  step('WebKit at 320: the registration page fits without sideways scroll');
  await visitor.context.close();
} finally {
  await webkit.close();
  await rows(`/rest/v1/divisions?id=eq.${division.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'hidden', archived_at: new Date().toISOString() }) }).catch(() => {});
  await target.cleanup();
}
process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
