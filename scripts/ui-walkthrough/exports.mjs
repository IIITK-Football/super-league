#!/usr/bin/env node
// R10 walkthrough of a season's exports and integrity report in real browsers against the LOCAL stack that is running
// (web and Worker of the stream, local Supabase):
//   [SL_STREAM=c] node scripts/ui-walkthrough/exports.mjs local|staging [--shots <folder>]
// For each of Chromium at 390 px and WebKit at 320 px, a throwaway division and season get two confirmed applicants. The
// dictator opens Registration, sees the Exports part count the rows, filters to Confirmed, downloads the spreadsheet,
// and the file's rows equal the database's; the checks list the two confirmed players who have no team and open the
// records. A normal account is refused every export, and the history holds the downloads. Prints one JSON document.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registrationCard, walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/exports.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;
const evidence = { target: targetName, site, servedCommit, steps: [], shots: [], database: {} };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);

async function worker(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { ...target.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, json: await response.json().catch(() => null), text: null };
}
const ok = async (...args) => { const r = await worker(...args); assert.ok(r.status < 300, `${args[0]} answered ${r.status}: ${r.json?.message}`); return r.json.data; };

let devices = 0;
async function device(browser, viewport, account) {
  devices += 1;
  const probe = await browser.newContext();
  const ua = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-exports-${devices}`, acceptDownloads: true });
  await target.prepare(context);
  await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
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
  if (shots) {
    const file = join(shots, `${label}.png`);
    await page.screenshot({ path: file });
    evidence.shots.push(file);
  }
  assert.equal(wide, null, `${label} scrolls sideways: ${JSON.stringify(wide)}`);
}

for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const label = `${engine}-${width}`;
  const tag = `sl-check-exp-${run}-${engine}`;
  const viewport = { width, height: 800 };
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const rpc = async (name, args, token = dictator.token) => {
    const res = await db.as(token)(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
    assert.ok(res.status < 300, `${name} answered ${res.status}: ${JSON.stringify(res.data)}`);
    return res.data;
  };
  const division = await rpc('create_division', { p_fields: { slug: tag, name: `Exports ${engine}` } });
  await rpc('update_division', { p_division: division, p_fields: { visibility: 'public' } });
  const season = await rpc('create_season', { p_division: division, p_slug: '2030', p_name: '2030', p_starts_on: null, p_ends_on: null, p_format: 'league' });
  await rpc('update_season', { p_season: season, p_fields: { visibility: 'public', status: 'registration' } });
  await rpc('set_current_season', { p_season: season }).catch(() => db.call(`/rest/v1/seasons?id=eq.${season}`, { method: 'PATCH', body: JSON.stringify({ is_current: true }) }));
  await db.call(`/rest/v1/season_sections?season_id=eq.${season}&section_key=eq.registration`, { method: 'PATCH', body: JSON.stringify({ enabled: true, nav_visible: true }) });
  const base = `/admin/seasons/${season}/registration`;
  const config = await ok(base, dictator.token);
  await ok(`${base}/form/draft`, dictator.token, 'PUT', { fields: { ...config.defaults.fields, hostel: { ...config.defaults.fields.hostel, mode: 'optional' } }, questions: [] });
  await ok(`${base}/form/publish`, dictator.token, 'POST');
  await ok(`${base}/settings`, dictator.token, 'PUT', {
    opens_at: new Date(Date.now() - 2 * 86400000).toISOString(), closes_at: new Date(Date.now() + 86400000).toISOString(), squad_min: 2, squad_max: 4,
  });
  const people = {};
  for (const [n, who] of ['ada', 'bea'].entries()) {
    people[who] = await db.account(`${tag}-${who}@iiitkottayam.ac.in`);
    const done = await rpc('submit_registration', {
      p_season: season, p_identity: { legal_name: `${who[0].toUpperCase()}${who.slice(1)} ${engine}`, roll_number: `2030${run}${engine[0]}${n}` },
      p_answers: { phone: '9876543210', foot: 'left', positions: ['CM'], jersey: 10 + n }, p_rules_version: null,
      p_card: await registrationCard(target, people[who].token, tag),
    }, people[who].token);
    assert.equal(done.status, 'confirmed');
  }
  const normal = await db.account(`${tag}-normal@iiitkottayam.ac.in`);
  step(`${label}: a public season with two confirmed applicants and no teams`);

  const browser = await playwright[engine].launch();
  try {
    const { page, context, seen } = await device(browser, viewport, dictator);
    await page.goto(`${site}/dictator/${tag}/2030/registration`, { waitUntil: 'load' });
    const part = page.getByRole('region', { name: 'Exports' });
    await part.waitFor();
    await part.scrollIntoViewIfNeeded();
    await part.getByText(/rows match/).waitFor();
    assert.match(await part.getByText(/rows match/).innerText(), /^2 rows match/);
    await shot(page, `${label}-1-exports`);
    // Filter to confirmed and download; the file equals the database.
    await part.getByRole('button', { name: /Who to export/ }).click();
    await page.getByRole('menuitemradio', { name: 'Confirmed', exact: true }).click();
    await part.getByText(/rows match/).waitFor();
    const [download] = await Promise.all([page.waitForEvent('download'), part.getByRole('button', { name: /Download/ }).click()]);
    const csv = readFileSync(await download.path(), 'utf8');
    const lines = csv.split('\r\n').filter(Boolean);
    const confirmed = await db.select('player_applications', `season_id=eq.${season}&status=eq.confirmed&select=id`);
    assert.equal(lines.length - 1, confirmed.length, 'the file has one row per confirmed registration');
    assert.ok(lines[0].startsWith('Name,Legal name,Roll number'));
    assert.ok(csv.includes('9876543210'), 'the dictator\'s file holds the private answers');
    await part.getByText(/Downloaded 2 rows/).waitFor();
    await shot(page, `${label}-2-downloaded`);
    // The checks: two confirmed players without a team, opening the records.
    await part.getByRole('button', { name: 'Confirmed but not on a team: 2' }).click();
    const panel = page.getByRole('dialog');
    await panel.getByText(`Ada ${engine}`).waitFor();
    await shot(page, `${label}-3-finding`);
    assert.deepEqual(seen, [], `${label}: exports page problems`);
    await context.close();
    step(`${label}: the dictator saw 2 rows, downloaded the confirmed export (${lines.length - 1} rows = database), and opened the checks`);

    // Denied: a normal account gets nothing, and the history holds the download.
    for (const path of [`/admin/seasons/${season}/exports`, `/admin/seasons/${season}/exports/registrations?format=csv`]) {
      const refused = await worker(path, normal.token);
      assert.equal(refused.status, 403, `${path} is refused to a normal account`);
    }
    const history = await db.select('audit_log', `table_name=eq.season_exports&record_id=eq.${season}&select=actor_id,changes`);
    assert.equal(history.length, 1);
    assert.equal(history[0].actor_id, dictator.id);
    assert.equal(history[0].changes.rows, confirmed.length);
    evidence.database[label] = { exportedRows: history[0].changes.rows, audited: history.length, normalAccount: 'refused' };
    step(`${label}: a normal account is refused; the history records the dictator's export`);
  } finally {
    await browser.close();
    await rpc('update_division', { p_division: division, p_fields: { visibility: 'hidden' } }).catch(() => {});
    await rpc('update_division', { p_division: division, p_fields: { archived: true } }).catch(() => {});
  }
}

await target.cleanup();
process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
