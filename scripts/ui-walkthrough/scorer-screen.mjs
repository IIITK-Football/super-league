#!/usr/bin/env node
// SL-123 R10. The scorer records a match from one phone screen, driven through the real app. Serve the web app and
// Worker from this checkout against local Supabase first.
// SL_WALKTHROUGH_PORT=5173 node scripts/ui-walkthrough/scorer-screen.mjs local|staging [--shots <folder>]
//
// Per engine, on a phone 740px tall: an assigned scorer opens the match. The score bar, the kick-off button and both
// teams' Goal buttons are in the first screen; the tabs are Live, Events and Result (no Shoot-out before penalties)
// and there is no Final whistle on Live. The scorer kicks off, records a goal with one tap and undoes it, then books
// a yellow card from Live (the picker shows the player) and undoes that too; the database keeps neither. A second
// goal stays, the Events tab counts it, and after a scroll the score bar is still in view with the ticking clock.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupFixtures, createFixtures } from '../parity/lib.mjs';
import { walkTarget } from './target.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const targetName = process.argv[2];
assert.ok(['local', 'staging'].includes(targetName), 'usage: node scripts/ui-walkthrough/scorer-screen.mjs local|staging [--shots <folder>]');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const shotIndex = process.argv.indexOf('--shots');
const shots = shotIndex === -1 ? null : process.argv[shotIndex + 1];
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;
if (target.local) {
  const health = await fetch(`${site}/api/health`, { signal: AbortSignal.timeout(5000) });
  assert.equal(health.status, 200, 'Start the local Vite site and Worker in this checkout.');
}

const HEIGHT = 740;
const steps = [];
const until = async (check, label, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 400));
  }
};
for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const browser = await playwright[engine].launch();
  const made = { users: [], teams: [], entries: [], players: [], matches: [], news: [] };
  const tag = `one${Date.now().toString(36)}`;
  const step = (message) => steps.push(`${engine} ${width}px · ${message}`);
  const context = await browser.newContext({ viewport: { width, height: HEIGHT }, hasTouch: true, isMobile: engine === 'chromium' });
  const fit = async (page, label) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(wide, false, `Page overflow at ${width}px in ${label}`);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-${width}-${label}.png`) });
  };
  const inFirstScreen = async (locator, label) => {
    const box = await locator.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= HEIGHT, `${label} is in the first screen (bottom ${box && Math.round(box.y + box.height)} of ${HEIGHT})`);
  };
  try {
    const { who, match, home, away } = await createFixtures(db, tag, made);
    const events = async () => db.select('match_events', `match_id=eq.${match.id}&voided_at=is.null&select=kind,team_id,player_id`);
    await target.prepare(context);
    await context.addInitScript(([key, session]) => localStorage.setItem(key, session), [target.storageKey, JSON.stringify(who.scorer.session)]);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const record = page.getByRole('region', { name: 'Record' });

    // 1. The first screen.
    await page.goto(`${site}/workspaces/scorer/${match.id}`);
    await page.getByRole('region', { name: 'Clock' }).waitFor();
    assert.deepEqual(await page.getByRole('tab').allTextContents(), ['Live', 'Events', 'Result']);
    assert.equal(await page.getByRole('button', { name: 'Final whistle' }).count(), 0);
    await inFirstScreen(page.getByRole('region', { name: 'Score' }), 'the score bar');
    await inFirstScreen(page.getByRole('button', { name: 'Kick off' }), 'the kick-off button');
    await inFirstScreen(page.getByRole('button', { name: `Goal for ${home.name}` }), 'Goal for the home team');
    await inFirstScreen(page.getByRole('button', { name: `Goal for ${away.name}` }), 'Goal for the away team');
    await fit(page, 'first-screen');
    step(`The scorer opens the match: the score bar, "Kick off" and both teams' Goal are in the first ${HEIGHT}px; the tabs are Live, Events and Result, and Live has no Final whistle. No sideways scroll.`);

    // 2. Kick-off, a goal and its Undo.
    await page.getByRole('button', { name: 'Kick off' }).tap();
    await until(async () => (await db.select('matches', `id=eq.${match.id}&select=period`))[0].period === 'first_half', 'kick-off');
    await page.getByRole('button', { name: `Goal for ${home.name}` }).tap();
    await until(async () => (await events()).some((e) => e.kind === 'goal'), 'the goal in the database');
    await record.getByRole('button', { name: 'Undo' }).tap();
    await until(async () => !(await events()).some((e) => e.kind === 'goal'), 'the goal undone');
    step('The scorer kicks off, records a goal with one tap and taps Undo: the database keeps no goal.');

    // 3. A card from Live, with the player picked, and its Undo.
    await page.getByRole('button', { name: `Card for ${away.name}` }).tap();
    const sheet = page.getByRole('dialog', { name: 'Add an event' });
    await sheet.waitFor();
    await sheet.getByRole('button', { name: /^Player/ }).tap();
    await page.getByRole('menuitemradio').filter({ hasNotText: 'Choose a player' }).first().tap();
    if (shots) await sheet.screenshot({ path: join(shots, `${engine}-${width}-card-sheet.png`) });
    await sheet.getByRole('button', { name: 'Record' }).tap();
    await sheet.waitFor({ state: 'detached' });
    await until(async () => (await events()).some((e) => e.kind === 'yellow' && e.team_id === away.id && e.player_id), 'the yellow card in the database');
    await fit(page, 'after-card');
    await record.getByRole('button', { name: 'Undo' }).tap();
    await until(async () => !(await events()).some((e) => e.kind === 'yellow'), 'the card undone');
    step(`The scorer books a yellow card for ${away.name} from Live, picking the player in the sheet: the database has the card with its player. Undo removes it.`);

    // 4. A goal that stays; Events counts it; the bar stays in view.
    await page.getByRole('button', { name: `Goal for ${away.name}` }).tap();
    await until(async () => (await events()).filter((e) => e.kind === 'goal').length === 1, 'the second goal');
    await page.getByRole('tab', { name: 'Events · 1' }).waitFor();
    await page.mouse.wheel(0, 600);
    await page.evaluate(() => window.scrollBy(0, 600));
    await page.waitForTimeout(300);
    await inFirstScreen(page.getByRole('region', { name: 'Score' }), 'the score bar after a scroll');
    const a = await page.getByTestId('scorer-clock').textContent();
    await page.waitForTimeout(2200);
    const b = await page.getByTestId('scorer-clock').textContent();
    assert.notEqual(a, b, 'the bar clock ticks');
    await page.getByRole('tab', { name: 'Events · 1' }).tap();
    await page.getByRole('button', { name: /Scorer not known yet/ }).waitFor();
    await page.waitForTimeout(600);
    await fit(page, 'events');
    step(`A goal for ${away.name} stays: the Events tab reads "Events · 1" and lists it to attribute. After a scroll the score bar is still in view and its clock ticks (${a} then ${b}).`);
  } finally {
    await context.close().catch(() => {});
    await browser.close();
    await cleanupFixtures(db, made);
  }
  if (target.cleanup) await target.cleanup();
}

console.log(JSON.stringify({ site, servedCommit, steps }, null, 2));
