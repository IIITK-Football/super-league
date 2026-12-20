#!/usr/bin/env node
// R10 walkthrough of pools in real browsers (local stack, or staging):
//   node scripts/ui-walkthrough/pools.mjs local|staging [--shots <folder>]
// Six teams in three pools of two; the winners and the best runner-up go to a four-team knockout. On screen the dictator
// puts teams in pools, creates the fixtures, settles a tie between runners-up by hand and builds a seeded bracket; the
// matches are played between steps; a visitor then reads the pool tables, the best runners-up table and the bracket.
// Chromium at 390 does the whole flow; WebKit at 320 checks the dictator and public screens fit. Synthetic data only.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/pools.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;
const evidence = { target: targetName, site, servedCommit, steps: [], shots: [] };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);
const tag = `sl-check-pools-${run}`;

async function worker(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { ...target.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const json = await response.json();
  assert.ok(response.ok, `${method} ${path} answered ${response.status}: ${json.message}`);
  return json.data;
}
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
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-pools-${devices}` });
  await target.prepare(context);
  if (account) await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const seen = [];
  page.on('pageerror', (e) => seen.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500 && r.url().startsWith(site)) seen.push(`${r.status()} ${r.url()}`); });
  return { context, page, seen };
}
async function shot(page, label) {
  const wide = await page.evaluate(() => (document.documentElement.scrollWidth <= window.innerWidth + 1 ? null
    : [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)}`)));
  if (shots) { const file = join(shots, `${label}.png`); await page.screenshot({ path: file }); evidence.shots.push(file); }
  assert.equal(wide, null, `${label} scrolls sideways: ${JSON.stringify(wide)}`);
}
async function choose(scope, page, label, item) {
  await scope.getByRole('button', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('menuitemradio', { name: new RegExp(`^${item}`) }).click();
}
const goals = async (match, team, n) => {
  for (let i = 0; i < n; i += 1) await rows('/rest/v1/match_events', { method: 'POST', body: JSON.stringify({ match_id: match, team_id: team, kind: 'goal', source: 'migration' }) });
};

const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
const [division] = await rows('/rest/v1/divisions', { method: 'POST', body: JSON.stringify({ visibility: 'public', slug: tag, name: 'Pools cup' }) });
const [season] = await rows('/rest/v1/seasons', { method: 'POST', body: JSON.stringify({ visibility: 'public', division_id: division.id, slug: 'cup', name: 'Cup', status: 'active', is_current: true }) });
await rows(`/rest/v1/season_sections?season_id=eq.${season.id}&section_key=eq.standings`, { method: 'PATCH', body: JSON.stringify({ enabled: true, nav_visible: true }) });
const names = ['Ash', 'Birch', 'Cedar', 'Darrow', 'Elm', 'Fir'];
const teams = await rows('/rest/v1/teams', { method: 'POST', body: JSON.stringify(names.map((n) => ({ name: `${n} ${run}`, short_name: n.slice(0, 3).toUpperCase() }))) });
teams.sort((x, y) => x.name.localeCompare(y.name));
const [t1, t2, t3, t4, t5, t6] = teams.map((t) => t.id);
await rows('/rest/v1/team_entries', { method: 'POST', body: JSON.stringify(teams.map((t) => ({ team_id: t.id, season_id: season.id }))) });
const base = `/admin/seasons/${season.id}/competition`;
const stages = await worker(`${base}/stages`, dictator.token, 'PUT', { stages: [
  { kind: 'groups', name: 'Pools', rules: { advance_per_group: 1 }, best_placed: { rank: 2, count: 1 } },
  { kind: 'knockout', name: 'Knockout' },
] });
const pools = stages.competition.stages.find((s) => s.kind === 'groups');
const knockout = stages.competition.stages.find((s) => s.kind === 'knockout');
step('a season with six teams and a Pools stage then a Knockout stage (winners, plus the best 2nd-placed team)');

const browser = await playwright.chromium.launch();
try {
  const { page, context, seen } = await device(browser, { width: 390, height: 800 }, dictator);
  await page.goto(`${site}/dictator/${tag}/cup/competition`, { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Pools and teams' }).click();
  const sheet = page.getByRole('dialog', { name: 'Pools in Pools' });
  await sheet.getByLabel('Number of pools').fill('3');
  const letters = ['Pool A', 'Pool A', 'Pool B', 'Pool B', 'Pool C', 'Pool C'];
  for (const [i, name] of names.entries()) await choose(sheet, page, `${name} ${run}`, letters[i]);
  await shot(page, 'chromium-390-1-pools-sheet');
  await sheet.getByRole('button', { name: 'Save pools' }).click();
  await page.getByText('Pools saved.').waitFor();
  const groups = await db.select('competition_groups', `stage_id=eq.${pools.id}&select=code&order=code`);
  assert.deepEqual(groups.map((g) => g.code), ['A', 'B', 'C']);
  assert.equal((await db.select('group_entries', `stage_id=eq.${pools.id}&select=team_id`)).length, 6);
  step('the dictator made three pools of two on screen, and the entries were stored');

  await page.getByRole('button', { name: 'Create fixtures', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Create fixtures' }).click();
  await page.getByText('Pool fixtures created.').waitFor();
  const matches = await db.select('matches', `stage_id=eq.${pools.id}&select=id,home_team_id,away_team_id`);
  assert.equal(matches.length, 3, 'one match in each pool of two');
  step('the dictator created the pool fixtures: one match in each pool');

  // Played: A beats B 1-0, C beats D 1-0, E beats F 2-0. The runners-up B and D are level on everything.
  const find = (x, y) => matches.find((m) => [m.home_team_id, m.away_team_id].includes(x) && [m.home_team_id, m.away_team_id].includes(y));
  for (const [winner, loser, n] of [[t1, t2, 1], [t3, t4, 1], [t5, t6, 2]]) {
    const m = find(winner, loser);
    await goals(m.id, winner, n);
    await rows(`/rest/v1/matches?id=eq.${m.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) });
  }
  await page.reload({ waitUntil: 'load' });
  await page.getByText('Needs lots').first().waitFor();
  await shot(page, 'chromium-390-2-needs-lots');
  step('after the matches the best 2nd-placed table was level between Birch and Darrow and the screen said "Needs lots"');

  await page.getByRole('button', { name: 'Order the best-placed teams' }).click();
  const order = page.getByRole('dialog', { name: 'Order of the best-placed teams' });
  await order.getByRole('radio', { name: 'Hand order' }).click();
  await order.getByRole('button', { name: `Move Darrow ${run} up` }).click();
  await order.getByLabel('Reason (optional)').fill('Drawn by lots');
  await order.getByRole('button', { name: 'Save order' }).click();
  await page.getByText('Order saved.').waitFor();
  const [hand] = await db.select('stage_rank_overrides', `stage_id=eq.${pools.id}&scope=eq.best&select=team_ids,reason`);
  assert.equal(hand.team_ids[0], t4, 'the hand order puts Darrow first');
  step('the dictator settled the tie by hand (Darrow first); the order and reason were stored');
  const savedOrder = () => db.select('stage_rank_overrides', `stage_id=eq.${pools.id}&scope=eq.best&select=team_ids,reason,enabled`);
  await page.getByRole('button', { name: 'Order the best-placed teams' }).click();
  await order.getByRole('radio', { name: 'Automatic' }).click();
  await order.getByRole('button', { name: 'Save order' }).click();
  await order.waitFor({ state: 'hidden' });
  await page.getByText('Needs lots').first().waitFor();
  assert.deepEqual((await savedOrder())[0], { ...hand, enabled: false });
  await page.getByRole('button', { name: 'Order the best-placed teams' }).click();
  await order.getByRole('radio', { name: 'Hand order' }).click();
  assert.equal(await order.getByLabel('Reason (optional)').inputValue(), 'Drawn by lots');
  await order.getByRole('button', { name: 'Save order' }).click();
  await order.waitFor({ state: 'hidden' });
  assert.deepEqual((await savedOrder())[0], { ...hand, enabled: true });
  step('automatic restored the computed tie, then hand order restored the saved team order and reason');

  await page.getByRole('button', { name: 'Build bracket' }).click();
  const build = page.getByRole('dialog', { name: 'Build the Knockout bracket' });
  await build.getByText(/4 entrants from the pools/).waitFor();
  await shot(page, 'chromium-390-3-build-bracket');
  await build.getByRole('button', { name: 'Build bracket', exact: true }).click();
  await page.getByText('Bracket built.').waitFor();
  const slots = await db.select('bracket_slots', `stage_id=eq.${knockout.id}&select=code,home_source,away_source&order=code`);
  assert.deepEqual(slots.map((s) => s.code), ['F', 'SF1', 'SF2']);
  const kinds = new Set(slots.flatMap((s) => [s.home_source?.kind, s.away_source?.kind]));
  assert.ok(kinds.has('group') && kinds.has('best'), 'the bracket takes pool places and the best-placed team');
  step('the dictator built a seeded bracket: two semi-finals and a final fed by pool places and the best 2nd-placed team');

  await page.getByRole('button', { name: 'Fill available slots' }).click();
  await page.getByText('Bracket fixtures updated.').waitFor();
  const [sf1] = await db.select('bracket_slots', `stage_id=eq.${knockout.id}&code=eq.SF1&select=match_id`);
  const [sf2] = await db.select('bracket_slots', `stage_id=eq.${knockout.id}&code=eq.SF2&select=match_id`);
  const fixture = async (id) => (await db.select('matches', `id=eq.${id}&select=home_team_id,away_team_id`))[0];
  const first = await fixture(sf1.match_id);
  const second = await fixture(sf2.match_id);
  const pair = (m) => [m.home_team_id, m.away_team_id].sort();
  assert.deepEqual(pair(first), [t1, t4].sort(), 'seed 1 (the winner of Pool A, Ash) meets seed 4 (the best 2nd-placed team, Darrow)');
  assert.deepEqual(pair(second), [t3, t5].sort(), 'seeds 2 and 3 (the winners of Pools B and C) meet');
  assert.deepEqual(seen, [], `dictator page problems: ${seen.join('; ')}`);
  await shot(page, 'chromium-390-4-filled');
  step('filling the slots made the semi-finals from the pools: Ash v Darrow and Cedar v Elm');
  await context.close();

  const visitor = await device(browser, { width: 390, height: 800 });
  await visitor.page.goto(`${site}/${tag}/cup/standings`, { waitUntil: 'load' });
  // The page opens on the stage being played (the knockout once the pools are done); the Pools tab shows the tables.
  await visitor.page.getByRole('tab', { name: 'Pools' }).click();
  await visitor.page.getByRole('heading', { name: 'Pool A' }).waitFor();
  await visitor.page.getByRole('heading', { name: /Best 2nd-placed teams/ }).waitFor();
  assert.ok(await visitor.page.getByText(`Darrow ${run}`).first().isVisible());
  await shot(visitor.page, 'chromium-390-5-public-pools');
  assert.deepEqual(visitor.seen, [], `public page problems: ${visitor.seen.join('; ')}`);
  step('a visitor read the three pool tables and the best 2nd-placed table on the Standings page');
  await visitor.context.close();
} finally {
  await browser.close();
}

const webkit = await playwright.webkit.launch();
try {
  const dev = await device(webkit, { width: 320, height: 800 }, dictator);
  await dev.page.goto(`${site}/dictator/${tag}/cup/competition`, { waitUntil: 'load' });
  await dev.page.getByRole('button', { name: 'Pools and teams' }).waitFor();
  await shot(dev.page, 'webkit-320-dictator');
  await dev.context.close();
  const visitor = await device(webkit, { width: 320, height: 800 });
  await visitor.page.goto(`${site}/${tag}/cup/standings`, { waitUntil: 'load' });
  await visitor.page.getByRole('tab', { name: 'Pools' }).click();
  await visitor.page.getByRole('heading', { name: 'Pool A' }).waitFor();
  await shot(visitor.page, 'webkit-320-public');
  await visitor.context.close();
  step('WebKit at 320: the dictator and public screens fit without sideways scroll');
} finally {
  await webkit.close();
  await rows(`/rest/v1/divisions?id=eq.${division.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'hidden', archived_at: new Date().toISOString() }) }).catch(() => {});
  await target.cleanup();
}
process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
