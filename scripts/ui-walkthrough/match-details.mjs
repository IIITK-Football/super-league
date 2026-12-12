#!/usr/bin/env node
// SL-120 R10. Goal detail, missed penalties, substitutions and half time, driven through the real app. Serve the web app
// and Worker from this checkout against local Supabase first.
// SL_WALKTHROUGH_PORT=5173 node scripts/ui-walkthrough/match-details.mjs local|staging [--shots <folder>]
//
// Per engine: an assigned scorer on a phone starts the clock, records a goal and marks it a penalty, records a missed
// penalty and a substitution from a team's more button, and calls half time. The database holds each event and the
// score counts only the goal. A visitor then opens the public match page and sees all of it, with the half-time score.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupFixtures, createFixtures } from '../parity/lib.mjs';
import { walkTarget } from './target.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const targetName = process.argv[2];
assert.ok(['local', 'staging'].includes(targetName), 'usage: node scripts/ui-walkthrough/match-details.mjs local|staging [--shots <folder>]');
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
// A drop-down menu in the sheet: open it by its label, then pick the item whose name matches.
async function choose(scope, page, label, item) {
  await scope.getByRole('button', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('menuitemradio', { name: item }).click();
}
let pages = 0;
for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const browser = await playwright[engine].launch();
  const made = { users: [], teams: [], entries: [], players: [], matches: [], news: [] };
  const tag = `mdx${Date.now().toString(36)}`;
  const step = (message) => steps.push(`${engine} ${width}px · ${message}`);
  const contexts = [];
  const openPage = async (who) => {
    pages += 1;
    const context = await browser.newContext({ viewport: { width, height: 820 }, hasTouch: true, isMobile: engine === 'chromium', userAgent: `sl-match-details-${engine}-${pages}` });
    contexts.push(context);
    await target.prepare(context);
    if (who) await context.addInitScript(([key, session]) => localStorage.setItem(key, session), [target.storageKey, JSON.stringify(who.session)]);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    return page;
  };
  const fit = async (page, label) => {
    let wide = null;
    for (let i = 0; i < 4 && wide !== false; i += 1) {
      if (i) await page.waitForTimeout(500); // let rows that are fading in settle
      wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth
        && [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5).slice(-3)
          .map((el) => `${el.tagName}.${String(el.className).slice(0, 50)} "${(el.textContent || '').slice(0, 30)}" right=${Math.round(el.getBoundingClientRect().right)}`));
    }
    assert.equal(wide, false, `Page overflow at ${width}px in ${label}: ${JSON.stringify(wide)}`);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-${width}-${label}.png`), fullPage: true });
  };

  try {
    const { who, home, away, homeEntry, match } = await createFixtures(db, tag, made);
    // A second home player (for the fixture's account with no player yet), so a substitution has someone to bring on.
    const made_ = await db.as(who.dictator.token)('/rest/v1/rpc/create_player_for_account', { method: 'POST', body: JSON.stringify({ p_user: who.normal.id, p_team_entry_id: homeEntry.id, p_first_name: tag, p_last_name: 'Bench', p_jersey_number: 12, p_position: null, p_overall_rating: null, p_attributes: null, p_image_url: null }) });
    assert.ok(made_.status < 300, `could not create the bench player (${made_.status})`);
    made.players.push(made_.data);
    const bench = { id: made_.data };
    const events = (kind) => db.select('match_events', `match_id=eq.${match.id}&kind=eq.${kind}&voided_at=is.null&select=id,team_id,player_id,assist_player_id,detail,minute`);

    // 1. The scorer starts the clock, records a goal and marks it a penalty.
    const page = await openPage(who.scorer);
    await page.goto(`${site}/workspaces/scorer/${match.id}`);
    await page.getByLabel('Score 0 to 0', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Kick off', exact: true }).tap();
    await page.getByText('Kick-off. The clock is running.').waitFor();
    await page.getByRole('button', { name: `Goal for ${home.name}`, exact: true }).tap();
    await page.getByLabel('Score 1 to 0', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Add scorer' }).tap();
    let sheet = page.getByRole('dialog', { name: 'Correct the event' });
    await choose(sheet, page, 'Scorer', /Linked$/);
    await choose(sheet, page, 'How', 'Penalty');
    await sheet.getByRole('button', { name: 'Save correction' }).tap();
    await sheet.waitFor({ state: 'detached' });
    const [goal] = await events('goal');
    assert.equal(goal?.detail, 'penalty', 'the goal is stored as a penalty');
    step('The scorer starts the clock, records a goal and marks it a penalty in the correction sheet; it is stored with detail penalty.');

    // 2. A missed penalty for the away side, from its more button.
    await page.getByRole('button', { name: `Substitution or missed penalty for ${away.name}` }).tap();
    sheet = page.getByRole('dialog', { name: 'Add an event' });
    await choose(sheet, page, 'Type', 'Missed penalty');
    await choose(sheet, page, 'Taken by', /Away$/);
    await sheet.getByRole('button', { name: 'Record' }).tap();
    await sheet.waitFor({ state: 'detached' });
    assert.equal((await events('penalty_miss')).length, 1, 'the missed penalty is stored');

    // 3. A substitution for the home side.
    await page.getByRole('button', { name: `Substitution or missed penalty for ${home.name}` }).tap();
    sheet = page.getByRole('dialog', { name: 'Add an event' });
    await choose(sheet, page, 'Going off', /Linked$/);
    await choose(sheet, page, 'Coming on', /Bench$/);
    await sheet.getByRole('button', { name: 'Record' }).tap();
    await sheet.waitFor({ state: 'detached' });
    const [sub] = await events('sub');
    assert.equal(sub?.assist_player_id, bench.id, 'the substitution names the player coming on');
    step('From each team’s more button the scorer records a missed penalty (away) and a substitution (home, Linked off, Bench on); both are stored.');

    // 4. Half time.
    await page.getByRole('button', { name: 'Half time', exact: true }).tap();
    await page.getByText('Half time.').waitFor();
    assert.equal((await events('half_time')).length, 1, 'half time is stored as one event');
    const [score] = await db.select('matches', `id=eq.${match.id}&select=home_score,away_score,minute`);
    assert.deepEqual(score, { home_score: 1, away_score: 0, minute: 'HT' }, 'only the goal counts');
    await page.getByRole('tab', { name: /^Events/ }).tap();
    await page.getByRole('list').filter({ hasText: 'Half time' }).first().waitFor();
    await fit(page, 'scorer');
    step('Half time stores one half_time event; the score stays 1-0 (the miss and the substitution count for nothing).');

    // 5. A visitor sees all of it on the public match page.
    const visitor = await openPage(null);
    await visitor.goto(`${site}/matches/${match.id}`);
    const timeline = visitor.getByRole('list', { name: 'Match events' });
    await timeline.waitFor();
    const text = await timeline.innerText();
    for (const part of ['Goal · Penalty', 'Missed penalty', 'Substitution', 'Bench']) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `the public timeline shows ${part}`);
    assert.match(text, /Live · half time/i);
    assert.match(text, /Half time · 1 - 0/i);
    await fit(visitor, 'public');
    step('A visitor opens the match page: the penalty goal, the missed penalty, the substitution (on and off) and "Half time · 1 - 0" are shown, with no sideways scroll.');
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
