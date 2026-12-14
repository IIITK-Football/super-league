#!/usr/bin/env node
// SL-050 R10. Serve the web app and Worker from this checkout against local Supabase first.
// SL_WALKTHROUGH_PORT=5173 node scripts/ui-walkthrough/scorer.mjs local|staging [--shots <folder>]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupFixtures, createFixtures } from '../parity/lib.mjs';
import { walkTarget } from './target.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const targetName = process.argv[2];
assert.ok(['local', 'staging'].includes(targetName), 'usage: node scripts/ui-walkthrough/scorer.mjs local|staging [--shots <folder>]');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const shotIndex = process.argv.indexOf('--shots');
const shots = shotIndex === -1 ? null : process.argv[shotIndex + 1];
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;
if (target.local) {
  const health = await fetch(`${site}/api/health`, { signal: AbortSignal.timeout(5000) });
  assert.equal(health.status, 200, 'Start the local Vite site and Worker in this checkout.');
  assert.equal((await health.json()).environment, 'local', 'The Vite site must use the local Worker.');
}
let pages = 0;

const steps = [];
const listPath = '/workspaces/scorer/live';
const scopedPath = (id) => `/workspaces/scorer/${id}`;
const writePath = '/api/admin/matches/live';

for (const [engine, width] of [['chromium', 320], ['webkit', 390]]) {
  const browser = await playwright[engine].launch();
  const made = { users: [], teams: [], entries: [], players: [], matches: [], news: [] };
  const tag = `score${Date.now().toString(36)}`;

  const openPage = async (who) => {
    // Each page is its own device to the Worker's read limit, as separate phones are.
    pages += 1;
    const context = await browser.newContext({ viewport: { width, height: 820 }, hasTouch: true, isMobile: true, userAgent: `sl-scorer-walkthrough-${engine}-${pages}` });
    await target.prepare(context);
    if (who) await context.addInitScript(([key, session]) => localStorage.setItem(key, session), [target.storageKey, JSON.stringify(who.session)]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    return page;
  };
  const fit = async (page, label) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `Page overflow at ${width}px in ${label}`);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-${width}-${label}.png`) });
  };
  const step = (message) => steps.push(`${engine} ${width}px · ${message}`);

  try {
    const { who, home, away, linked, match } = await createFixtures(db, tag, made);
    const storedMatch = async () => (await db.select('matches',
      `id=eq.${match.id}&select=status,home_score,away_score,home_penalties,away_penalties`))[0];
    const goals = () => db.select('match_events',
      `match_id=eq.${match.id}&kind=eq.goal&voided_at=is.null&select=id,player_id,minute,version`);
    const label = `Score ${home.name} v ${away.name}`;
    const page = await openPage(who.scorer);
    const score = (h, a) => page.getByLabel(`Score ${h} to ${a}`, { exact: true }).waitFor();
    const goal = (team) => page.getByRole('button', { name: `Goal for ${team.name}`, exact: true });
    const visitor = await openPage();
    const awayScorer = await openPage(who.loose);
    await awayScorer.goto(`${site}${listPath}`);
    await awayScorer.getByText(/No match is assigned to you right now/).waitFor();
    await awayScorer.goto(`${site}${scopedPath(match.id)}`);
    await awayScorer.getByText(/You are not assigned to score this match/).waitFor();
    const denied = await awayScorer.request.post(`${site}${writePath}`, {
      headers: { Authorization: `Bearer ${who.loose.token}` },
      data: { match_id: match.id, action: 'score_step', side: 'home', delta: 1 },
    });
    assert.equal(denied.status(), 403);
    assert.equal((await goals()).length, 0);
    step('An unassigned scorer sees an empty list and cannot open or write to the fixture.');

    await page.goto(`${site}${listPath}`);
    const upcoming = page.getByRole('region', { name: 'Upcoming' });
    const assigned = upcoming.getByRole('link', { name: label });
    await assigned.waitFor();
    assert.equal(await upcoming.getByRole('listitem').count(), 1);
    await fit(page, 'assigned-list');
    await assigned.tap();
    assert.equal(new URL(page.url()).pathname, scopedPath(match.id));
    await score(0, 0);
    await goal(home).tap();
    await score(1, 0);
    const [first] = await goals();
    assert.equal(first.player_id, null);
    await visitor.goto(`${site}/matches/${match.id}`);
    await visitor.getByRole('region', { name: 'Score' }).getByText('1 to 0', { exact: true }).waitFor();
    await fit(page, 'unattributed-goal');

    const allMatches = page.getByRole('link', { name: 'All matches' });
    await allMatches.tap();
    await page.getByRole('region', { name: 'Live', exact: true }).getByRole('link', { name: label }).tap();
    await page.getByRole('button', { name: /Add the scorer$/ }).tap();
    const event = page.getByRole('dialog', { name: 'Correct the event' });
    await event.getByRole('button', { name: /^Scorer/ }).tap();
    await page.getByRole('menuitemradio', { name: /Linked$/ }).tap();
    await event.getByLabel('Minute', { exact: true }).fill('12');
    await event.getByRole('button', { name: 'Save correction' }).tap();
    await event.waitFor({ state: 'hidden' });
    const [attributed, extra] = await goals();
    assert.deepEqual(attributed, { id: first.id, player_id: linked.data, minute: 12, version: first.version + 1 });
    assert.equal(extra, undefined);
    assert.equal((await storedMatch()).home_score, 1);
    step('One tap records an unattributed goal publicly, then attribution changes that event without adding a goal.');

    // Since offline scoring a goal recorded without a connection is kept on the phone (shown at once) and sent once
    // the connection returns. (The page's offline service worker means a single request cannot be dropped from here.)
    await page.context().setOffline(true);
    await goal(away).tap();
    await page.getByText(/Saved on this phone/).first().waitFor();
    await score(1, 1);
    assert.equal((await goals()).length, 1, 'nothing reaches the server while offline');
    await page.context().setOffline(false);
    for (let i = 0; i < 60 && (await goals()).length < 2; i += 1) await page.waitForTimeout(500);
    assert.equal((await goals()).length, 2, 'the kept goal is sent once the connection works');
    await fit(page, 'failed-save');
    step('Offline, a goal is kept on this phone and shown at once (1-1) while the database still has one goal; back online it is sent and stored once.');

    await page.getByRole('tab', { name: 'Result' }).tap();
    await page.getByRole('button', { name: 'Final whistle' }).tap();
    const closing = page.getByRole('dialog', { name: 'Final whistle' });
    // Since the shoot-out is recorded kick by kick (shootout.mjs drives the kicks), a level match ends with no totals
    // to type, and the screen opens on the Shoot-out tab.
    await closing.getByRole('button', { name: 'End the match' }).tap();
    await closing.waitFor({ state: 'detached' });
    await page.getByRole('region', { name: 'Shoot-out' }).waitFor();
    assert.equal(await page.getByRole('tab', { name: 'Shoot-out' }).getAttribute('aria-selected'), 'true');
    assert.deepEqual(await storedMatch(), { status: 'completed', home_score: 1, away_score: 1, home_penalties: null, away_penalties: null });
    await fit(page, 'level-full-time');
    await allMatches.tap();
    await page.getByRole('region', { name: 'Recent' }).getByRole('link', { name: label }).waitFor();
    step('A level match ends at the final whistle with no totals typed: it is stored completed 1-1, the Shoot-out tab opens for the kicks, and the match moves to the Recent list.');
  } finally {
    await browser.close();
    await cleanupFixtures(db, made);
  }
}

console.log(JSON.stringify({ site, servedCommit, steps }, null, 2));
