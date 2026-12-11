#!/usr/bin/env node
// R10 walkthrough of the division prediction game in real browsers against the LOCAL stack of this checkout:
//   SL_STREAM=b node scripts/ui-walkthrough/fantasy.mjs local|staging [--shots <folder>]
// For each of Chromium at 390 px and WebKit at 320 px, a throwaway division with one upcoming match is set up. On screen
// the dictator changes the game to results only and its points; a fan predicts a draw and then changes it to a home win;
// the dictator switches the game off (after a confirmation) and the fan still opens the standings and the saved pick,
// with nothing left to predict. The database is checked after each step, and a started match refuses a late pick.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/fantasy.mjs local|staging [--shots <folder>]');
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
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-fantasy-${devices}` });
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

for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const label = `${engine}-${width}`;
  const tag = `sl-check-fantasy-${run}-${engine}`;
  const viewport = { width, height: 800 };
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const fan = await db.account(`${tag}-fan@iiitkottayam.ac.in`);
  await rows(`/rest/v1/user_profiles?id=eq.${fan.id}`, { method: 'PATCH', body: JSON.stringify({ nickname: `Fan ` }) });
  const [division] = await rows('/rest/v1/divisions', { method: 'POST', body: JSON.stringify({ visibility: 'public', slug: tag, name: `Predict ${engine}` }) });
  const [season] = await rows('/rest/v1/seasons', { method: 'POST', body: JSON.stringify({ visibility: 'public', division_id: division.id, slug: 'cup', name: 'Cup', status: 'active', is_current: true }) });
  await rows('/rest/v1/season_sections?on_conflict=season_id,section_key', { method: 'POST', headers: { Prefer: 'return=representation,resolution=merge-duplicates' },
    body: JSON.stringify(['fantasy', 'fixtures'].map((key, i) => ({ season_id: season.id, section_key: key, enabled: true, nav_visible: true, sort_order: i }))) });
  const teams = await rows('/rest/v1/teams', { method: 'POST', body: JSON.stringify(['Ash', 'Birch'].map((n) => ({ name: `${n} ${engine} ${run}`, short_name: n.slice(0, 3).toUpperCase() }))) });
  teams.sort((x, y) => x.name.localeCompare(y.name));
  await rows('/rest/v1/team_entries', { method: 'POST', body: JSON.stringify(teams.map((t) => ({ team_id: t.id, season_id: season.id }))) });
  const [match] = await rows('/rest/v1/matches', { method: 'POST', body: JSON.stringify([{ home_team_id: teams[0].id, away_team_id: teams[1].id, season_id: season.id, status: 'scheduled', date: new Date(Date.now() + 7 * 86400000).toISOString() }]) });
  const sectionOf = async () => (await db.select('season_sections', `season_id=eq.${season.id}&section_key=eq.fantasy&select=enabled,nav_visible,settings`))[0];
  const picks = () => db.select('predictions', `match_id=eq.${match.id}&select=predicted_outcome,predicted_home_score,user_id`);

  const browser = await playwright[engine].launch();
  try {
    const boss = await device(browser, viewport, dictator);
    await boss.page.goto(`${site}/dictator/${tag}/cup/fantasy`, { waitUntil: 'load' });
    await boss.page.getByText('Prediction game').first().waitFor();
    await shot(boss.page, `${label}-1-settings`);
    await boss.page.getByRole('button', { name: 'Edit', exact: true }).click();
    const panel = boss.page.getByRole('dialog', { name: 'Prediction game' });
    await panel.getByText('Predict the score').click();
    await panel.getByRole('textbox', { name: 'Right result' }).fill('150');
    await shot(boss.page, `${label}-2-editing`);
    await panel.getByRole('button', { name: 'Save' }).click();
    await boss.page.getByText('Fantasy settings saved.').waitFor();
    const saved = await sectionOf();
    assert.equal(saved.settings.scoreline_enabled, false);
    assert.equal(saved.settings.outcome_points, 150);
    step(`${label}: the dictator made the game results only and set the points on screen`);

    const f = await device(browser, viewport, fan);
    await f.page.goto(`${site}/${tag}/cup/fantasy`, { waitUntil: 'load' });
    await f.page.getByRole('button', { name: /Ash.*Birch/ }).click();
    await f.page.getByRole('radio', { name: 'Draw' }).click();
    await shot(f.page, `${label}-3-results-only`);
    await f.page.getByRole('button', { name: 'Lock in prediction' }).click();
    await f.page.getByText(/Prediction locked in/).waitFor();
    assert.deepEqual((await picks()).map((p) => [p.predicted_outcome, p.predicted_home_score, p.user_id]), [['draw', null, fan.id]]);
    await f.page.reload({ waitUntil: 'load' });
    await f.page.getByRole('button', { name: /Ash.*Birch/ }).click();
    await f.page.getByRole('button', { name: 'Change prediction' }).click();
    await f.page.getByRole('radio', { name: 'Draw' }).waitFor();
    await f.page.getByRole('radio', { name: 'Home win' }).click();
    await f.page.getByRole('button', { name: 'Save change' }).click();
    await f.page.getByText(/Prediction locked in/).waitFor();
    assert.deepEqual((await picks()).map((p) => p.predicted_outcome), ['home']);
    step(`${label}: the fan predicted a draw, then changed it to a home win before kick-off`);

    // The match starts: a late change is refused by the database.
    await rows(`/rest/v1/matches?id=eq.${match.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'live' }) });
    const late = await fetch(`${site}/api/predictions/${match.id}`, { method: 'POST', headers: { ...target.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${fan.token}` }, body: JSON.stringify({ predicted_outcome: 'away' }) });
    assert.equal(late.status, 409);
    assert.deepEqual((await picks()).map((p) => p.predicted_outcome), ['home']);
    await rows(`/rest/v1/matches?id=eq.${match.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'scheduled' }) });
    step(`${label}: once the match was live a late change was refused and the pick stayed`);

    // Switched off: confirmation first; saved picks and standings stay open, nothing to predict.
    await boss.page.reload({ waitUntil: 'load' });
    await boss.page.getByRole('button', { name: 'Edit', exact: true }).click();
    await boss.page.getByRole('dialog', { name: 'Prediction game' }).getByText('Predictions are on').click();
    await boss.page.getByRole('dialog', { name: 'Prediction game' }).getByRole('button', { name: 'Save' }).click();
    await shot(boss.page, `${label}-4-confirm-off`);
    await boss.page.getByRole('button', { name: 'Switch off' }).click();
    await boss.page.getByText('Fantasy settings saved.').waitFor();
    const off = await sectionOf();
    assert.deepEqual([off.enabled, off.nav_visible], [false, false]);
    await f.page.goto(`${site}/${tag}/cup/fantasy`, { waitUntil: 'load' });
    await f.page.getByText(/switched off for this season/).waitFor();
    assert.equal(await f.page.getByRole('region', { name: 'Predict' }).count(), 0);
    await shot(f.page, `${label}-5-read-only`);
    assert.deepEqual(boss.seen.concat(f.seen), [], `${label}: page problems`);
    step(`${label}: the dictator switched the game off after a confirmation; the fan still opens the page, with nothing to predict`);
    await boss.context.close(); await f.context.close();
  } finally {
    await browser.close();
    await rows(`/rest/v1/divisions?id=eq.${division.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'hidden', archived_at: new Date().toISOString() }) }).catch(() => {});
  }
}
await target.cleanup();
process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
