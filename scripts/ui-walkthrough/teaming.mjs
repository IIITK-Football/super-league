#!/usr/bin/env node
// R10 walkthrough of captain applications and teaming in real browsers against the LOCAL stack that is already running
// (web on :5173 and the Worker on :8787 from this checkout; local Supabase on :54322):
//   [SL_WALKTHROUGH_PORT=5173] node scripts/ui-walkthrough/teaming.mjs local|staging [--shots <folder>]
// For each of Chromium at 390 px and WebKit at 320 px, a throwaway division and season are set up through the real Worker
// and four applicants register (as the registration page does, through submit_registration). Then, on screen: one asks
// to captain a new team; the dictator approves the short list and opens teaming during registration; the captain
// invites a free agent, who accepts from their registration page; the captain makes a join link, which another player
// uses; and the dictator places the last player by hand from Unplaced. The database is checked after each step, and the
// captain's free-agent list is checked for private answers. Prints one JSON document.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';
import { toLocalInput } from '../../frontend/src/components/admin/registrationForm.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/teaming.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;

const evidence = { target: targetName, site, servedCommit, steps: [], shots: [], database: {} };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);

async function worker(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { ...target.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const json = await response.json();
  assert.ok(response.ok, `${method} ${path} answered ${response.status}: ${json.message}`);
  return json.data;
}

// Each browser is its own device to the Worker's read limit (keyed by address and user agent), as real phones are.
let devices = 0;
async function device(browser, viewport, account) {
  devices += 1;
  const probe = await browser.newContext();
  const ua = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-teaming-${devices}` });
  await target.prepare(context);
  if (account) await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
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

for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const label = `${engine}-${width}`;
  const tag = `sl-check-team-${run}-${engine}`;
  const viewport = { width, height: 800 };

  // The world: a dictator, a public division with a current season open for registration with captain applications on.
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const rpc = async (name, args, token = dictator.token) => {
    const res = await db.as(token)(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
    assert.ok(res.status < 300, `${name} answered ${res.status}: ${JSON.stringify(res.data)}`);
    return res.data;
  };
  const division = await rpc('create_division', { p_fields: { slug: tag, name: `Teaming ${engine}` } });
  await rpc('update_division', { p_division: division, p_fields: { visibility: 'public' } });
  const season = await rpc('create_season', { p_division: division, p_slug: '2030', p_name: '2030', p_starts_on: null, p_ends_on: null, p_format: 'league' });
  await rpc('update_season', { p_season: season, p_fields: { visibility: 'public', status: 'registration' } });
  await rpc('set_current_season', { p_season: season }).catch(() => db.call(`/rest/v1/seasons?id=eq.${season}`, { method: 'PATCH', body: JSON.stringify({ is_current: true }) }));
  await db.call(`/rest/v1/season_sections?season_id=eq.${season}&section_key=eq.registration`, { method: 'PATCH', body: JSON.stringify({ enabled: true, nav_visible: true }) });
  const base = `/admin/seasons/${season}/registration`;
  const config = await worker(base, dictator.token);
  await worker(`${base}/form/draft`, dictator.token, 'PUT', { fields: { ...config.defaults.fields, hostel: { ...config.defaults.fields.hostel, mode: 'optional' } }, questions: [] });
  await worker(`${base}/form/publish`, dictator.token, 'POST');
  await worker(`${base}/settings`, dictator.token, 'PUT', {
    opens_at: new Date(Date.now() - 2 * 86400000).toISOString(),
    closes_at: new Date(Date.now() + 86400000).toISOString(),
    squad_min: 2, squad_max: 4, captain_applications: true,
  });

  // Four applicants register; each is confirmed with a linked player.
  const people = {};
  for (const [n, who] of ['cap', 'ada', 'bea', 'cal'].entries()) {
    const account = await db.account(`${tag}-${who}@iiitkottayam.ac.in`);
    const done = await rpc('submit_registration', {
      p_season: season, p_identity: { legal_name: `${who[0].toUpperCase()}${who.slice(1)} ${engine}`, roll_number: `2030${run}${engine[0]}${n}` },
      p_answers: { phone: '9876543210', foot: 'left', positions: ['CM'], jersey: 10 + n }, p_rules_version: null,
    }, account.token);
    assert.equal(done.status, 'confirmed', `${who} is confirmed`);
    people[who] = account;
  }
  const regPath = `/${tag}/2030/registration`;
  step(`${label}: a public season with captain applications on, and four confirmed applicants`);

  const browser = await playwright[engine].launch();
  try {

  // 1. An applicant asks to captain a new team from the registration page.
  {
    const { page, context, seen } = await device(browser, viewport, people.cap);
    await page.goto(`${site}${regPath}`, { waitUntil: 'load' });
    await page.getByRole('heading', { name: "You're registered." }).waitFor().catch(async (e) => {
      if (shots) await page.screenshot({ path: join(shots, `${label}-stuck-registration.png`), fullPage: true });
      throw new Error(`${e.message}\n${seen.join('\n')}`);
    });
    await page.getByRole('button', { name: /^Captain a team/ }).click();
    await page.getByLabel('Team name').fill(`Kites ${engine}`);
    await page.getByLabel('Short name').fill('KIT');
    await shot(page, `${label}-1-captain-application`);
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByRole('button', { name: /^Captain a team.*Pending/ }).waitFor();
    await shot(page, `${label}-2-captain-pending`);
    assert.deepEqual(seen, [], `${label}: captain application page problems`);
    await context.close();
  }
  const [request] = await db.select('captain_requests', `season_id=eq.${season}&select=id,status`);
  assert.equal(request.status, 'pending');
  step(`${label}: the applicant asked to captain a new team; the request is pending and nothing else changed`);

  // 2. The dictator approves the short list in one action.
  const scopePath = `/dictator/${tag}/2030`;
  {
    const { page, context, seen } = await device(browser, viewport, dictator);
    await page.goto(`${site}${scopePath}/captains`, { waitUntil: 'load' });
    await page.getByRole('checkbox', { name: /^Select / }).first().check();
    await shot(page, `${label}-3-captains-selected`);
    await page.getByRole('button', { name: /Approve/ }).first().click();
    await page.getByText(/Approved/).first().waitFor();
    await shot(page, `${label}-4-captains-approved`);
    assert.deepEqual(seen, [], `${label}: captains page problems`);
    await context.close();
  }
  const [entry] = await db.select('team_entries', `season_id=eq.${season}&select=id,team_id`);
  assert.ok(entry, 'approval created the team entry');
  const [assignment] = await db.select('captain_assignments', `team_entry_id=eq.${entry.id}&select=user_id`);
  assert.equal(assignment.user_id, people.cap.id, 'the applicant captains the new team');
  const captainPlaces = await db.select('roster_memberships', `team_entry_id=eq.${entry.id}&select=id`);
  assert.equal(captainPlaces.length, 1, 'the captain is on the roster');
  step(`${label}: the dictator approved the short list; one team, one captain assignment, the captain on its roster`);

  // 3. Open teaming in the registration dashboard without closing registration.
  {
    const { page, context } = await device(browser, viewport, dictator);
    await page.goto(`${site}${scopePath}/registration#window`);
    await page.locator('#window').getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Window and limits' });
    await editor.getByLabel('Teaming opens').fill(toLocalInput(Date.now() - 60000));
    await editor.getByLabel('Teaming closes').fill(toLocalInput(Date.now() + 3600000));
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Settings saved.').waitFor();
    await context.close();
  }
  const currentWindow = await rpc('season_registration_window', { p_season: season });
  assert.equal(currentWindow.phase, 'open', 'registration stays open');
  assert.equal(currentWindow.teaming_open, true, 'teaming is open at the same time');
  step(`${label}: the dictator opens teaming in Window & hostels while registration remains open`);

  // 4. The captain invites a free agent; the free-agent list carries no private answers.
  const pool = await worker(`/captain/squads/${entry.id}/pool`, people.cap.token);
  const poolText = JSON.stringify(pool);
  for (const secret of ['9876543210', 'phone', 'hostel', 'roll_number', 'legal_name']) assert.ok(!poolText.includes(secret), `the free-agent list hides ${secret}`);
  {
    const { page, context, seen } = await device(browser, viewport, people.cap);
    await page.goto(`${site}/captain/${entry.id}/signings`, { waitUntil: 'load' });
    await page.getByRole('list', { name: 'Free agents' }).waitFor();
    await shot(page, `${label}-5-squad-building`);
    await page.getByRole('button', { name: new RegExp(`^Ada ${engine}`) }).click();
    await page.getByRole('button', { name: 'Invite player' }).click();
    await page.getByRole('list', { name: 'Invitations sent' }).getByText(`Ada ${engine}`).waitFor();
    // A join link for the next player.
    await page.getByRole('button', { name: 'Join links' }).click();
    await page.getByRole('button', { name: 'Create join link' }).click();
    const link = await page.locator('input[readonly]').inputValue();
    assert.match(link, /\/join\/[A-Za-z0-9_-]{16,}$/);
    await shot(page, `${label}-6-join-link`);
    evidence.database[`${label}-link`] = 'created';
    assert.deepEqual(seen, [], `${label}: squad building problems`);
    await context.close();

    // 5. The invited player accepts from their registration page.
    {
      const p = await device(browser, viewport, people.ada);
      await p.page.goto(`${site}${regPath}`, { waitUntil: 'load' });
      await p.page.getByRole('button', { name: /^Your team.*invited you/ }).click();
      await shot(p.page, `${label}-7a-offers`);
      await p.page.getByRole('button', { name: `Accept Kites ${engine}` }).click();
      await p.page.getByRole('status', { name: 'Signed' }).waitFor();
      await p.page.waitForTimeout(1100);
      await shot(p.page, `${label}-7-signed`);
      assert.deepEqual(p.seen, [], `${label}: offers page problems`);
      await p.context.close();
    }
    // 6. Another player uses the join link.
    {
      const p = await device(browser, viewport, people.bea);
      await p.page.goto(link.replace(/^https?:\/\/[^/]+/, site), { waitUntil: 'load' });
      await shot(p.page, `${label}-8-join-landing`);
      await p.page.getByRole('button', { name: `Join Kites ${engine}` }).click();
      await p.page.getByRole('status', { name: 'Signed' }).waitFor();
      assert.deepEqual(p.seen, [], `${label}: join page problems`);
      await p.context.close();
    }
  }
  const placed = await db.select('roster_memberships', `team_entry_id=eq.${entry.id}&select=player_id`);
  assert.equal(placed.length, 3, 'captain, the invited player and the join-link player are on the squad');
  step(`${label}: the captain invited a free agent who accepted, and a second player joined by link (squad of 3, no private answers in the pool)`);

  // 7. The dictator places the last player from Unplaced.
  {
    const { page, context, seen } = await device(browser, viewport, dictator);
    await page.goto(`${site}${scopePath}/teaming`, { waitUntil: 'load' });
    await page.getByRole('checkbox', { name: new RegExp(`^Select Cal ${engine}`) }).check();
    await page.getByRole('button', { name: /^Place on team/ }).first().click();
    await page.getByRole('menuitemradio', { name: new RegExp(`^Kites ${engine}`) }).click();
    await shot(page, `${label}-9-unplaced`);
    await page.getByRole('button', { name: 'Place 1 selected' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /Place/ }).click();
    await page.getByText('Everyone registered for this season has a team.').waitFor();
    await shot(page, `${label}-10-all-placed`);
    assert.deepEqual(seen, [], `${label}: unplaced page problems`);
    await context.close();
  }
  const squad = await db.select('roster_memberships', `team_entry_id=eq.${entry.id}&select=player_id`);
  assert.equal(squad.length, 4, 'the dictator placed the last player');
  const grants = await db.select('user_roles', `user_id=in.(${[people.ada.id, people.bea.id, people.cal.id].join(',')})&select=role`);
  assert.equal(grants.length, 0, 'players gained no role');
  evidence.database[label] = { squad: squad.length, playerRoles: grants.length };
  step(`${label}: the dictator placed the last confirmed player; squad of 4, players hold no role`);

  } finally {
    // Archived even when a step fails, so no walkthrough division stays in the public bar.
    await browser.close();
    await rpc('update_division', { p_division: division, p_fields: { visibility: 'hidden' } }).catch(() => {});
    await rpc('update_division', { p_division: division, p_fields: { archived: true } }).catch(() => {});
  }
}

// The accounts this run made are deleted (staging's seed refuses to run past 20 non-fixture accounts).
await target.cleanup();
process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
