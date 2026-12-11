#!/usr/bin/env node
// R10 walkthrough of match sharing in real browsers against the LOCAL stack of this checkout:
//   SL_STREAM=b node scripts/ui-walkthrough/share.mjs local|staging [--shots <folder>]
// For each of Chromium at 390 px and WebKit at 320 px, a throwaway division with a live and an upcoming match is set up. A
// visitor opens its share link and lands on the live match; the dictator pins the upcoming match, words the preview
// and uploads a picture on screen; the same link then lands on the pinned match and the public target (which the
// preview is built from) carries the saved text. With no match at all the link opens the fixtures. The database is
// checked after each step.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/share.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db } = target;
const evidence = { target: targetName, site, servedCommit: target.servedCommit, steps: [], shots: [] };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);

const rows = async (path, init) => {
  const res = await db.call(path, { headers: { Prefer: 'return=representation' }, ...init });
  assert.ok(res.status < 300, `${init?.method ?? 'GET'} ${path} answered ${res.status}: ${JSON.stringify(res.data)}`);
  return res.data;
};

let devices = 0;
async function device(browser, viewport, account) {
  devices += 1;
  const probe = await browser.newContext();
  const ua = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-share-${devices}` });
  await target.prepare(context);
  if (account) await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const seen = [];
  page.on('pageerror', (e) => seen.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500 && r.url().startsWith(site)) seen.push(`${r.status()} ${r.url()}`); });
  return { context, page, seen };
}

async function shot(page, label) {
  const wide = await page.evaluate(() => (document.documentElement.scrollWidth <= window.innerWidth + 1 ? null
    : [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1)
      .slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)}`)));
  if (shots) { const file = join(shots, `${label}.png`); await page.screenshot({ path: file }); evidence.shots.push(file); }
  assert.equal(wide, null, `${label} scrolls sideways: ${JSON.stringify(wide)}`);
}


const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const label = `${engine}-${width}`;
  const tag = `sl-check-share-${run}-${engine}`;
  const viewport = { width, height: 800 };
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const [division] = await rows('/rest/v1/divisions', { method: 'POST', body: JSON.stringify({ visibility: 'public', slug: tag, name: `Share ${engine}` }) });
  const [season] = await rows('/rest/v1/seasons', { method: 'POST', body: JSON.stringify({ visibility: 'public', division_id: division.id, slug: 'cup', name: 'Cup', status: 'active', is_current: true }) });
  await rows('/rest/v1/season_sections?on_conflict=season_id,section_key', { method: 'POST', headers: { Prefer: 'return=representation,resolution=merge-duplicates' },
    body: JSON.stringify(['fixtures'].map((key, i) => ({ season_id: season.id, section_key: key, enabled: true, nav_visible: true, sort_order: i }))) });
  const teams = await rows('/rest/v1/teams', { method: 'POST', body: JSON.stringify(['Ash', 'Birch'].map((n) => ({ name: `${n} ${engine} ${run}`, short_name: n.slice(0, 3).toUpperCase() }))) });
  teams.sort((x, y) => x.name.localeCompare(y.name));
  await rows('/rest/v1/team_entries', { method: 'POST', body: JSON.stringify(teams.map((t) => ({ team_id: t.id, season_id: season.id }))) });
  const targetOf = async () => (await (await fetch(`${site}/api/share/target?division=${tag}&season=cup`, { headers: { ...target.headers, 'User-Agent': `sl-share-api-${run}-${engine}-${Math.random()}` } })).json()).data;

  const browser = await playwright[engine].launch();
  try {
    const visitor = await device(browser, viewport);
    // 1. No match yet: the link opens the fixtures.
    await visitor.page.goto(`${site}/go/${tag}/cup`, { waitUntil: 'load' });
    await visitor.page.waitForURL(`**/${tag}/cup/fixtures`);
    step(`${label}: with no match the share link opened the fixtures`);

    // 2. A live and an upcoming match: the link opens the live one.
    const [live, later] = await rows('/rest/v1/matches', { method: 'POST', body: JSON.stringify([
      { home_team_id: teams[0].id, away_team_id: teams[1].id, season_id: season.id, status: 'live', date: new Date(Date.now() - 600000).toISOString() },
      { home_team_id: teams[1].id, away_team_id: teams[0].id, season_id: season.id, status: 'scheduled', date: new Date(Date.now() + 86400000).toISOString() },
    ]) });
    await visitor.page.goto(`${site}/go/${tag}/cup`, { waitUntil: 'load' });
    await visitor.page.waitForURL(`**/matches/${live.id}`);
    await visitor.page.getByRole('button', { name: 'Share', exact: true }).waitFor().catch(async (e) => {
      if (shots) await visitor.page.screenshot({ path: join(shots, `${label}-stuck-live-match.png`), fullPage: true });
      console.error('page text:', (await visitor.page.locator('main').innerText()).slice(0, 300));
      throw e;
    });
    await shot(visitor.page, `${label}-1-live-match`);
    step(`${label}: the link opened the live match, with a Share button`);

    // 3. The dictator pins the upcoming match, words the preview and uploads a picture.
    const boss = await device(browser, viewport, dictator);
    await boss.page.goto(`${site}/dictator/${tag}/cup/share`, { waitUntil: 'load' });
    await boss.page.getByText('Opens now').waitFor();
    await shot(boss.page, `${label}-2-share-page`);
    await boss.page.getByRole('button', { name: 'Edit', exact: true }).click();
    const panel = boss.page.getByRole('dialog', { name: /Share text/ });
    await panel.getByLabel('Title').fill('Derby day');
    await panel.getByLabel('Message people send').fill('Come and watch the derby');
    await panel.getByRole('button', { name: /^Match to share/ }).click();
    await boss.page.getByRole('menuitemradio', { name: new RegExp(`^Birch ${engine}`) }).click();
    await panel.getByLabel('Choose a picture').setInputFiles({ name: 'share.png', mimeType: 'image/png', buffer: PNG });
    await panel.getByRole('img', { name: 'Share preview' }).waitFor();
    await shot(boss.page, `${label}-3-editing`);
    await panel.getByRole('button', { name: 'Save' }).click();
    await boss.page.getByText('Share settings saved.').waitFor();
    const [saved] = await db.select('share_content', `season_id=eq.${season.id}&kind=eq.division&select=title,message,pinned_match_id,image_url`);
    assert.equal(saved.title, 'Derby day');
    assert.equal(saved.pinned_match_id, later.id);
    assert.match(saved.image_url, /^https?:\/\/.+share\//);
    step(`${label}: the dictator pinned the upcoming match and saved the title, message and picture on screen`);

    // 4. The same link now lands on the pinned match, and the target the preview reads carries the saved text.
    const answer = await targetOf();
    assert.deepEqual([answer.match.id, answer.title, answer.message, answer.image_url], [later.id, 'Derby day', 'Come and watch the derby', saved.image_url]);
    await visitor.page.goto(`${site}/go/${tag}/cup`, { waitUntil: 'load' });
    await visitor.page.waitForURL(`**/matches/${later.id}`);
    await shot(visitor.page, `${label}-4-pinned-match`);
    assert.deepEqual(boss.seen.concat(visitor.seen).filter((e) => !/access control checks/.test(e)), [], `${label}: page problems`);
    step(`${label}: the link landed on the pinned match and its preview content agrees (title, message, picture)`);
    await boss.context.close(); await visitor.context.close();
  } finally {
    await browser.close();
    await rows(`/rest/v1/divisions?id=eq.${division.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'hidden', archived_at: new Date().toISOString() }) }).catch(() => {});
  }
}
await target.cleanup();
process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
