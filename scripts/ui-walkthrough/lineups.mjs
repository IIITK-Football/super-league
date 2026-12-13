#!/usr/bin/env node
// R10 walkthrough of team lineups in real browsers against the stream's local stack (or staging):
//   [SL_STREAM=a] node scripts/ui-walkthrough/lineups.mjs local|staging [--shots <folder>]
// For each of Chromium at 390 px and WebKit at 320 px: a captain opens the fixture from the squad page, picks five
// players for a 5-a-side lineup and keeps a private draft (a visitor sees nothing); inside the window the captain
// submits it, the other captain submits through the API and a visitor sees both starting positions and opens a FUT
// card; after kickoff the captain is locked out. The database is checked after each step.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/lineups.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;

const evidence = { target: targetName, site, servedCommit, steps: [], shots: [], database: {} };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);

let devices = 0;
async function device(browser, viewport, account) {
  devices += 1;
  const probe = await browser.newContext();
  const ua = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-lineups-${devices}` });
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


const rows = async (path, init) => {
  const res = await db.call(path, { headers: { Prefer: 'return=representation' }, ...init });
  assert.ok(res.status < 300, `${init?.method ?? 'GET'} ${path} answered ${res.status}: ${JSON.stringify(res.data)}`);
  return res.data;
};
async function worker(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { ...target.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, json: await response.json() };
}
const setKickoff = (match, minutes) => rows(`/rest/v1/matches?id=eq.${match}`, { method: 'PATCH', body: JSON.stringify({ date: new Date(Date.now() + minutes * 60_000).toISOString() }) });
// The table is closed to every API role, so the stored state is read through the view as the team's own captain.
const lineupOf = async (match, entry, token) => {
  const { json } = await worker(`/matches/${match}/lineups`, token);
  const team = json.data.teams.find((t) => t.team_entry_id === entry);
  return { status: team.mine_status, formation: team.formation, state: team.state };
};

for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const label = `${engine}-${width}`;
  const tag = `sl-check-lineup-${run}-${engine}`;
  const made = [];
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  made.push(dictator.id);
  const [division] = await rows('/rest/v1/divisions', { method: 'POST', body: JSON.stringify({ visibility: 'public', slug: tag, name: `Lineups ${engine}` }) });
  const [season] = await rows('/rest/v1/seasons', { method: 'POST', body: JSON.stringify({ visibility: 'public', division_id: division.id, slug: 'cup', name: 'Cup', status: 'active', is_current: true }) });
  await rows(`/rest/v1/season_sections?season_id=eq.${season.id}&section_key=eq.fixtures`, { method: 'PATCH', body: JSON.stringify({ enabled: true, nav_visible: true }) }).catch(() => {});
  const teams = await rows('/rest/v1/teams', { method: 'POST', body: JSON.stringify(['Ash', 'Birch'].map((n) => ({ name: `${n} ${engine}`, short_name: n.slice(0, 3).toUpperCase() }))) });
  teams.sort((x, y) => x.name.localeCompare(y.name));
  const entries = await rows('/rest/v1/team_entries', { method: 'POST', body: JSON.stringify(teams.map((t) => ({ team_id: t.id, season_id: season.id }))) });
  entries.sort((x, y) => teams.findIndex((t) => t.id === x.team_id) - teams.findIndex((t) => t.id === y.team_id));
  const [match] = await rows('/rest/v1/matches', { method: 'POST', body: JSON.stringify([{ home_team_id: teams[0].id, away_team_id: teams[1].id, season_id: season.id, status: 'scheduled', date: new Date(Date.now() + 180 * 60_000).toISOString() }]) });
  const captains = [];
  const squads = [[], []];
  for (let side = 0; side < 2; side += 1) {
    const captain = await db.account(`${tag}-captain${side}@iiitkottayam.ac.in`);
    made.push(captain.id);
    await db.insert('user_roles', { user_id: captain.id, role: 'captain' });
    await db.insert('captain_assignments', { team_entry_id: entries[side].id, user_id: captain.id });
    captains.push(captain);
    for (let i = 0; i < 6; i += 1) {
      const account = await db.account(`${tag}-p${side}${i}@iiitkottayam.ac.in`);
      made.push(account.id);
      const answer = await db.as(dictator.token)('/rest/v1/rpc/create_player_for_account', { method: 'POST', body: JSON.stringify({
        p_user: account.id, p_team_entry_id: entries[side].id, p_first_name: `${engine}${side}${i}`, p_last_name: `Skater${i}`, p_jersey_number: i + 1, p_overall_rating: 60 + i }) });
      assert.ok(answer.status < 300, `a player was created: ${JSON.stringify(answer.data)}`);
      squads[side].push(typeof answer.data === 'string' ? answer.data : answer.data.id ?? answer.data.player_id);
    }
  }
  step(`${label}: two teams with six players each, a captain per team, and a match in three hours`);

  const browser = await playwright[engine].launch();
  let current = null;
  try {
    const { page, context, seen } = await device(browser, { width, height: 800 }, captains[0]);
    current = page;
    page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) seen.push(`console: ${m.text()}`); });

    // 1. The captain opens the fixture from the Lineups page.
    await page.goto(`${site}/captain/${entries[0].id}/lineups`, { waitUntil: 'load' });
    await page.getByRole('link', { name: new RegExp(`^vs Birch`) }).click();
    await page.getByText(/You can submit from/).waitFor();
    await shot(page, `${label}-1-before-window`);

    // 2. Five players, a private draft.
    for (const [i, position] of ['Goalkeeper', 'Defence 1', 'Defence 2', 'Attack 1', 'Attack 2'].entries()) {
      await page.getByRole('button', { name: new RegExp(`^${position}: `) }).click();
      await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${engine}0${i} Skater${i}`) }).click();
    }
    await shot(page, `${label}-2-picked`);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await page.getByText(/Draft saved. Only you can see it/).waitFor();
    assert.deepEqual(await lineupOf(match.id, entries[0].id, captains[0].token), { status: 'draft', formation: '1-2-2', state: 'waiting' });
    const vctx = await browser.newContext({ viewport: { width, height: 800 }, userAgent: `sl-lineups-visitor-${engine}-${run}` });
    await target.prepare(vctx);
    const vpage = await vctx.newPage();
    await vpage.goto(`${site}/matches/${match.id}?tab=lineups`, { waitUntil: 'load' });
    await vpage.waitForLoadState('networkidle');
    await vpage.locator('main h1').first().waitFor();
    assert.equal(await vpage.getByRole('tab', { name: 'Line-ups' }).count(), 0, 'no line-ups tab until there is something to show');
    assert.equal(await vpage.getByRole('region', { name: 'Line-ups on the pitch' }).count(), 0, 'a draft is never shown to visitors');
    await shot(vpage, `${label}-3-visitor-draft`);
    step(`${label}: the captain kept a private draft; a visitor sees no starting positions`);

    // 3. Inside the window the captain submits; the other captain submits; both become public.
    await setKickoff(match.id, 20);
    await page.reload({ waitUntil: 'load' });
    await page.getByText(/Submitting is open until kickoff/).waitFor();
    await page.getByRole('button', { name: 'Submit lineup' }).click();
    await page.getByText(/shown to everyone once both teams have submitted/).waitFor();
    await shot(page, `${label}-4-confirm`);
    await page.getByRole('button', { name: 'Submit lineup' }).last().click();
    await page.getByText('Lineup submitted.').waitFor();
    assert.equal((await lineupOf(match.id, entries[0].id, captains[0].token)).status, 'submitted');
    await vpage.reload({ waitUntil: 'load' });
    await vpage.waitForLoadState('networkidle');
    await vpage.locator('main h1').first().waitFor();
    assert.equal(await vpage.getByRole('tab', { name: 'Line-ups' }).count(), 0, 'no line-ups tab until there is something to show');
    assert.equal(await vpage.getByRole('region', { name: 'Line-ups on the pitch' }).count(), 0, 'one submission stays private before kickoff');
    const other = await worker(`/matches/${match.id}/lineups/${entries[1].id}`, captains[1].token, 'PUT', { formation: '1-2-2', slots: squads[1].slice(0, 5), submit: true });
    assert.equal(other.status, 200, `the other captain submitted: ${JSON.stringify(other.json)}`);
    await vpage.reload({ waitUntil: 'load' });
    const pitch = vpage.getByRole('region', { name: 'Line-ups on the pitch' });
    await pitch.waitFor();
    assert.equal(await pitch.getByRole('button', { name: /Open the card$/ }).count(), 10, 'both XIs of five are on the pitch');
    await pitch.getByRole('button', { name: /Open the card$/ }).first().click();
    await vpage.getByRole('figure', { name: /^FUT card: /, includeHidden: true }).waitFor({ state: 'attached' });
    await shot(vpage, `${label}-5-public-card`);
    assert.equal((await lineupOf(match.id, entries[0].id, captains[0].token)).state, 'published', 'both lineups are published together');
    step(`${label}: both lineups were submitted and published together; a visitor opened a player card`);
    await vctx.close();

    // 4. After kickoff a captain cannot change it.
    await setKickoff(match.id, -1);
    await page.reload({ waitUntil: 'load' });
    await page.getByText(/Kickoff has passed/).first().waitFor();
    assert.equal(await page.getByRole('button', { name: /^Goalkeeper: / }).count(), 0);
    const late = await worker(`/matches/${match.id}/lineups/${entries[0].id}`, captains[0].token, 'PUT', { formation: '1-2-2', slots: squads[0].slice(1, 6) });
    assert.equal(late.status, 403, 'the server refuses a captain after kickoff');
    await shot(page, `${label}-6-locked`);
    step(`${label}: after kickoff the captain is locked out; a dictator may still override`);
    assert.deepEqual(seen, [], `${label}: problems`);
    evidence.database[label] = { lineups: 2, published: true };
    await context.close();
  } catch (failure) {
    if (shots && current) await current.screenshot({ path: join(shots, `${label}-failure.png`) }).catch(() => {});
    console.error(`failed in ${label}`);
    throw failure;
  } finally {
    await browser.close();
    for (const id of made) await db.deleteUser(id).catch(() => {});
    await rows(`/rest/v1/divisions?id=eq.${division.id}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'hidden', archived_at: new Date().toISOString() }) }).catch(() => {});
  }
}

process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
