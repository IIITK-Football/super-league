#!/usr/bin/env node
// SL-124 R10. The match page on the pitch, with tabs and FUT cards, driven through the real app as a visitor:
//   [SL_STREAM=a] node scripts/ui-walkthrough/match-pitch.mjs local|staging [--shots <folder>]
// For each of Chromium at 390 px and WebKit at 320 px, against a fresh synthetic division:
//   1. A live match with both line-ups submitted by the captains (through the Worker) opens on Pitch: the score header
//      has the period and its ticking clock and the scorer under the home side; both XIs are FUT chips with the goal,
//      the yellow card and the substitution pinned on the right players and each side's rating.
//   2. A chip opens that player's card in place.
//   3. Timeline: the tab is kept in the address, each row carries its player's chip, and a row opens the card.
//   4. Table: the season table with both teams marked. H2H: the earlier meeting from last season and the record.
//   5. A finished match with no line-up opens on Timeline, and a shoot-out mark opens the taker's card.
//   6. The division page's "Live now" bar shows both names whole.
// No page scrolls sideways. Everything made is archived or deleted afterwards.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/match-pitch.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;
if (target.local) {
  const health = await fetch(`${site}/api/health`, { signal: AbortSignal.timeout(5000) });
  assert.equal((await health.json()).environment, 'local', 'Serve the local Vite site and Worker from this checkout.');
}

const evidence = { target: targetName, site, servedCommit, steps: [], shots: [], database: {} };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);

const rows = async (path, init) => {
  const res = await db.call(path, { headers: { Prefer: 'return=representation' }, ...init });
  assert.ok(res.status < 300, `${init?.method ?? 'GET'} ${path} answered ${res.status}: ${JSON.stringify(res.data)}`);
  return res.data;
};
// PostgREST takes a list only when every row has the same keys, so events go one at a time.
const events = async (list) => { for (const e of list) await rows('/rest/v1/match_events', { method: 'POST', body: JSON.stringify(e) }); };
const post = (table, body) => rows(`/rest/v1/${table}`, { method: 'POST', body: JSON.stringify(body) });
const patch = (path, body) => rows(`/rest/v1/${path}`, { method: 'PATCH', body: JSON.stringify(body) });
async function worker(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { ...target.headers, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, json: await response.json().catch(() => null) };
}
const at = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();

