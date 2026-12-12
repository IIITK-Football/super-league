#!/usr/bin/env node
// SL-108 R10. Offline scoring and scorer invitations, driven through the real app. Serve the web app and Worker from this
// checkout against local Supabase first.
// SL_WALKTHROUGH_PORT=5173 node scripts/ui-walkthrough/scorer-offline.mjs local|staging [--shots <folder>]
//
// Per engine: a scorer opens an assigned match online, loses the connection, records goals, reloads with no
// connection (the page and the queue come back), records more, reconnects, and the database holds each goal once.
// A queued correction meets a dictator's newer change and is settled; a scorer revoked before reconnecting keeps a
// read-only list and writes nothing. A dictator copies an invitation link for one account; another account is told it
// is not theirs, the intended account accepts and can score only that match, and the link then says it was used.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupFixtures, createFixtures } from '../parity/lib.mjs';
import { walkTarget } from './target.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const targetName = process.argv[2];
assert.ok(['local', 'staging'].includes(targetName), 'usage: node scripts/ui-walkthrough/scorer-offline.mjs local|staging [--shots <folder>]');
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
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Back online the phone sends by itself; "Send now" is pressed only if it is still offered.
async function sendIfWaiting(page) {
  const button = page.getByRole('button', { name: 'Send now' });
  await page.waitForTimeout(1000);
  if (await button.count()) await button.tap().catch(() => {});
}
// A drop-down menu: open it by its label, then pick the item whose name matches.
async function choose(scope, page, label, item) {
  await scope.getByRole('button', { name: new RegExp(`^${escape(label)}`) }).click();
  await page.getByRole('menuitemradio', { name: item }).click();
}
let pages = 0;
for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const browser = await playwright[engine].launch();
  const made = { users: [], teams: [], entries: [], players: [], matches: [], news: [] };
  const tag = `sof${Date.now().toString(36)}`;
  const step = (message) => steps.push(`${engine} ${width}px · ${message}`);
  const contexts = [];
  const openPage = async (who) => {
    pages += 1;
    const context = await browser.newContext({ viewport: { width, height: 820 }, hasTouch: true, isMobile: engine === 'chromium', userAgent: `sl-scorer-offline-${engine}-${pages}` });
    contexts.push(context);
    await target.prepare(context);
    if (who) await context.addInitScript(([key, session]) => localStorage.setItem(key, session), [target.storageKey, JSON.stringify(who.session)]);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    return { page, context };
  };
  const fit = async (page, label) => {
    let wide = null;
    for (let i = 0; i < 4; i += 1) {
      if (i) await page.waitForTimeout(400); // let an entering notice finish moving
      wide = await page.evaluate(() => {
      if (document.documentElement.scrollWidth <= window.innerWidth) return null;
      const out = [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
        .slice(-3).map((el) => `${el.tagName}.${String(el.className).slice(0, 60)} "${(el.textContent || '').slice(0, 40)}" right=${Math.round(el.getBoundingClientRect().right)}`);
      return out.length ? out : [`scrollWidth ${document.documentElement.scrollWidth}`];
      });
      if (!wide) break;
    }
    assert.equal(wide, null, `Page overflow at ${width}px in ${label}: ${JSON.stringify(wide)}`);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-${width}-${label}.png`) });
  };

  try {
    const { who, home, away, linked, match, season: fixtureSeason } = await createFixtures(db, tag, made);
    const goals = () => db.select('match_events', `match_id=eq.${match.id}&kind=eq.goal&voided_at=is.null&select=id,team_id,player_id,minute,version`);
    const stored = async () => (await db.select('matches', `id=eq.${match.id}&select=home_score,away_score`))[0];

    // 1. Online first, so the page, its code and the match are kept on the phone.
    const { page, context } = await openPage(who.scorer);
    const path = `${site}/workspaces/scorer/${match.id}`;
    await page.goto(path);
    await page.getByLabel('Score 0 to 0', { exact: true }).waitFor();
    const shell = await page.evaluate(async () => {
      if (!navigator.serviceWorker) return 'none';
      const ready = await Promise.race([navigator.serviceWorker.ready.then(() => 'ready'), new Promise((r) => setTimeout(() => r('timeout'), 10000))]);
      return ready;
    });
    assert.equal(shell, 'ready', 'the offline shell is installed');
    await page.reload();
    await page.getByLabel('Score 0 to 0', { exact: true }).waitFor();
    await page.waitForTimeout(1500); // the shell fetches what the page loaded before it took control

    // 2. Offline: record two goals.
    await context.setOffline(true);
    await page.getByRole('button', { name: `Goal for ${home.name}`, exact: true }).tap();
    await page.getByText('One change waiting to send.').waitFor();
    await page.getByRole('button', { name: `Goal for ${away.name}`, exact: true }).tap();
    await page.getByText('2 changes waiting to send.').waitFor();
    await page.getByLabel('Score 1 to 1', { exact: true }).waitFor();
    assert.equal((await goals()).length, 0, 'nothing reaches the server while offline');
    await fit(page, 'offline-queued');
    step('Offline, two goals are queued on the phone and shown at once (1-1); the server has none.');

    // 3. Reload with no connection: the page and the queue come back.
    await page.reload();
    await page.getByText('2 changes waiting to send.').waitFor();
    await page.getByLabel('Score 1 to 1', { exact: true }).waitFor();
    await page.getByText(/Offline. Keep recording/).waitFor();
    await page.getByRole('button', { name: `Goal for ${home.name}`, exact: true }).tap();
    await page.getByText('3 changes waiting to send.').waitFor();
    await fit(page, 'offline-reloaded');
    step('A reload with no connection opens the match from the phone with the 2 queued goals; a third is queued after it.');

    // 4. Reconnect: each goal is applied once.
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.getByRole('region', { name: 'Changes on this phone' }).waitFor({ state: 'detached', timeout: 60000 });
    await page.getByLabel('Score 2 to 1', { exact: true }).waitFor();
    const synced = await goals();
    assert.equal(synced.length, 3, 'each queued goal is applied once');
    assert.deepEqual(await stored(), { home_score: 2, away_score: 1 });
    const receipts = await db.select('match_action_receipts', `match_id=eq.${match.id}&select=action_id,applied_at`);
    assert.equal(receipts.filter((r) => r.applied_at).length, 3, 'one receipt per queued action');
    step('Reconnecting sends the queue in order: 3 goals stored once each (2-1), 3 receipts.');

    // 5. A queued correction meets a newer change.
    await context.setOffline(true);
    await page.getByRole('button', { name: /Scorer not known yet.*Add the scorer$/ }).first().tap();
    const sheet = page.getByRole('dialog', { name: 'Correct the event' });
    await choose(sheet, page, 'Scorer', /Linked$/);
    await sheet.getByRole('button', { name: 'Save correction' }).tap();
    await page.getByText('One change waiting to send.').waitFor();
    const queuedEdit = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('sl-scorer:'));
      return JSON.parse(localStorage.getItem(key)).actions[0].body;
    });
    // Meanwhile someone online changes the same event (the database bumps its version).
    await db.call(`/rest/v1/match_events?id=eq.${queuedEdit.event_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ minute: 77 }) });
    const [moved] = await db.select('match_events', `id=eq.${queuedEdit.event_id}&select=version`);
    assert.ok(moved.version > queuedEdit.version, 'the server version moved on');
    await context.setOffline(false);
    await sendIfWaiting(page);
    await page.getByText(/someone changed this event first/).waitFor();
    await page.getByText(/Saved now: 77′/).waitFor();
    await fit(page, 'conflict');
    await page.getByRole('button', { name: 'Send mine' }).tap();
    await page.getByText(/someone changed this event first/).waitFor({ state: 'detached' });
    await page.getByRole('region', { name: 'Changes on this phone' }).waitFor({ state: 'detached', timeout: 60000 });
    const [settled] = await db.select('match_events', `id=eq.${queuedEdit.event_id}&select=player_id,version`);
    assert.equal(settled.player_id, linked.data, 'the correction sent against the shown version is stored');
    step('A queued attribution meets a newer server change: both are shown, the server keeps 77′ until "Send mine" stores the scorer against the shown version.');

    // 6. Revoked before reconnecting.
    await context.setOffline(true);
    await page.getByRole('button', { name: `Goal for ${away.name}`, exact: true }).tap();
    await page.getByText('One change waiting to send.').waitFor();
    await db.call(`/rest/v1/scorer_assignments?user_id=eq.${who.scorer.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    await context.setOffline(false);
    await sendIfWaiting(page);
    await page.getByText(/One change was not sent/).waitFor();
    assert.equal((await goals()).length, 3, 'a revoked scorer writes nothing');
    await page.getByText(/You are not assigned to score this match/).waitFor();
    assert.equal(await page.getByRole('button', { name: `Goal for ${home.name}`, exact: true }).count(), 0, 'recording is off');
    await fit(page, 'revoked');
    step('A scorer revoked while offline is refused on reconnect: the goal stays in a read-only "not sent" list, recording is off, the server is unchanged.');

    // 7. Invitations.
    const [season] = await db.select('seasons', `id=eq.${fixtureSeason.id}&select=id,name,divisions(name)`);
    const { page: admin } = await openPage(who.dictator);
    await admin.goto(`${site}/dictator/club/people`);
    const form = admin.getByRole('region', { name: 'Assign a scorer' });
    await form.getByLabel('Find scorer').fill(`sl-check-${tag}-player`);
    await form.getByText(/1 account found/).waitFor();
    await choose(form, admin, 'Scorer', new RegExp(escape(`sl-check-${tag}-player`)));
    await choose(form, admin, 'Division', new RegExp(`^${escape(season.divisions.name)}`));
    await choose(form, admin, 'Season', new RegExp(`^${escape(season.name)}`));
    await choose(form, admin, 'One match', new RegExp(`^${escape(home.name)} vs`));
    await form.getByRole('button', { name: /Copy invite link/ }).tap();
    const linkBox = form.getByLabel('Invitation link');
    await linkBox.waitFor();
    const link = await linkBox.inputValue();
    assert.match(link, /\/invite\/scorer\/[0-9a-f]{64}$/);
    await admin.getByRole('list', { name: 'Scorer invitations' }).getByText(/Open until/).waitFor();
    await fit(admin, 'invite-made');
    const invitePath = new URL(link).pathname;

    const { page: wrong } = await openPage(who.normal);
    await wrong.goto(`${site}${invitePath}`);
    await wrong.getByText(/for a different account/).waitFor();
    assert.equal(await wrong.getByRole('button', { name: 'Accept and score' }).count(), 0);
    const forced = await wrong.request.post(`${site}/api${invitePath.replace('/invite/scorer/', '/scorer-invitations/')}/accept`, { headers: { Authorization: `Bearer ${who.normal.token}` } });
    assert.equal(forced.status(), 403);

    const { page: invited } = await openPage(who.player);
    await invited.goto(`${site}${invitePath}`);
    await invited.getByRole('button', { name: 'Accept and score' }).tap();
    await invited.getByText('You can now score this match.').waitFor();
    await fit(invited, 'invite-accepted');
    const granted = await db.select('scorer_assignments', `user_id=eq.${who.player.id}&select=match_id,season_id`);
    assert.deepEqual(granted, [{ match_id: match.id, season_id: null }]);
    const roles = await db.select('user_roles', `user_id=eq.${who.player.id}&select=role`);
    assert.deepEqual(roles.map((r) => r.role), ['scorer']);
    assert.equal((await db.select('scorer_assignments', `user_id=eq.${who.normal.id}&select=id`)).length, 0);
    await invited.goto(`${site}${invitePath}`);
    await invited.getByText(/already used/).waitFor();
    await invited.goto(`${site}/workspaces/scorer/${match.id}`);
    await invited.getByLabel(/^Score \d+ to \d+$/).waitFor();
    step('A dictator copies an invitation for one account and match; another account is told it is not theirs (and the Worker refuses it, 403); the intended account accepts, gains the scorer role and that one match only, opens it, and the link then says it was used.');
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
