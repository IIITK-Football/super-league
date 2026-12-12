#!/usr/bin/env node
// SL-125 R10. The referee role through the real app. Serve the web app and Worker from this checkout first (local:
// against local Supabase; SL_STREAM picks a stream stack).
// node scripts/ui-walkthrough/referee.mjs local|staging [--shots <folder>]
//
// Per engine and phone width: a dictator opens People → Referees, finds an account with no grants and makes it the
// referee of one match. That account, on a phone, lands on its matches, opens the match: the score (read only), the
// clock and Yellow and Red for each team fit the first screen, with no goal, substitution or result control. It kicks
// off, books a yellow with two taps, calls half time, loses the connection and books a red (kept on the phone), gets
// the connection back (the red is sent), starts the second half and calls full time: the screen leaves the result to
// the scorer. The live route refuses the referee a goal and the final whistle, and a normal account is sent away from
// the referee workspace. A visitor sees both cards on the public match page, and the scorer ends the match.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupFixtures, createFixtures } from '../parity/lib.mjs';
import { walkTarget } from './target.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const targetName = process.argv[2];
assert.ok(['local', 'staging'].includes(targetName), 'usage: node scripts/ui-walkthrough/referee.mjs local|staging [--shots <folder>]');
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
let pages = 0;
for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const browser = await playwright[engine].launch();
  const made = { users: [], teams: [], entries: [], players: [], matches: [], news: [] };
  const tag = `ref${Date.now().toString(36)}`;
  const step = (message) => steps.push(`${engine} ${width}px · ${message}`);
  const contexts = [];
  const openPage = async (who, name) => {
    pages += 1;
    const context = await browser.newContext({ viewport: { width, height: HEIGHT }, hasTouch: true, isMobile: engine === 'chromium', userAgent: `sl-referee-${engine}-${pages}` });
    contexts.push(context);
    await target.prepare(context);
    if (who) await context.addInitScript(([key, session]) => localStorage.setItem(key, session), [target.storageKey, JSON.stringify(who.session)]);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.label = name;
    return page;
  };
  const fit = async (page, label) => {
    let wide = null;
    for (let i = 0; i < 4 && wide !== false; i += 1) {
      if (i) await page.waitForTimeout(400);
      wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth
        && [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5).slice(-3)
          .map((el) => `${el.tagName}.${String(el.className).slice(0, 50)} right=${Math.round(el.getBoundingClientRect().right)}`));
    }
    assert.equal(wide, false, `Page overflow at ${width}px in ${label}: ${JSON.stringify(wide)}`);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-${width}-${label}.png`) });
  };
  const inFirstScreen = async (locator, label) => {
    const box = await locator.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= HEIGHT, `${label} is in the first screen (bottom ${box && Math.round(box.y + box.height)} of ${HEIGHT})`);
  };

  try {
    const { who, match, home, away, linked, awayPlayer, season } = await createFixtures(db, tag, made);
    // The person who becomes the referee: an account with no grant yet.
    const referee = await db.account(`sl-check-${tag}-referee@iiitkottayam.ac.in`);
    made.users.push(referee.id);
    await db.call('/rest/v1/user_profiles', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ id: referee.id, email: referee.email, real_name: `${tag} Referee`, nickname: `ref-${tag}`.slice(0, 20) }) });
    const cards = async () => db.select('match_events', `match_id=eq.${match.id}&kind=in.(yellow,red)&voided_at=is.null&select=kind,team_id,player_id`);
    const period = async () => (await db.select('matches', `id=eq.${match.id}&select=period`))[0].period;
    const [division] = await db.select('divisions', `id=eq.${season.division_id}&select=name`);
    const [seasonRow] = await db.select('seasons', `id=eq.${season.id}&select=name`);

    // 1. The dictator makes the account the referee of this one match.
    const boss = await openPage(who.dictator, 'dictator');
    await boss.goto(`${site}/dictator/club/people#referees`);
    const panel = boss.getByRole('region', { name: 'Assign a referee' });
    await panel.waitFor();
    await panel.getByLabel('Find referee').fill(`${tag} Referee`);
    const choose = async (label, item) => {
      const control = panel.getByRole('button', { name: new RegExp(`^${label}`) });
      await until(async () => !(await control.isDisabled()), `${label} enabled`);
      await control.click();
      await boss.getByRole('menuitemradio', { name: item }).first().click();
    };
    await choose('Referee', new RegExp(`${tag} Referee`));
    await choose('Division', division.name);
    await choose('Season', new RegExp(seasonRow.name));
    await choose('One match', new RegExp(`${home.name} vs ${away.name}`));
    await panel.getByRole('button', { name: /Assign referee/ }).click();
    await boss.getByRole('status').filter({ hasText: 'can now referee that match' }).waitFor();
    const held = await db.select('referee_assignments', `user_id=eq.${referee.id}&select=match_id,season_id`);
    assert.deepEqual(held, [{ match_id: match.id, season_id: null }]);
    assert.equal((await db.select('user_roles', `user_id=eq.${referee.id}&select=role`)).map((r) => r.role).join(), 'referee');
    await fit(boss, 'dictator-referees');
    step('The dictator opens People → Referees, finds the account and makes it the referee of one match: the database holds one match assignment and the referee role.');

    // 2. The referee lands on their match and opens it: one screen.
    const ref = await openPage(referee, 'referee');
    await ref.goto(`${site}/workspaces/referee`);
    await ref.getByRole('link', { name: `Referee ${home.name} v ${away.name}` }).tap();
    await ref.getByRole('region', { name: 'Clock' }).waitFor();
    for (const name of ['Kick off', `Yellow card for ${home.name}`, `Red card for ${home.name}`, `Yellow card for ${away.name}`, `Red card for ${away.name}`]) {
      await inFirstScreen(ref.getByRole('button', { name }), name);
    }
    await inFirstScreen(ref.getByRole('region', { name: 'Score' }), 'the score');
    for (const name of [/^Goal for/, /Substitution/, /Final whistle/, /Finish the match/]) assert.equal(await ref.getByRole('button', { name }).count(), 0, `no ${name} control`);
    assert.equal(await ref.getByRole('tab').count(), 0, 'no tabs');
    await fit(ref, 'first-screen');
    step(`The referee opens their matches and taps the match: the score, "Kick off" and Yellow and Red for each team are in the first ${HEIGHT}px; there is no goal, substitution, result or tab. No sideways scroll.`);

    // 3. Kick-off and a yellow in two taps.
    await ref.getByRole('button', { name: 'Kick off' }).tap();
    await until(async () => (await period()) === 'first_half', 'kick-off');
    await ref.getByRole('button', { name: `Yellow card for ${home.name}` }).tap();
    const sheet = ref.getByRole('dialog');
    await sheet.getByRole('button', { name: /Linked/ }).waitFor();
    if (shots) await ref.screenshot({ path: join(shots, `${engine}-${width}-player-sheet.png`) });
    assert.equal(await sheet.getByRole('button', { name: /Away/ }).count(), 0, 'only the home team\'s players are offered');
    await sheet.getByRole('button', { name: /Linked/ }).tap();
    await until(async () => (await cards()).some((c) => c.kind === 'yellow' && c.player_id === linked.data && c.team_id === home.id), 'the yellow card');
    await ref.getByRole('region', { name: 'Bookings' }).getByText(/Linked/).waitFor();
    step(`The referee kicks off and books a yellow for ${home.name}: Yellow, then the player. The database holds the card on that player.`);

    // 4. Half time, then a red with no connection.
    await ref.getByRole('region', { name: 'Clock' }).getByRole('button', { name: 'Half time', exact: true }).tap();
    await until(async () => (await period()) === 'half_time', 'half time');
    await ref.context().setOffline(true);
    await ref.getByRole('button', { name: `Red card for ${away.name}` }).tap();
    await ref.getByRole('dialog').getByRole('button', { name: /Away/ }).tap();
    await ref.getByRole('region', { name: 'Book a player' }).getByText(/Saved on this phone/).waitFor();
    assert.equal((await cards()).filter((c) => c.kind === 'red').length, 0, 'the red waits on the phone');
    await fit(ref, 'offline');
    await ref.context().setOffline(false);
    await until(async () => (await cards()).some((c) => c.kind === 'red' && c.player_id === awayPlayer.data), 'the red sent after reconnecting', 30000);
    await until(async () => (await ref.getByText(/waiting to send/).count()) === 0, 'nothing left waiting');
    step(`The referee calls half time, loses the connection and books a red for ${away.name}: it is kept on the phone. With the connection back it is sent, and the database holds it.`);

    // 5. The second half and full time: the result is the scorer's.
    const phase = (name) => ref.getByRole('region', { name: 'Clock' }).getByRole('button', { name, exact: true });
    await phase('Start the 2nd half').tap();
    await until(async () => (await period()) === 'second_half', 'second half');
    await phase('Full time').tap();
    await until(async () => (await period()) === 'full_time_pending', 'full time');
    await ref.getByText('Full time. The scorer confirms the result.').waitFor();
    assert.equal(await ref.getByRole('button', { name: /Finish the match|End as a draw/ }).count(), 0);
    await fit(ref, 'full-time');
    step('The referee starts the second half and calls full time: the screen says the scorer confirms the result and offers no way to end it.');

    // 6. Refusals: the live route keeps a referee to the clock and cards; others are kept out of the workspace.
    const refused = await ref.evaluate(async ([matchId, homeId, key]) => {
      const token = JSON.parse(localStorage.getItem(key)).access_token;
      const post = async (body) => (await fetch('/api/admin/matches/live', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ match_id: matchId, ...body }) })).status;
      return [await post({ action: 'add_event', event: { id: crypto.randomUUID(), kind: 'goal', team_id: homeId, minute: 50 } }), await post({ action: 'close_match' })];
    }, [match.id, home.id, target.storageKey]);
    assert.deepEqual(refused, [403, 403]);
    assert.equal((await db.select('match_events', `match_id=eq.${match.id}&kind=eq.goal&select=id`)).length, 0);
    const normal = await openPage(who.normal, 'normal');
    await normal.goto(`${site}/workspaces/referee/${match.id}`);
    await until(async () => !normal.url().includes('/workspaces/referee')
      || await normal.getByRole('status').getByText('This account does not have access to this workspace.').isVisible(),
    'referee workspace denied to a normal account');
    step('The referee\'s own session is refused a goal and the final whistle (403, nothing stored). A normal account is denied the referee workspace.');

    // 7. A visitor sees both cards; the scorer ends the match.
    const visitor = await openPage(null, 'visitor');
    await visitor.goto(`${site}/matches/${match.id}`);
    const timeline = visitor.getByRole('list', { name: 'Match events' });
    await timeline.waitFor();
    const text = (await timeline.innerText()).toLowerCase();
    assert.ok(text.includes('yellow') && text.includes('red'), `the public timeline shows both cards: ${text.slice(0, 200)}`);
    await fit(visitor, 'public');
    const scorer = await openPage(who.scorer, 'scorer');
    await scorer.goto(`${site}/workspaces/scorer/${match.id}`);
    await scorer.getByRole('region', { name: 'Clock' }).getByRole('button', { name: /Level at full time/ }).tap();
    const choice = scorer.getByRole('dialog', { name: 'Level: what next?' });
    await choice.getByRole('button', { name: /^What follows/ }).tap();
    await scorer.getByRole('menuitemradio', { name: 'End as a draw', exact: true }).tap();
    await choice.getByRole('button', { name: 'Go on' }).tap();
    await scorer.getByRole('dialog', { name: 'Final whistle' }).getByRole('button', { name: 'End the match' }).tap();
    await until(async () => (await db.select('matches', `id=eq.${match.id}&select=status`))[0].status === 'completed', 'the scorer ends the match');
    step('A visitor opens the match page and sees the yellow and the red. The scorer ends the match as a draw: the match is completed.');
  } catch (error) {
    if (shots) for (const c of contexts) for (const p of c.pages()) await p.screenshot({ path: join(shots, `${engine}-failure-${p.label ?? 'page'}.png`) }).catch(() => {});
    throw error;
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    await browser.close();
    await cleanupFixtures(db, made);
  }
  if (target.cleanup) await target.cleanup();
}

console.log(JSON.stringify({ site, servedCommit, steps }, null, 2));