async function shot(page, label) {
  await page.waitForTimeout(700); // let an opening card finish unfolding
  let wide = null;
  for (let i = 0; i < 4; i += 1) {
    if (i) await page.waitForTimeout(400);
    wide = await page.evaluate(() => (document.documentElement.scrollWidth <= window.innerWidth + 1 ? null
      : [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1)
        .slice(-3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)}`)));
    if (wide === null) break;
  }
  if (shots) {
    const file = join(shots, `${label}.png`);
    await page.screenshot({ path: file, fullPage: true });
    evidence.shots.push(file);
  }
  assert.equal(wide, null, `${label} scrolls sideways: ${JSON.stringify(wide)}`);
}

// A synthetic division: a current season with two teams of six (each player linked to an account), a captain each,
// and last season with an earlier meeting of the two teams.
async function world(engine) {
  const tag = `sl-check-pitch-${run}-${engine}`;
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const [division] = await post('divisions', { visibility: 'public', slug: tag, name: `Pitch ${engine}` });
  const [old] = await post('seasons', { visibility: 'public', division_id: division.id, slug: 'last', name: 'Last season', status: 'completed', is_current: false });
  const [season] = await post('seasons', { visibility: 'public', division_id: division.id, slug: 'now', name: 'This season', status: 'active', is_current: true });
  for (const s of [old, season]) {
    for (const key of ['fixtures', 'standings']) await patch(`season_sections?season_id=eq.${s.id}&section_key=eq.${key}`, { enabled: true, nav_visible: true }).catch(() => {});
  }
  const teams = await post('teams', ['Ashford Rovers', 'Birchwood Athletic'].map((name) => ({ name: `${name} ${engine}`, short_name: name.slice(0, 3).toUpperCase() })));
  teams.sort((x, y) => x.name.localeCompare(y.name));
  const entries = await post('team_entries', teams.map((t) => ({ team_id: t.id, season_id: season.id })));
  entries.sort((x, y) => teams.findIndex((t) => t.id === x.team_id) - teams.findIndex((t) => t.id === y.team_id));
  const oldEntries = await post('team_entries', teams.map((t) => ({ team_id: t.id, season_id: old.id })));
  oldEntries.sort((x, y) => teams.findIndex((t) => t.id === x.team_id) - teams.findIndex((t) => t.id === y.team_id));
  const captains = [];
  const squads = [[], []];
  const names = [['Ada', 'Bram', 'Cleo', 'Dev', 'Esme', 'Finn'], ['Gus', 'Hana', 'Ivo', 'Jude', 'Kit', 'Lior']];
  for (let side = 0; side < 2; side += 1) {
    const captain = await db.account(`${tag}-captain${side}@iiitkottayam.ac.in`);
    await db.insert('user_roles', { user_id: captain.id, role: 'captain' });
    await db.insert('captain_assignments', { team_entry_id: entries[side].id, user_id: captain.id });
    captains.push(captain);
    for (let i = 0; i < 6; i += 1) {
      const account = await db.account(`${tag}-p${side}${i}@iiitkottayam.ac.in`);
      const answer = await db.as(dictator.token)('/rest/v1/rpc/create_player_for_account', { method: 'POST', body: JSON.stringify({
        p_user: account.id, p_team_entry_id: entries[side].id, p_first_name: names[side][i], p_last_name: `Walker${side}${i}`, p_jersey_number: i + 1, p_overall_rating: 62 + side * 10 + i * 3 }) });
      assert.ok(answer.status < 300, `a player was created: ${JSON.stringify(answer.data)}`);
      squads[side].push(typeof answer.data === 'string' ? answer.data : answer.data.id ?? answer.data.player_id);
    }
  }
  // Last season's scorer played for the home side then too.
  await post('roster_memberships', { player_id: squads[0][4], team_entry_id: oldEntries[0].id, season_id: old.id, jersey_number: 5 });
  return { tag, division, season, old, teams, entries, captains, squads };
}

async function plant(w) {
  const [home, away] = w.teams;
  const [a, b] = w.squads;
  // Last season: the home side won 2-0.
  const [earlier] = await post('matches', [{ home_team_id: home.id, away_team_id: away.id, season_id: w.old.id, status: 'scheduled', date: at(-60 * 24 * 200) }]);
  await events([12, 70].map((minute) => ({ match_id: earlier.id, team_id: home.id, kind: 'goal', player_id: a[4], minute })));
  await patch(`matches?id=eq.${earlier.id}`, { status: 'completed' });

  // The live match: both captains submit their line-ups inside the window, then it kicks off.
  const [live] = await post('matches', [{ home_team_id: home.id, away_team_id: away.id, season_id: w.season.id, status: 'scheduled', date: at(20) }]);
  for (const side of [0, 1]) {
    const saved = await worker(`/matches/${live.id}/lineups/${w.entries[side].id}`, w.captains[side].token, 'PUT', { formation: '1-2-2', slots: w.squads[side].slice(0, 5), submit: true });
    assert.equal(saved.status, 200, `captain ${side + 1} submitted the line-up: ${JSON.stringify(saved.json)}`);
  }
  await patch(`matches?id=eq.${live.id}`, { date: at(-60), status: 'live', period: 'second_half', half_minutes: 45, period_started_at: at(-20), period_elapsed_seconds: 0 });
  await events([
    { match_id: live.id, team_id: home.id, kind: 'goal', player_id: a[4], assist_player_id: a[3], minute: 12 },
    { match_id: live.id, team_id: away.id, kind: 'yellow', player_id: b[2], minute: 30 },
    { match_id: live.id, team_id: home.id, kind: 'sub', player_id: a[1], assist_player_id: a[5], minute: 55 },
  ]);

  // A finished match with no line-up, level after normal time and won on a shoot-out.
  const [done] = await post('matches', [{ home_team_id: away.id, away_team_id: home.id, season_id: w.season.id, status: 'scheduled', date: at(-60 * 24 * 7) }]);
  await events([
    { match_id: done.id, team_id: away.id, kind: 'goal', player_id: b[4], minute: 20 },
    { match_id: done.id, team_id: home.id, kind: 'goal', player_id: a[2], minute: 80 },
  ]);
  await patch(`matches?id=eq.${done.id}`, { status: 'completed', period: 'penalties' });
  await events([
    { match_id: done.id, team_id: away.id, kind: 'shootout_kick', player_id: b[0], kick_order: 1, kick_scored: true },
    { match_id: done.id, team_id: home.id, kind: 'shootout_kick', player_id: a[0], kick_order: 1, kick_scored: false },
    { match_id: done.id, team_id: away.id, kind: 'shootout_kick', player_id: b[1], kick_order: 2, kick_scored: true },
  ]);
  await patch(`matches?id=eq.${done.id}`, { period: 'finished' });
  return { earlier, live, done };
}

const chipNames = (page) => page.getByRole('region', { name: 'Line-ups on the pitch' }).getByRole('button').allInnerTexts();

for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const label = `${engine}-${width}`;
  const w = await world(engine);
  const matches = await plant(w);
  const [home, away] = w.teams;
  const stored = await db.select('matches', `id=in.(${matches.live.id},${matches.done.id},${matches.earlier.id})&select=id,status,home_score,away_score,home_penalties,away_penalties`);
  const byId = Object.fromEntries(stored.map((m) => [m.id, m]));
  assert.deepEqual([byId[matches.live.id].home_score, byId[matches.live.id].away_score], [1, 0], 'the live score follows its events');
  assert.deepEqual([byId[matches.earlier.id].home_score, byId[matches.earlier.id].away_score], [2, 0]);
  assert.deepEqual([byId[matches.done.id].home_penalties, byId[matches.done.id].away_penalties], [2, 0], 'the shoot-out totals follow the kicks');
  step(`${label}: a synthetic division with two teams of six, a captain each; last season's meeting (2-0), a live match whose captains submitted their line-ups through the Worker (goal, yellow card and substitution recorded), and a finished match won 2-0 on a shoot-out`);

  const browser = await playwright[engine].launch();
  const context = await browser.newContext({ viewport: { width, height: 860 }, hasTouch: true, isMobile: engine === 'chromium', userAgent: `sl-match-pitch-${engine}-${run}` });
  await target.prepare(context);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const seen = [];
  page.on('pageerror', (e) => seen.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500 && r.url().startsWith(site)) seen.push(`${r.status()} ${r.url()}`); });
  try {
    // 1. The live match opens on the pitch.
    await page.goto(`${site}/matches/${matches.live.id}`, { waitUntil: 'load' });
    const pitch = page.getByRole('region', { name: 'Line-ups on the pitch' });
    await pitch.waitFor();
    assert.equal(await page.getByRole('tab', { name: 'Pitch' }).getAttribute('aria-selected'), 'true', 'a match with line-ups opens on Pitch');
    // The four tabs share one row: none overlaps the next, none is cut, and they sit on the same line.
    const tabBoxes = await page.getByRole('tab').evaluateAll((els) => els.map((e) => {
      const r = e.getBoundingClientRect();
      return { name: e.textContent, left: r.left, right: r.right, top: r.top, cut: e.scrollWidth > e.clientWidth + 1 };
    }));
    for (let i = 1; i < tabBoxes.length; i++) {
      assert.ok(tabBoxes[i].left >= tabBoxes[i - 1].right - 0.5, `${tabBoxes[i - 1].name} overlaps ${tabBoxes[i].name}: ${JSON.stringify(tabBoxes)}`);
      assert.ok(Math.abs(tabBoxes[i].top - tabBoxes[0].top) < 1, `the tabs wrap: ${JSON.stringify(tabBoxes)}`);
    }
    assert.deepEqual(tabBoxes.filter((t) => t.cut).map((t) => t.name), [], 'a tab label is cut');
    const score = page.getByRole('region', { name: 'Score' });
    await score.getByTestId('match-clock').waitFor();
    assert.match(await score.innerText(), /2nd half/i);
    assert.match(await score.innerText(), /Esme Walker04 12′/);
    const chips = await chipNames(page);
    assert.equal(chips.length, 10, 'both XIs of five are on the pitch');
    await pitch.getByRole('button', { name: /^5, Esme Walker04, rated 74, scored 12′\. Open the card$/ }).waitFor();
    await pitch.getByRole('button', { name: /^3, Ivo Walker12, rated 78, yellow card 30′\. Open the card$/ }).waitFor();
    await pitch.getByRole('button', { name: /^2, Bram Walker01, rated 65, came off 55′\. Open the card$/ }).waitFor();
    await pitch.getByLabel(`${home.name} rating 68`).waitFor();
    await pitch.getByLabel(`${away.name} rating 78`).waitFor();
    await shot(page, `${label}-1-pitch`);
    step(`${label}: the live match opens on Pitch; the header shows "2nd half" with the ticking clock and "Esme Walker04 12′" under the home side; ten FUT chips, the goal on Esme, the yellow card on Ivo and "came off 55′" on Bram, ratings 68 and 78`);

    // 2. A chip opens its player's card in place.
    await pitch.getByRole('button', { name: /Esme Walker04/ }).click();
    const card = page.getByRole('figure', { name: /FUT card: Esme Walker04/i, includeHidden: true });
    await card.waitFor({ state: 'attached' });
    await page.getByText('Scored 12′').waitFor();
    await shot(page, `${label}-2-card`);
    await page.getByRole('button', { name: 'Esme Walker04: close the card' }).click();
    await card.waitFor({ state: 'detached' });
    step(`${label}: tapping Esme's chip opens her FUT card in place with "Scored 12′"; closing it returns to the pitch`);

    // 3. Timeline, kept in the address, with a chip on each player's row.
    await page.getByRole('tab', { name: 'Timeline' }).click();
    await page.waitForURL(/[?&]tab=timeline/);
    const timeline = page.getByRole('list', { name: 'Match events' });
    await timeline.waitFor();
    assert.equal(await timeline.getByTestId('card-chip').count(), 3, 'each of the three events carries its player’s chip');
    await timeline.getByRole('button', { name: /Esme Walker04/ }).click();
    await page.getByRole('figure', { name: /FUT card: Esme Walker04/i, includeHidden: true }).waitFor({ state: 'attached' });
    await shot(page, `${label}-3-timeline`);
    step(`${label}: Timeline puts ?tab=timeline in the address; the goal, the card and the substitution each carry the player's chip, and the goal row opens Esme's card`);

    // 4. Table with both teams marked; H2H with last season's meeting.
    await page.getByRole('tab', { name: 'Table' }).click();
    const table = page.getByRole('table', { name: `Table with ${home.name} and ${away.name}` });
    await table.waitFor();
    assert.equal(await table.locator('tr[aria-current="true"]').count(), 2, 'both teams are marked');
    await shot(page, `${label}-4-table`);
    await page.getByRole('tab', { name: 'H2H' }).click();
    const h2h = page.getByRole('region', { name: 'Head to head' });
    await h2h.waitFor();
    assert.match(await h2h.innerText(), /1\s*[\s\S]*wins/i);
    assert.equal(await h2h.getByRole('link').count(), 2, 'the earlier meetings: last season and the shoot-out');
    assert.match(await h2h.innerText(), /Last season/);
    await page.reload({ waitUntil: 'load' });
    await page.getByRole('region', { name: 'Head to head' }).waitFor();
    assert.equal(await page.getByRole('tab', { name: 'H2H' }).getAttribute('aria-selected'), 'true', 'a shared address opens the same tab');
    await shot(page, `${label}-5-h2h`);
    step(`${label}: Table shows the season table with both teams marked; H2H lists last season's 2-0 and this season's shoot-out with the record, and a reload of ?tab=h2h opens H2H again`);

    // 5. The finished match without a line-up opens on Timeline; a shoot-out mark opens the taker's card.
    await page.goto(`${site}/matches/${matches.done.id}`, { waitUntil: 'load' });
    await page.getByRole('list', { name: 'Match events' }).waitFor();
    assert.equal(await page.getByRole('tab', { name: 'Timeline' }).getAttribute('aria-selected'), 'true', 'no line-up: Timeline first');
    await page.getByText(/2 - 0 on penalties/).waitFor();
    await page.getByRole('list', { name: `${away.name} kicks` }).getByRole('button', { name: /Kick 1, Gus Walker10, scored/ }).click();
    await page.getByRole('figure', { name: /FUT card: Gus Walker10/i, includeHidden: true }).waitFor({ state: 'attached' });
    await shot(page, `${label}-6-shootout`);
    await page.getByRole('tab', { name: 'Pitch' }).click();
    await page.getByText(/No line-up was submitted for this match/).first().waitFor();
    step(`${label}: the finished match (no line-up) opens on Timeline; "2 - 0 on penalties"; tapping Gus's kick opens his card; Pitch says no line-up was submitted`);

    // 6. The division page's live bar names both teams in full.
    await page.goto(`${site}/${w.division.slug}`, { waitUntil: 'load' });
    const bar = page.getByRole('region', { name: 'Live now' });
    await bar.waitFor();
    const cut = await bar.locator('b.display').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
    assert.deepEqual(cut, [], 'no team name is cut in the live bar');
    await shot(page, `${label}-7-live-bar`);
    step(`${label}: the division page's "Live now" bar shows ${home.short_name} and ${away.short_name} whole`);

    assert.deepEqual(seen, [], `${label}: page errors`);
    evidence.database[label] = { live: byId[matches.live.id], done: byId[matches.done.id], earlier: byId[matches.earlier.id] };
  } catch (failure) {
    if (shots) await page.screenshot({ path: join(shots, `${label}-failure.png`), fullPage: true }).catch(() => {});
    console.error(`failed in ${label}`);
    throw failure;
  } finally {
    await browser.close();
    await patch(`matches?season_id=in.(${w.season.id},${w.old.id})&status=eq.live`, { status: 'completed', period: 'finished', period_started_at: null }).catch(() => {});
    await patch(`divisions?id=eq.${w.division.id}`, { visibility: 'hidden', archived_at: new Date().toISOString() }).catch(() => {});
    if (target.cleanup) await target.cleanup();
  }
}

process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
