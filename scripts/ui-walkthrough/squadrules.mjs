#!/usr/bin/env node
// R10 walkthrough of squad composition rules and the scouting pool in real browsers against the stream's local stack
// (or staging):
//   [SL_STREAM=a] node scripts/ui-walkthrough/squadrules.mjs local|staging [--shots <folder>]
// For each of Chromium at 390 px and WebKit at 320 px, a season with five confirmed applicants (two first-years by roll
// prefix) and a team with a captain: the dictator adds "at least 2 players with a roll number starting 2026" on screen;
// a free agent leaves a note and another asks to be placed, and the captain's list shows the note and not the second;
// two other players are placed (room remains for the first-years) and the captain's invite of a third is refused with the rule; the
// dictator's own placement of that player is refused too. Roll numbers never reach the captain's answers.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registrationCard, walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/squadrules.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;

const evidence = { target: targetName, site, servedCommit, steps: [], shots: [], database: {} };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);

let devices = 0;
async function device(browser, viewport, account) {
  devices += 1;
  const probe = await browser.newContext();
  const ua = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-squadrules-${devices}` });
  await target.prepare(context);
  await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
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



const rows = async (path, init) => {
  const res = await db.call(path, { headers: { Prefer: 'return=representation' }, ...init });
  assert.ok(res.status < 300, `${init?.method ?? 'GET'} ${path} answered ${res.status}: ${JSON.stringify(res.data)}`);
  return res.data;
};
async function worker(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { ...target.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const json = await response.json();
  return { status: response.status, json, data: json.data };
}

for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const label = `${engine}-${width}`;
  const tag = `sl-check-rules-${run}-${engine}`;
  const made = [];
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  made.push(dictator.id);
  const rpc = async (name, args, token = dictator.token) => {
    const res = await db.as(token)(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
    assert.ok(res.status < 300, `${name} answered ${res.status}: ${JSON.stringify(res.data)}`);
    return res.data;
  };
  const division = await rpc('create_division', { p_fields: { slug: tag, name: `Rules ${engine}` } });
  await rpc('update_division', { p_division: division, p_fields: { visibility: 'public' } });
  const season = await rpc('create_season', { p_division: division, p_slug: '2030', p_name: '2030', p_starts_on: null, p_ends_on: null, p_format: 'league' });
  await rpc('update_season', { p_season: season, p_fields: { visibility: 'public', status: 'registration' } });
  await db.call(`/rest/v1/season_sections?season_id=eq.${season}&section_key=eq.registration`, { method: 'PATCH', body: JSON.stringify({ enabled: true, nav_visible: true }) });
  const base = `/admin/seasons/${season}/registration`;
  const config = (await worker(base, dictator.token)).data;
  await worker(`${base}/form/draft`, dictator.token, 'PUT', { fields: { ...config.defaults.fields, hostel: { ...config.defaults.fields.hostel, mode: 'optional' } }, questions: [] });
  await worker(`${base}/form/publish`, dictator.token, 'POST');
  const open = { opens_at: new Date(Date.now() - 2 * 86400000).toISOString(), closes_at: new Date(Date.now() + 86400000).toISOString(), teaming_closes_at: null, squad_min: 2, squad_max: 4 };
  await worker(`${base}/settings`, dictator.token, 'PUT', open);
  const people = {};
  for (const [n, [who, roll]] of [['fone', '2026'], ['ftwo', '2026'], ['oone', '2025'], ['otwo', '2025'], ['othree', '2025']].entries()) {
    const account = await db.account(`${tag}-${who}@iiitkottayam.ac.in`);
    made.push(account.id);
    const done = await rpc('submit_registration', {
      p_season: season, p_identity: { legal_name: `${who[0].toUpperCase()}${who.slice(1)} ${engine}`, roll_number: `${roll}${run}${engine[0]}${n}` },
      p_answers: { phone: '9876543210', foot: 'left', positions: ['CM'], jersey: 10 + n }, p_rules_version: null,
      p_card: await registrationCard(target, account.token, tag),
    }, account.token);
    assert.equal(done.status, 'confirmed', `${who} is confirmed`);
    people[who] = account;
  }
  // A team with a captain; registration closes and teaming opens.
  const [team] = await rows('/rest/v1/teams', { method: 'POST', body: JSON.stringify([{ name: `Kites ${engine}`, short_name: 'KIT' }]) });
  const [entry] = await rows('/rest/v1/team_entries', { method: 'POST', body: JSON.stringify([{ team_id: team.id, season_id: season }]) });
  const captain = await db.account(`${tag}-captain@iiitkottayam.ac.in`);
  made.push(captain.id);
  await db.insert('user_roles', { user_id: captain.id, role: 'captain' });
  await db.insert('captain_assignments', { team_entry_id: entry.id, user_id: captain.id });
  await worker(`${base}/settings`, dictator.token, 'PUT', { ...open, closes_at: new Date(Date.now() - 60000).toISOString(), teaming_closes_at: new Date(Date.now() + 2 * 86400000).toISOString() });
  step(`${label}: a season with five confirmed applicants (two first-years), a team with a captain, teaming open`);

  const browser = await playwright[engine].launch();
  let current = null;
  try {
    // 1. The dictator adds the rule on screen.
    {
      const { page, context, seen } = await device(browser, { width, height: 800 }, dictator);
      current = page;
      await page.goto(`${site}/dictator/${tag}/2030/registration`, { waitUntil: 'load' });
      const part = page.getByRole('region', { name: 'Squad rules' });
      await part.getByText(/No rules/).waitFor();
      await part.getByRole('button', { name: 'Add a rule' }).click();
      const sheet = page.getByRole('dialog', { name: 'Add a rule' });
      await sheet.getByLabel('Roll number starts with').fill('2026');
      await sheet.getByLabel('At least this many players').fill('2');
      await shot(page, `${label}-1-add-rule`);
      await sheet.getByRole('button', { name: 'Add rule' }).click();
      await part.getByRole('button', { name: 'At least 2 players with a roll number starting 2026' }).waitFor();
      await shot(page, `${label}-2-rule-listed`);
      assert.deepEqual(seen, [], `${label}: dictator page problems`);
      await context.close();
    }
    assert.equal((await worker(`/admin/seasons/${season}/squad-rules`, dictator.token)).data.length, 1);
    step(`${label}: the dictator added the squad rule on screen`);

    // 2. Scouting: one free agent leaves a note, another asks to be placed.
    for (const [who, mode] of [['fone', 'note'], ['ftwo', 'placed']]) {
      const { page, context, seen } = await device(browser, { width, height: 800 }, people[who]);
      current = page;
      await page.goto(`${site}/${tag}/2030/registration`, { waitUntil: 'load' });
      await page.getByRole('button', { name: /^How captains see you/ }).click();
      const sheet = page.getByRole('dialog', { name: 'How captains see you' });
      if (mode === 'note') await sheet.getByLabel('What are you looking for?').fill('A team that plays on the wing');
      else await sheet.getByRole('radio', { name: 'Place me' }).click();
      await shot(page, `${label}-3-scouting-${who}`);
      await sheet.getByRole('button', { name: 'Save' }).click();
      await sheet.getByText('Saved.').waitFor();
      assert.deepEqual(seen, [], `${label}: ${who} page problems`);
      await context.close();
    }
    const mine = (await worker(`/registration/scouting?division=${tag}&season=2030`, people.ftwo.token)).data;
    assert.equal(mine.listed, false);

    // Two players who are not first-years are placed by the dictator: the rule still leaves room for two first-years.
    for (const who of ['oone', 'otwo']) {
      const [player] = await db.select('players', `user_id=eq.${people[who].id}&select=id`);
      const result = (await worker(`/admin/seasons/${season}/registration/unplaced/place`, dictator.token, 'POST', { placements: [{ player_id: player.id, team_entry_id: entry.id }] })).data;
      assert.equal(result[0].status, 'placed', `${who} is placed`);
    }

    // 3. The captain sees the rule, the note, not the player who asked to be placed; invites two; the third is refused.
    {
      const { page, context, seen } = await device(browser, { width, height: 800 }, captain);
      current = page;
      await page.goto(`${site}/captain/${entry.id}/signings`, { waitUntil: 'load' });
      await page.getByText('0 of 2 so far').waitFor();
      await page.getByText('2 / 4 players').waitFor();
      await page.getByText(/A team that plays on the wing/).waitFor();
      assert.equal(await page.getByRole('button', { name: /^Ftwo/ }).count(), 0, 'a player who asked to be placed is not in the pool');
      await shot(page, `${label}-4-captain-pool`);
      await page.getByRole('button', { name: new RegExp(`^Othree ${engine}`) }).click();
      await page.getByRole('button', { name: 'Invite player' }).click();
      await page.getByText(/Squad rule: At least 2 players with a roll number starting 2026/).waitFor();
      await shot(page, `${label}-5-refused`);
      assert.equal((await page.content()).includes(`2025${run}`), false, 'no roll number is on the captain page');
      await context.close();
    }
    const [other] = await db.select('players', `user_id=eq.${people.othree.id}&select=id`);
    const placed = (await worker(`/admin/seasons/${season}/registration/unplaced/place`, dictator.token, 'POST', { placements: [{ player_id: other.id, team_entry_id: entry.id }] })).data;
    assert.equal(placed[0].status, 'refused', 'the dictator\'s own placement follows the rule too');
    assert.match(placed[0].message, /Squad rule: At least 2 players with a roll number starting 2026/);
    step(`${label}: the captain saw the rule and the note; the third invite was refused with the rule`);
    evidence.database[label] = { rules: 1, refused: true };
  } catch (failure) {
    if (shots && current) await current.screenshot({ path: join(shots, `${label}-failure.png`) }).catch(() => {});
    console.error(`failed in ${label}`);
    throw failure;
  } finally {
    await browser.close();
    for (const id of made) await db.deleteUser(id).catch(() => {});
    await rows(`/rest/v1/divisions?id=eq.${division}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'hidden', archived_at: new Date().toISOString() }) }).catch(() => {});
  }
}

process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
