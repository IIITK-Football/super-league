#!/usr/bin/env node
// SL-050 R10. Serve the web app and Worker from this checkout against local Supabase first.
// SL_WALKTHROUGH_PORT=5173 node scripts/ui-walkthrough/scorer.mjs local [--shots <folder>]
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupFixtures, createFixtures, localProblems, serverApi } from '../parity/lib.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const port = Number(process.env.SL_WALKTHROUGH_PORT ?? 5173);
assert.equal(process.argv[2], 'local', 'Run the scorer walkthrough against the local stack.');
assert.ok(Number.isInteger(port) && port > 0 && port < 65536, 'Use a valid local Vite port.');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const site = `http://127.0.0.1:${port}`;
const shotIndex = process.argv.indexOf('--shots');
const shots = shotIndex === -1 ? null : process.argv[shotIndex + 1];
if (shots) mkdirSync(shots, { recursive: true });

const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: root, encoding: 'utf8' });
if (status.status !== 0) throw new Error('Local Supabase must be running.');
const keys = JSON.parse(status.stdout.slice(status.stdout.indexOf('{')));
const problems = localProblems(keys, readFileSync(join(root, 'api/.dev.vars'), 'utf8'));
assert.deepEqual(problems, []);
const db = serverApi({ url: keys.API_URL, secretKey: keys.SECRET_KEY, publishableKey: keys.PUBLISHABLE_KEY });
const health = await fetch(`${site}/api/health`, { signal: AbortSignal.timeout(5000) });
assert.equal(health.status, 200, 'Start the local Vite site and Worker in this checkout.');
assert.equal((await health.json()).environment, 'local', 'The Vite site must use the local Worker.');
const servedCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

const steps = [];
const listPath = '/workspaces/scorer/live';
const scopedPath = (id) => `/workspaces/scorer/${id}`;
const writePath = '/api/admin/matches/live';
const getMatch = (response, id) => new URL(response.url()).pathname === `/api/scorer/matches/${id}`
  && response.request().method() === 'GET' && response.status() === 200;

for (const [engine, width] of [['chromium', 320], ['webkit', 390]]) {
  const browser = await playwright[engine].launch();
  const made = { users: [], teams: [], entries: [], players: [], matches: [], news: [] };
  const tag = `score${Date.now().toString(36)}`;

  const openPage = async (who) => {
    const context = await browser.newContext({ viewport: { width, height: 820 }, hasTouch: true, isMobile: true });
    if (who) await context.addInitScript((session) => localStorage.setItem('sb-127-auth-token', session), JSON.stringify(who.session));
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
    assert.equal(await upcoming.getByRole('link').count(), 1);
    await fit(page, 'assigned-list');
    await assigned.tap();
    assert.equal(new URL(page.url()).pathname, scopedPath(match.id));
    await score(0, 0);
    await goal(home).tap();
    await score(1, 0);
    const [first] = await goals();
    assert.equal(first.player_id, null);
    await visitor.goto(`${site}/matches/${match.id}`);
    await visitor.getByRole('region', { name: 'Score' }).getByText('1 - 0', { exact: true }).waitFor();
    await fit(page, 'unattributed-goal');

    const allMatches = page.getByRole('link', { name: 'All matches' });
    await allMatches.tap();
    await page.getByRole('region', { name: 'Live', exact: true }).getByRole('link', { name: label }).tap();
    await page.getByRole('button', { name: /Add the scorer$/ }).tap();
    const event = page.getByRole('dialog', { name: 'Correct the event' });
    await event.getByLabel('Scorer', { exact: true }).selectOption(linked.data);
    await event.getByLabel('Minute', { exact: true }).fill('12');
    await event.getByRole('button', { name: 'Save correction' }).tap();
    await event.waitFor({ state: 'hidden' });
    const [attributed, extra] = await goals();
    assert.deepEqual(attributed, { id: first.id, player_id: linked.data, minute: 12, version: first.version + 1 });
    assert.equal(extra, undefined);
    assert.equal((await storedMatch()).home_score, 1);
    step('One tap records an unattributed goal publicly, then attribution changes that event without adding a goal.');

    await page.route(`**${writePath}`, (route) => route.abort('failed'), { times: 1 });
    const refreshed = page.waitForResponse((response) => getMatch(response, match.id));
    await goal(away).tap();
    await page.getByRole('alert').filter({ hasText: 'The change was not saved. Check your connection and try again.' }).waitFor();
    await refreshed;
    await score(1, 0);
    assert.equal((await goals()).length, 1);
    await fit(page, 'failed-save');
    await goal(away).tap();
    await score(1, 1);
    step('A dropped goal request shows an error, rereads the accepted score and can be retried once.');

    await page.getByRole('button', { name: 'Final whistle' }).tap();
    const closing = page.getByRole('dialog', { name: 'Final whistle' });
    await closing.getByText('Decided by a penalty shootout', { exact: true }).tap();
    const increase = (dialog, team) => dialog.getByRole('button', { name: `${team.name} penalties: one more` }).tap();
    for (let n = 0; n < 4; n += 1) await increase(closing, home);
    for (let n = 0; n < 3; n += 1) await increase(closing, away);
    await closing.getByRole('button', { name: 'End the match' }).tap();
    await page.getByText('4–3 pens', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Correct the result' }).tap();
    const correction = page.getByRole('dialog', { name: 'Correct the result' });
    await increase(correction, home);
    await correction.getByRole('button', { name: 'Save the result' }).tap();
    await page.getByText('5–3 pens', { exact: true }).waitFor();
    assert.deepEqual(await storedMatch(), { status: 'completed', home_score: 1, away_score: 1, home_penalties: 5, away_penalties: 3 });
    await visitor.reload();
    await visitor.getByRole('region', { name: 'Score' }).getByText(/5 - 3 on penalties/).waitFor();
    await fit(page, 'corrected-shootout');
    await allMatches.tap();
    await page.getByRole('region', { name: 'Recent' }).getByRole('link', { name: label }).waitFor();
    step('A level match ends on penalties and accepts a shootout correction after full time, visible in the public result and Recent list.');
  } finally {
    await browser.close();
    await cleanupFixtures(db, made);
  }
}

console.log(JSON.stringify({ site, servedCommit, steps }, null, 2));
