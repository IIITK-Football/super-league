#!/usr/bin/env node
// SL-122 R10. The match clock in seconds with periods, injury time and extra time, driven through the real app. Serve
// the web app and Worker from this checkout against local Supabase first.
// SL_WALKTHROUGH_PORT=5173 node scripts/ui-walkthrough/match-clock.mjs local|staging [--shots <folder>]
//
// Per engine: an assigned scorer on a phone sets a 2-minute half and kicks off; a visitor's match page shows the 1st
// half and a clock that ticks each second. The scorer corrects the clock two minutes on (injury time, 2+mm:ss on both
// screens) and calls half time (the half time event at 2+1). Offline, the scorer starts the 2nd half: it is kept on
// the phone and the clock runs at once; back online it is sent and the database's period starts at the second it was
// pressed, not when it arrived. At a level full time the scorer chooses extra time then penalties (1-minute halves),
// plays both halves of extra time and lands on penalties, with the shoot-out panel shown.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupFixtures, createFixtures } from '../parity/lib.mjs';
import { walkTarget } from './target.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const targetName = process.argv[2];
assert.ok(['local', 'staging'].includes(targetName), 'usage: node scripts/ui-walkthrough/match-clock.mjs local|staging [--shots <folder>]');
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
const until = async (check, label, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 400));
  }
};
const seconds = (text) => {
  const m = /^(\d+)(?:\+(\d+))?:(\d+)$/.exec(text.trim());
  assert.ok(m, `not a clock: ${text}`);
  return m[2] === undefined ? Number(m[1]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]) * 60 + Number(m[3]);
};
let pages = 0;
for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const browser = await playwright[engine].launch();
  const made = { users: [], teams: [], entries: [], players: [], matches: [], news: [] };
  const tag = `clk${Date.now().toString(36)}`;
  const step = (message) => steps.push(`${engine} ${width}px · ${message}`);
  const contexts = [];
  const openPage = async (who) => {
    pages += 1;
    const context = await browser.newContext({ viewport: { width, height: 820 }, hasTouch: true, isMobile: engine === 'chromium', userAgent: `sl-clock-${engine}-${pages}` });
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
    const { who, match } = await createFixtures(db, tag, made);
    const row = async () => (await db.select('matches', `id=eq.${match.id}&select=status,period,half_minutes,extra_half_minutes,after_level,period_started_at,period_elapsed_seconds,minute`))[0];
    const { page, context } = await openPage(who.scorer);
    const clockRegion = page.getByRole('region', { name: 'Clock' });
    const scorerClock = page.getByTestId('scorer-clock');
    const tap = async (name) => { await clockRegion.getByRole('button', { name }).tap(); };
    const { page: visitor } = await openPage(null);
    const visit = async () => { await visitor.goto(`${site}/matches/${match.id}`); await visitor.getByRole('region', { name: 'Score' }).waitFor(); };
    const visitorClock = visitor.getByTestId('match-clock');

    // 1. A 2-minute half, kick-off; the visitor's clock ticks each second.
    await page.goto(`${site}/workspaces/scorer/${match.id}`);
    await clockRegion.waitFor();
    await clockRegion.getByLabel('Half (min)').fill('2');
    await tap('Kick off');
    await until(async () => (await row()).period === 'first_half', 'the first half in the database');
    assert.equal((await row()).half_minutes, 2);
    await tap('Undo kickoff');
    await page.getByRole('dialog', { name: 'Undo kickoff' }).getByRole('button', { name: 'Confirm undo' }).tap();
    await until(async () => (await row()).status === 'scheduled', 'undo returns the fixture to Scheduled');
    const undone = await row();
    assert.equal(undone.period, 'not_started');
    assert.equal(undone.period_started_at, null);
    await visit();
    assert.equal(await visitorClock.count(), 0, 'the public page no longer shows a live clock');
    step('The scorer undid an eventless kickoff and the public page returned to its scheduled state.');

    await db.insert('user_roles', { user_id: who.normal.id, role: 'referee' });
    await db.insert('referee_assignments', { user_id: who.normal.id, match_id: match.id });
    const { page: referee } = await openPage(who.normal);
    await referee.goto(`${site}/workspaces/referee/${match.id}`);
    await referee.getByRole('button', { name: 'Kick off' }).tap();
    await referee.getByRole('button', { name: 'Undo kickoff' }).tap();
    await referee.getByRole('dialog', { name: 'Undo kickoff' }).getByRole('button', { name: 'Confirm undo' }).tap();
    await until(async () => (await row()).status === 'scheduled', 'the assigned referee also undoes kickoff');
    await page.reload();
    await tap('Kick off');
    await until(async () => (await row()).period === 'first_half', 'a fresh kickoff');
    assert.equal((await row()).half_minutes, 2, 'the new kickoff keeps the selected half length');
    step('The assigned referee also undid kickoff. The scorer then started a fresh clock on the same fixture.');

    await visit();
    const first = await visitorClock.textContent();
    await visitor.waitForTimeout(2200);
    const later = await visitorClock.textContent();
    const gap = seconds(later) - seconds(first);
    assert.ok(gap >= 2 && gap <= 3, `the clock ticks each second (${first} then ${later})`);
    assert.match(await visitor.getByRole('region', { name: 'Score' }).innerText(), /1st half/i);
    await fit(visitor, 'public-first-half');
    if (shots) await visitor.getByRole('region', { name: 'Score' }).screenshot({ path: join(shots, `${engine}-${width}-public-score.png`) });
    step(`The scorer sets a 2-minute half and kicks off; the database is in the first half of 2 minutes. The visitor's header shows "1st half" and a clock that ticks each second (${first} then ${later}), with no sideways scroll.`);

    // 2. Two minutes on: injury time on both screens; half time at 2+1.
    await tap('One minute on');
    await clockRegion.getByText('Clock corrected.').waitFor();
    await tap('One minute on');
    await until(async () => Number((await row()).period_elapsed_seconds) >= 120, 'the clock corrected past the half');
    await until(async () => /^2\+00:\d\d$/.test((await scorerClock.textContent()).trim()), 'injury time on the scorer');
    await visit();
    assert.match(await visitorClock.textContent(), /^2\+00:\d\d$/, 'injury time on the visitor');
    await fit(page, 'scorer-injury');
    await tap('Half time');
    await until(async () => (await row()).period === 'half_time', 'half time');
    const [ht] = await db.select('match_events', `match_id=eq.${match.id}&kind=eq.half_time&voided_at=is.null&select=minute,added_minute`);
    assert.deepEqual(ht, { minute: 2, added_minute: 1 });
    await visit();
    assert.match(await visitor.getByRole('region', { name: 'Score' }).innerText(), /half time/i);
    assert.equal(await visitorClock.count(), 0, 'no clock shows at half time');
    step('The scorer corrects the clock two minutes on: both screens run into injury time (2+00:ss). Half time stops the clock and records the half time event at 2+1; the visitor sees "Half time" with no clock.');

    // 3. Offline: the 2nd half starts on the phone, and the database takes the second it was pressed.
    await context.setOffline(true);
    const pressed = Date.now();
    await tap('Start the 2nd half');
    await clockRegion.getByText('Saved on this phone. It is sent when the connection returns.').waitFor();
    await until(async () => /^0[2-3]:\d\d$/.test((await scorerClock.textContent()).trim()), 'the second half running on the phone');
    assert.equal((await row()).period, 'half_time', 'nothing reaches the server while offline');
    await page.waitForTimeout(4000);
    await context.setOffline(false);
    await until(async () => (await row()).period === 'second_half', 'the queued start sent', 30000);
    const startedAt = Date.parse((await row()).period_started_at);
    assert.ok(Math.abs(startedAt - pressed) < 2500, `the 2nd half starts when it was pressed (${startedAt - pressed} ms off), not when it arrived`);
    step(`Offline, the scorer starts the 2nd half: it is kept on the phone and its clock runs from 02:00 at once, while the database stays at half time. Back online after 4 s it is sent, and the database's 2nd half starts ${Math.round((startedAt - pressed) / 100) / 10} s from the press, not when it arrived.`);

    // 4. A level full time: extra time then penalties, 1-minute halves, through to penalties.
    await tap('Full time');
    await until(async () => (await row()).period === 'full_time_pending', 'full time');
    await tap(/Level at full time/);
    const sheet = page.getByRole('dialog', { name: 'Level: what next?' });
    await sheet.getByRole('button', { name: /^What follows/ }).click();
    await page.getByRole('menuitemradio', { name: 'Extra time, then penalties' }).click();
    await sheet.getByLabel('Each half of extra time (minutes)').fill('1');
    await sheet.getByRole('button', { name: 'Go on' }).tap();
    await sheet.waitFor({ state: 'detached' });
    await until(async () => (await row()).period === 'extra_first', 'extra time');
    assert.deepEqual(await row().then((r) => [r.extra_half_minutes, r.after_level]), [1, 'extra_time_then_penalties']);
    for (const [button, period] of [['Kick off extra time', 'extra_first'], ['Half time in extra time', 'extra_break'],
      ['Start the 2nd half of extra time', 'extra_second'], ['End of extra time', 'penalties']]) {
      await tap(button);
      await until(async () => (await row()).period === period && (period !== 'extra_first' || (await row()).period_started_at), `${button}`);
      if (period === 'extra_second') {
        await until(async () => /^0?5:\d\d$|^05:\d\d$/.test((await scorerClock.textContent()).trim()), 'extra time counting from 05:00');
      }
    }
    await page.getByRole('region', { name: 'Shoot-out' }).waitFor();
    await fit(page, 'scorer-penalties');
    await visit();
    assert.match(await visitor.getByRole('region', { name: 'Score' }).innerText(), /penalties/i);
    step('At a level full time the scorer chooses "Extra time, then penalties" with 1-minute halves; kicks off extra time, calls its break, starts its second half (the clock reads from 05:00) and ends it level: the database goes straight to penalties, the Shoot-out panel appears and the visitor sees "Penalties".');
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
