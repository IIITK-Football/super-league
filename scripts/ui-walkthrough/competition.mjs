#!/usr/bin/env node
// R10 walkthrough of stages and brackets in real browsers against the LOCAL stack that is already running (web on :5173
// and the Worker on :8787 from this checkout; local Supabase on :54322):
//   [SL_WALKTHROUGH_PORT=5173] node scripts/ui-walkthrough/competition.mjs local [--shots <folder>]
// For each of Chromium at 390 px and WebKit at 320 px, a throwaway division and season with four teams and two
// semi-finals are set up. On screen the dictator makes the season a knockout (the stage editor's Format bar), adds the
// final as a slot fed by the two semi-final winners (through the menus), and assigns the first semi-final to its slot.
// The semi-finals are played (one level and decided on penalties); the dictator fills the next round and a visitor sees
// the final in the public bracket. Then the final gets play, a semi-final is corrected so another team should be in it,
// and the dictator reviews the conflict and keeps the played final. The database is checked after each step.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localProblems, serverApi } from '../parity/lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
if (process.argv[2] !== 'local') throw new Error('usage: node scripts/ui-walkthrough/competition.mjs local [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const port = Number(process.env.SL_WALKTHROUGH_PORT ?? 5173);
const site = `http://127.0.0.1:${port}`;
const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: root, encoding: 'utf8' });
if (status.status !== 0) throw new Error('Local Supabase must be running.');
const keys = JSON.parse(status.stdout.slice(status.stdout.indexOf('{')));
const problems = localProblems(keys, readFileSync(join(root, 'api/.dev.vars'), 'utf8'));
if (problems.length) throw new Error(problems.join('; '));
const db = serverApi({ url: keys.API_URL, secretKey: keys.SECRET_KEY, publishableKey: keys.PUBLISHABLE_KEY });
const servedCommit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();

const evidence = { site, servedCommit, steps: [], shots: [], database: {} };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);

async function worker(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const json = await response.json();
  assert.ok(response.ok, `${method} ${path} answered ${response.status}: ${json.message}`);
  return json.data;
}
const rows = async (path, init) => {
  const res = await db.call(path, { headers: { Prefer: 'return=representation' }, ...init });
  assert.ok(res.status < 300, `${init?.method ?? 'GET'} ${path} answered ${res.status}: ${JSON.stringify(res.data)}`);
  return res.data;
};

