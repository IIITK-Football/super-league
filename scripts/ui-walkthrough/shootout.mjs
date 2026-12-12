#!/usr/bin/env node
// SL-121 R10. A penalty shoot-out kick by kick, driven through the real app. Serve the web app and Worker from this
// checkout against local Supabase first.
// SL_WALKTHROUGH_PORT=5173 node scripts/ui-walkthrough/shootout.mjs local|staging [--shots <folder>]
//
// Per engine: an assigned scorer on a phone ends a level match, records a scored kick (home) and a missed kick (away),
// goes offline and records the home side's second kick (queued on the phone, the count shown at once), comes back
// online (the kick is sent), then corrects the away kick to scored. The database holds each kick, the totals follow
// them and the score is unchanged. A visitor then opens the public match page and sees the totals and the marks.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupFixtures, createFixtures } from '../parity/lib.mjs';
import { walkTarget } from './target.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const targetName = process.argv[2];
assert.ok(['local', 'staging'].includes(targetName), 'usage: node scripts/ui-walkthrough/shootout.mjs local|staging [--shots <folder>]');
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

const steps = [];
async function choose(scope, page, label, item) {
  await scope.getByRole('button', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('menuitemradio', { name: item }).click();
}
const until = async (check, label, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 400));
  }
};
let pages = 0;
for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const browser = await playwright[engine].launch();
  const made = { users: [], teams: [], entries: [], players: [], matches: [], news: [] };
  const tag = `sox${Date.now().toString(36)}`;
  const step = (message) => steps.push(`${engine} ${width}px · ${message}`);
  const contexts = [];
  const openPage = async (who) => {
    pages += 1;
    const context = await browser.newContext({ viewport: { width, height: 820 }, hasTouch: true, isMobile: engine === 'chromium', userAgent: `sl-shootout-${engine}-${pages}` });
    contexts.push(context);
    await target.prepare(context);
    if (who) await context.addInitScript(([key, session]) => localStorage.setItem(key, session), [target.storageKey, JSON.stringify(who.session)]);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    return { page, context };
  };
  const fit = async (page, label) => {
    let wide = null;
    for (let i = 0; i < 4 && wide !== false; i += 1) {
      if (i) await page.waitForTimeout(500);
      wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth
        && [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5).slice(-3)
          .map((el) => `${el.tagName}.${String(el.className).slice(0, 50)} "${(el.textContent || '').slice(0, 30)}" right=${Math.round(el.getBoundingClientRect().right)}`));
    }
    assert.equal(wide, false, `Page overflow at ${width}px in ${label}: ${JSON.stringify(wide)}`);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-${width}-${label}.png`), fullPage: true });
  };

  try {
    const { who, home, away, homeEntry, match } = await createFixtures(db, tag, made);
    // A second home player, so the home side's second kick has its own taker.
    const made_ = await db.as(who.dictator.token)('/rest/v1/rpc/create_player_for_account', { method: 'POST', body: JSON.stringify({ p_user: who.normal.id, p_team_entry_id: homeEntry.id, p_first_name: tag, p_last_name: 'Bench', p_jersey_number: 12, p_position: null, p_overall_rating: null, p_attributes: null, p_image_url: null }) });
    assert.ok(made_.status < 300, `could not create the bench player (${made_.status})`);
    made.players.push(made_.data);
    const kicks = () => db.select('match_events', `match_id=eq.${match.id}&kind=eq.shootout_kick&voided_at=is.null&select=id,team_id,player_id,kick_order,kick_scored&order=team_id,kick_order`);
    const result = async () => (await db.select('matches', `id=eq.${match.id}&select=home_score,away_score,home_penalties,away_penalties,status`))[0];

    // 1. The scorer ends the level match; the Shoot-out panel appears.
    const { page, context } = await openPage(who.scorer);
    await page.goto(`${site}/workspaces/scorer/${match.id}`);
    await page.getByLabel('Score 0 to 0', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Result' }).tap();
    await page.getByRole('button', { name: 'Final whistle' }).tap();
    let sheet = page.getByRole('dialog', { name: 'Final whistle' });
    await sheet.getByText(/record a shoot-out kick by kick/).waitFor();
    await sheet.getByRole('button', { name: 'End the match' }).tap();
    await sheet.waitFor({ state: 'detached' });
    const panel = page.getByRole('region', { name: 'Shoot-out' });
    await panel.waitFor();
    step('The scorer ends the level match at the final whistle (no totals to type); the Shoot-out panel appears.');

    // 2. Home kick 1 scored, away kick 1 missed.
    const kick = async (team, taker, mark) => {
      await panel.getByRole('button', { name: `Next kick for ${team.name}` }).tap();
      const s = page.getByRole('dialog', { name: 'Record a kick' });
      await choose(s, page, 'Taken by', taker);
      await s.getByRole('radio', { name: mark }).tap();
      await s.getByRole('button', { name: 'Record' }).tap();
      await s.waitFor({ state: 'detached' });
    };
    await kick(home, /Linked$/, 'Scored');
    await panel.getByText(/Kick (scored|missed)\./).waitFor();
    await kick(away, /Away$/, 'Missed');
    await until(async () => (await kicks()).length === 2, 'two kicks stored');
    assert.deepEqual(await result(), { home_score: 0, away_score: 0, home_penalties: 1, away_penalties: 0, status: 'completed' }, 'the totals follow the kicks; the score is unchanged');
    step('The scorer records a scored kick for the home side and a missed kick for the away side; both are stored, the totals are 1-0 and the score stays 0-0.');

    // 3. Offline: the home side's second kick is kept on the phone and shown at once, then sent when back online.
    await context.setOffline(true);
    await kick(home, /Bench$/, 'Scored');
    await panel.getByText('Saved on this phone. It is sent when the connection returns.').waitFor();
    await panel.getByText('2–0').waitFor();
    assert.equal((await kicks()).length, 2, 'nothing reaches the server while offline');
    await fit(page, 'offline');
    await context.setOffline(false);
    await until(async () => (await kicks()).length === 3, 'the queued kick sent');
    assert.deepEqual((await kicks()).filter((k) => k.team_id === home.id).map((k) => k.kick_order), [1, 2], 'the offline kick takes the second turn');
    assert.equal((await result()).home_penalties, 2);
    step('Offline, the scorer records the home side’s second kick: it is kept on the phone and the panel shows 2–0 at once; nothing reaches the server. Back online, it is sent as kick 2 and the totals are 2-0.');

    // 4. Correct the away kick: it went in after all.
    await page.getByRole('button', { name: new RegExp(`^${away.name} kick 1: .*missed\\. Correct$`) }).tap();
    sheet = page.getByRole('dialog', { name: 'Correct the kick' });
    await sheet.getByRole('radio', { name: 'Scored' }).tap();
    await sheet.getByRole('button', { name: 'Save correction' }).tap();
    await sheet.waitFor({ state: 'detached' });
    await until(async () => (await result()).away_penalties === 1, 'the corrected totals');
    assert.deepEqual(await result(), { home_score: 0, away_score: 0, home_penalties: 2, away_penalties: 1, status: 'completed' });
    await panel.getByText('2–1').waitFor();
    await fit(page, 'scorer');
    step('The scorer opens the away kick from its mark and corrects it to scored; the totals become 2-1 in the database and on the panel.');

    // 5. A visitor sees the totals and the marks on the public match page.
    const { page: visitor } = await openPage(null);
    await visitor.goto(`${site}/matches/${match.id}`);
    const timeline = visitor.getByRole('list', { name: 'Match events' });
    await timeline.waitFor();
    assert.match(await timeline.innerText(), /Penalties · 2 - 1/i);
    const homeKicks = await visitor.getByRole('list', { name: `${home.name} kicks` }).getByRole('listitem').allInnerTexts();
    const awayKicks = await visitor.getByRole('list', { name: `${away.name} kicks` }).getByRole('listitem').allInnerTexts();
    assert.equal(homeKicks.length, 2);
    assert.equal(awayKicks.length, 1);
    assert.equal(await visitor.locator('[data-testid="timeline-goal"]').count(), 0, 'a kick is never shown as a goal');
    await visitor.getByText(/2 - 1 on penalties/).waitFor();
    await fit(visitor, 'public');
    if (shots) {
      await visitor.getByRole('region', { name: 'Score' }).screenshot({ path: join(shots, `${engine}-${width}-public-score.png`) });
      await timeline.screenshot({ path: join(shots, `${engine}-${width}-public-timeline.png`) });
    }
    step('A visitor opens the match page: "2 - 1 on penalties" under the score, "Penalties · 2 - 1" in the timeline, two marks for the home side and one for the away side, no goal rows, no sideways scroll.');
  } catch (error) {
    if (shots) for (const [i, c] of contexts.entries()) for (const p of c.pages()) await p.screenshot({ path: join(shots, `${engine}-failure-${i}.png`) }).catch(() => {});
    throw error;
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    await browser.close();
    await cleanupFixtures(db, made);
  }
  if (target.cleanup) await target.cleanup();
}

console.log(JSON.stringify({ site, servedCommit, steps }, null, 2));