// Each browser is its own device to the Worker's read limit (keyed by address and user agent), as real phones are.
let devices = 0;
async function device(browser, viewport, account) {
  devices += 1;
  const probe = await browser.newContext();
  const ua = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-competition-${devices}` });
  if (account) await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), ['sb-127-auth-token', account.session]);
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

// A drop-down menu: open it by its label, then pick the item whose name starts with `item`.
async function choose(scope, page, label, item) {
  await scope.getByRole('button', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('menuitemradio', { name: new RegExp(`^${item}`) }).click();
}

const goals = async (match, team, n) => {
  for (let i = 0; i < n; i += 1) await rows('/rest/v1/match_events', { method: 'POST', body: JSON.stringify({ match_id: match, team_id: team, kind: 'goal', source: 'migration' }) });
};

for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const label = `${engine}-${width}`;
  const tag = `sl-check-cup-${run}-${engine}`;
  const viewport = { width, height: 800 };
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const [division] = await rows('/rest/v1/divisions', { method: 'POST', body: JSON.stringify({ visibility: 'public', slug: tag, name: `Cup ${engine}` }) });
  const [season] = await rows('/rest/v1/seasons', { method: 'POST', body: JSON.stringify({ visibility: 'public', division_id: division.id, slug: 'cup', name: 'Cup', status: 'active', is_current: true }) });
  await rows(`/rest/v1/season_sections?season_id=eq.${season.id}&section_key=eq.standings`, { method: 'PATCH', body: JSON.stringify({ enabled: true, nav_visible: true }) });
  const teams = await rows('/rest/v1/teams', { method: 'POST', body: JSON.stringify(['Ash', 'Birch', 'Cedar', 'Darrow'].map((n) => ({ name: `${n} ${engine}`, short_name: n.slice(0, 3).toUpperCase() }))) });
  teams.sort((x, y) => x.name.localeCompare(y.name));
  const [a, b, c, d] = teams.map((t) => t.id);
  await rows('/rest/v1/team_entries', { method: 'POST', body: JSON.stringify(teams.map((t) => ({ team_id: t.id, season_id: season.id }))) });
  const [sf1, sf2] = await rows('/rest/v1/matches', { method: 'POST', body: JSON.stringify([
    { home_team_id: a, away_team_id: b, season_id: season.id, status: 'scheduled', date: '2026-12-20T10:00:00Z' },
    { home_team_id: c, away_team_id: d, season_id: season.id, status: 'scheduled', date: '2026-12-20T12:00:00Z' },
  ]) });
  const base = `/admin/seasons/${season.id}/competition`;
  const page0 = `/dictator/${tag}/cup/competition`;
  step(`${label}: a season with four teams and two semi-finals`);

  const browser = await playwright[engine].launch();
  try {
    const { page, context, seen } = await device(browser, viewport, dictator);
    // 1. The dictator makes the season a knockout with the stage editor.
    await page.goto(`${site}${page0}`, { waitUntil: 'load' });
    await page.getByText('This season uses the default stages.').waitFor();
    await shot(page, `${label}-1-default-stages`);
    await page.getByRole('button', { name: 'Edit stages' }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit stages' });
    await sheet.getByLabel('Name', { exact: true }).fill('Cup');
    await sheet.getByRole('radio', { name: 'Knockout' }).click();
    await shot(page, `${label}-2-stage-editor`);
    await sheet.getByRole('button', { name: 'Save stages' }).click();
    await page.getByText('Stages saved.').waitFor();
    const [stage] = await db.select('competition_stages', `season_id=eq.${season.id}&select=id,kind`);
    assert.equal(stage.kind, 'knockout');
    const [{ format }] = await db.select('seasons', `id=eq.${season.id}&select=format`);
    assert.equal(format, 'knockout', 'the season format follows its stages');
    step(`${label}: the dictator made the season a knockout on screen; the season format followed`);

    // 2. The semi-final slots are written through the Worker; the final is added on screen, fed by their winners.
    await worker(`${base}/stages/${stage.id}/slots`, dictator.token, 'PUT', { slots: [
      { code: 'SF1', round_label: 'Semi-finals', round_order: 1, position: 1 },
      { code: 'SF2', round_label: 'Semi-finals', round_order: 1, position: 2 },
    ] });
    await page.reload({ waitUntil: 'load' });
    await page.getByRole('button', { name: 'Add slot' }).click();
    const slot = page.getByRole('dialog', { name: 'Add bracket slot' });
    await slot.getByLabel('Slot code').fill('F');
    await slot.getByLabel('Round name').fill('Final');
    await slot.getByLabel('Round order').fill('2');
    await choose(slot, page, 'Home source', 'Winner of an earlier slot');
    await choose(slot, page, 'Home earlier slot', 'SF1');
    await choose(slot, page, 'Away source', 'Winner of an earlier slot');
    await choose(slot, page, 'Away earlier slot', 'SF2');
    await shot(page, `${label}-3-final-slot`);
    await slot.getByRole('button', { name: 'Save slot' }).click();
    await page.getByText('Slot saved.').waitFor();
    const slots = await db.select('bracket_slots', `stage_id=eq.${stage.id}&select=id,code,home_source,away_source&order=code`);
    assert.deepEqual(slots.map((s) => s.code), ['F', 'SF1', 'SF2']);
    assert.deepEqual(slots[0].home_source, { kind: 'winner', slot: 'SF1' });

    // 3. The first semi-final is assigned to its slot on screen; the second through the Worker.
    await page.getByRole('button', { name: 'Open slot SF1' }).click();
    await page.getByRole('button', { name: 'Assign fixture' }).click();
    const assign = page.getByRole('dialog', { name: 'Assign fixture to SF1' });
    await choose(assign, page, 'Fixture', `Ash ${engine}`);
    await assign.getByRole('button', { name: 'Save assignment' }).click();
    await page.getByText('Fixture assignment saved.').waitFor();
    const sf2Slot = slots.find((s) => s.code === 'SF2').id;
    await worker(`${base}/slots/${sf2Slot}/match`, dictator.token, 'PUT', { match_id: sf2.id });
    const [mapped] = await db.select('bracket_slots', `stage_id=eq.${stage.id}&code=eq.SF1&select=match_id`);
    assert.equal(mapped.match_id, sf1.id);
    step(`${label}: the dictator added the final fed by both semi-final winners and assigned SF1 to its fixture, through the menus`);

    // 4. The semi-finals are played: SF1 level 1-1, Ash through 4-3 on penalties; SF2 Cedar 2-0.
    await goals(sf1.id, a, 1); await goals(sf1.id, b, 1);
    await rows(`/rest/v1/matches?id=eq.${sf1.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed', home_penalties: 4, away_penalties: 3 }) });
    await goals(sf2.id, c, 2);
    await rows(`/rest/v1/matches?id=eq.${sf2.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) });
    await page.reload({ waitUntil: 'load' });
    await page.getByRole('button', { name: 'Fill available slots' }).click();
    await page.getByText('Bracket fixtures updated.').waitFor();
    const [finalSlot] = await db.select('bracket_slots', `stage_id=eq.${stage.id}&code=eq.F&select=id,match_id`);
    assert.ok(finalSlot.match_id, 'filling the next round made the final');
    const [final] = await db.select('matches', `id=eq.${finalSlot.match_id}&select=home_team_id,away_team_id`);
    assert.deepEqual([final.home_team_id, final.away_team_id], [a, c], 'the penalty winner and the other semi-final winner meet in the final');
    assert.deepEqual(seen, [], `${label}: dictator page problems`);
    step(`${label}: SF1 was level and decided on penalties; filling the next round put Ash and Cedar in the final`);

    // 5. A visitor sees the final in the public bracket.
    {
      const v = await device(browser, viewport);
      await v.page.goto(`${site}/${tag}/cup/standings`, { waitUntil: 'load' });
      await v.page.getByText(`Cedar ${engine}`).filter({ visible: true }).first().waitFor().catch(async (e) => {
        if (shots) await v.page.screenshot({ path: join(shots, `${label}-stuck-public.png`), fullPage: true });
        throw e;
      });
      await shot(v.page, `${label}-4-public-bracket`);
      assert.deepEqual(v.seen, [], `${label}: public bracket problems`);
      await v.context.close();
    }

    // 6. The final gets play; SF2 is corrected so Darrow, not Cedar, won it. The dictator reviews and keeps the final.
    await goals(final.home_team_id === a ? finalSlot.match_id : finalSlot.match_id, a, 1);
    await rows(`/rest/v1/matches?id=eq.${finalSlot.match_id}`, { method: 'PATCH', body: JSON.stringify({ status: 'live' }) });
    await rows(`/rest/v1/match_events?match_id=eq.${sf2.id}`, { method: 'PATCH', body: JSON.stringify({ voided_at: new Date().toISOString(), void_reason: 'Wrong team' }) });
    await goals(sf2.id, d, 3);
    await page.reload({ waitUntil: 'load' });
    await page.getByRole('list', { name: 'Bracket conflicts' }).waitFor();
    await page.getByRole('button', { name: /^Review / }).first().click();
    await shot(page, `${label}-5-conflict`);
    await page.getByRole('button', { name: 'Keep played fixture' }).click();
    await page.getByRole('list', { name: 'Bracket conflicts' }).waitFor({ state: 'detached' });
    const [kept] = await db.select('bracket_slots', `id=eq.${finalSlot.id}&select=manual,decision,match_id`);
    assert.deepEqual(kept, { manual: true, decision: 'keep', match_id: finalSlot.match_id });
    const [still] = await db.select('matches', `id=eq.${finalSlot.match_id}&select=home_team_id,away_team_id,home_score,status`);
    assert.deepEqual(still, { home_team_id: a, away_team_id: c, home_score: 1, status: 'live' }, 'the played final keeps its teams and goal');
    await shot(page, `${label}-6-kept`);
    assert.deepEqual(seen, [], `${label}: conflict review problems`);
    evidence.database[label] = { stage: stage.kind, slots: 3, final: 'kept' };
    step(`${label}: a corrected semi-final flagged the played final; the dictator kept it and its result stayed`);
    await context.close();
  } finally {
    await browser.close();
    await rows(`/rest/v1/divisions?id=eq.${division.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'hidden', archived_at: new Date().toISOString() }) }).catch(() => {});
  }
}

process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
