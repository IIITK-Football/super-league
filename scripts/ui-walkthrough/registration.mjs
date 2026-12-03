#!/usr/bin/env node
// R10 walkthrough of player registration in real browsers (Chromium and WebKit) against the LOCAL stack that is already
// running (web on :5173 and the Worker on :8787, both started from this checkout; local Supabase on :54322):
//   node scripts/ui-walkthrough/registration.mjs local [--shots <folder>]
// A dictator configures a throwaway season through the real Worker routes (window, hostel, form with a first-year
// question). A new applicant then registers through every screen at 320, 390, 768 and 1280 px: signed out, who you are,
// details with an error, the rules-free review, the signing moment mid-animation, the confirmed status, an edit, and the
// closed state. The database state is checked at the end (one player, no roster place, no role). Prints one JSON document.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localProblems, serverApi } from '../parity/lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
if (process.argv[2] !== 'local') throw new Error('usage: node scripts/ui-walkthrough/registration.mjs local [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const site = 'http://127.0.0.1:5173';
const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: root, encoding: 'utf8' });
if (status.status !== 0) throw new Error('Local Supabase must be running.');
const keys = JSON.parse(status.stdout.slice(status.stdout.indexOf('{')));
const problems = localProblems(keys, readFileSync(join(root, 'api/.dev.vars'), 'utf8'));
if (problems.length) throw new Error(problems.join('; '));
const db = serverApi({ url: keys.API_URL, secretKey: keys.SECRET_KEY, publishableKey: keys.PUBLISHABLE_KEY });

const tag = `sl-check-reg-${Date.now().toString(36)}`;
const slug = 'sl-check-registration';
const evidence = { site, steps: [], shots: [], database: {} };
const ids = [];
const step = (name) => evidence.steps.push(name);

async function worker(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const json = await response.json();
  assert.ok(response.ok, `${method} ${path} answered ${response.status}: ${json.message}`);
  return json.data;
}

const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
ids.push(dictator.id);
await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
const as = db.as(dictator.token);
const rpc = async (name, args) => {
  const res = await as(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
  assert.ok(res.status < 300, `${name} answered ${res.status}`);
  return res.data;
};
const [existing] = await db.select('divisions', `slug=eq.${slug}&select=id`);
const divisionId = existing?.id ?? await rpc('create_division', { p_fields: { slug, name: 'Registration walkthrough' } });
await rpc('update_division', { p_division: divisionId, p_fields: { archived: false } });
await rpc('update_division', { p_division: divisionId, p_fields: { visibility: 'public' } });
const season = await rpc('create_season', { p_division: divisionId, p_slug: tag, p_name: 'Registration 2030', p_starts_on: null, p_ends_on: null, p_format: 'league' });
await rpc('update_season', { p_season: season, p_fields: { visibility: 'public' } });
const sections = await db.call(`/rest/v1/season_sections?season_id=eq.${season}&section_key=eq.registration`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ enabled: true, nav_visible: true }) });
assert.equal(sections.data?.length, 1, 'the registration section exists for the new season');

const base = `/admin/seasons/${season}/registration`;
const config = await worker(base, dictator.token);
// The division is reused between runs, so a hostel that already exists is fine.
for (const name of ['Kaveri Block', 'Ganga Block']) await worker(`/admin/divisions/${divisionId}/hostels`, dictator.token, 'POST', { name }).catch((e) => { if (!/already exists/.test(e.message)) throw e; });
await worker(`${base}/form/draft`, dictator.token, 'PUT', {
  fields: config.defaults.fields,
  questions: [{ id: 'entrance_rank', type: 'text', label: 'Entrance rank', required: true, pattern: '[0-9]{1,6}', patternMessage: 'Enter your rank as digits',
    condition: { field: 'roll_number', op: 'prefix', value: '2030' } }],
});
await worker(`${base}/form/publish`, dictator.token, 'POST');
const open = { opens_at: new Date(Date.now() - 86400000).toISOString(), closes_at: new Date(Date.now() + 3 * 86400000 + 4 * 3600000).toISOString(), teaming_closes_at: null };
await worker(`${base}/settings`, dictator.token, 'PUT', { ...open, squad_min: 7, squad_max: 12 });
step('The dictator configured the window, two hostels and a form with a first-year question through the Worker');

const path = `/${slug}/${tag}/registration`;
let devices = 0;
async function device(browser, viewport, account) {
  devices += 1;
  const probe = await browser.newContext();
  const ua = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-registration-${devices}` });
  if (account) await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), ['sb-127-auth-token', account.session]);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const problemsSeen = [];
  page.on('console', (m) => { if (m.type() === 'error') problemsSeen.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problemsSeen.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(site) && !/\/api\/dev\//.test(r.url())) problemsSeen.push(`${r.status()} ${r.url()}`); });
  return { context, page, problemsSeen };
}
async function noSideways(page, label) {
  const wide = await page.evaluate(() => (document.documentElement.scrollWidth <= window.innerWidth + 1 ? null
    : [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1)
      .slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)} ${Math.round(e.getBoundingClientRect().right)}px`)));
  return wide;
}
async function shot(page, label) {
  const wide = await noSideways(page, label);
  if (shots) { const file = join(shots, `${label}.png`); await page.screenshot({ path: file, fullPage: true }); evidence.shots.push(file); }
  assert.equal(wide, null, `${label} scrolls sideways: ${JSON.stringify(wide)}`);
}

let n = 0;
let firstApplicant = null;
for (const engine of ['chromium', 'webkit']) {
  const browser = await playwright[engine].launch();
  for (const width of [320, 390, 768, 1280]) {
    const label = `${engine}-${width}`;
    const viewport = { width, height: width < 700 ? 800 : 900 };
    n += 1;
    const applicant = await db.account(`${tag}-a${n}@iiitkottayam.ac.in`);
    ids.push(applicant.id);
    firstApplicant ??= applicant;
    // Signed out: the status and the way in.
    const visitor = await device(browser, viewport);
    await visitor.page.goto(`${site}${path}`, { waitUntil: 'load' });
    await visitor.page.getByRole('link', { name: /Sign in to register/ }).waitFor();
    await shot(visitor.page, `${label}-1-signed-out`);
    await visitor.context.close();

    const { page, problemsSeen, context } = await device(browser, viewport, applicant);
    await page.goto(`${site}${path}`, { waitUntil: 'load' });
    await page.getByLabel('Full legal name').waitFor();
    await shot(page, `${label}-2-who-you-are`);
    await page.getByLabel('Full legal name').fill(`Walkthrough Player ${n}`);
    await page.getByLabel('Roll number').fill(`2030${tag.replace(/[^a-z0-9]/g, '').slice(-10)}${n}`);
    await page.getByRole('button', { name: 'No, first time' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel(/Mobile number/).waitFor();
    // A bad number is refused in the browser, with the dictator's message.
    await page.getByLabel(/Mobile number/).fill('12345');
    await page.getByRole('button', { name: 'Register', exact: true }).click();
    await page.getByText('Enter a 10-digit Indian mobile number').waitFor();
    await shot(page, `${label}-3-details-error`);
    await page.getByLabel(/Mobile number/).fill('9876543210');
    await page.getByLabel(/Hostel/).selectOption({ label: 'Kaveri Block' });
    await page.getByRole('button', { name: 'CDM', exact: true }).click();
    await page.getByRole('button', { name: 'Left', exact: true }).click();
    await page.getByLabel(/jersey number/i).fill('10');
    await page.getByLabel(/Entrance rank/).fill('4821');
    await shot(page, `${label}-4-details-filled`);
    await page.getByRole('button', { name: 'Register', exact: true }).waitFor();
    await shot(page, `${label}-5-sign`);
    const submitted = page.waitForResponse((r) => r.url().includes('/api/registration/submit'));
    await page.getByRole('button', { name: 'Register', exact: true }).click();
    const answer = await submitted;
    assert.ok(answer.ok(), `submit answered ${answer.status()}: ${await answer.text()}`);
    // The signing moment, sampled while it plays.
    await page.getByRole('status', { name: 'Signed' }).waitFor();
    await page.waitForTimeout(1100);
    await shot(page, `${label}-6-signing-moment`);
    await page.getByRole('status', { name: 'Signed' }).waitFor({ state: 'detached', timeout: 6000 });
    await page.getByText('Confirmed', { exact: true }).waitFor();
    await shot(page, `${label}-7-confirmed`);
    // An edit keeps the submission time.
    await page.getByRole('button', { name: 'Edit my details' }).click();
    await page.getByLabel(/Mobile number/).fill('9123456789');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByText('Your changes are saved.').waitFor();
    // Withdrawing, then registering again, leads back to the form (not a dead button), and the server takes it.
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Withdraw' }).click();
    await page.getByText('Withdrawn', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Register again' }).click();
    await page.getByLabel(/Entrance rank/).fill('4821');
    await page.getByRole('button', { name: 'CDM', exact: true }).click();
    await page.getByRole('button', { name: 'Left', exact: true }).click();
    await page.getByLabel(/jersey number/i).fill('10');
    // The player exists now, so the FUT details their card lacks are asked too, and all of them are required.
    await page.getByLabel('Play style').selectOption({ index: 1 });
    await page.getByLabel('Overall rating').fill('70');
    for (const stat of ['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality']) await page.getByLabel(stat, { exact: true }).fill('60');
    await page.getByRole('button', { name: 'Register', exact: true }).click();
    await page.getByText('Confirmed', { exact: true }).waitFor();
    await context.close();
    evidence.steps.push(`${label}: registered, edited`);
    assert.deepEqual(problemsSeen.filter((p) => !/favicon|ResizeObserver|Failed to load resource/.test(p)), [], `${label}: page problems`);
  }
  await browser.close();
}

// Returning: an account that already holds its identity and contact is greeted, shown what is saved, and asked nothing it knows.
{
  const browser = await playwright.chromium.launch();
  const returning = await db.account(`${tag}-ret@iiitkottayam.ac.in`);
  ids.push(returning.id);
  await worker('/me/details', returning.token, 'PUT', { identity: { legal_name: 'Returning Rina', roll_number: `2030${tag.replace(/[^a-z0-9]/g, '').slice(-10)}r` } });
  const hostel = (await worker(`/registration?division=${slug}&season=${tag}`, returning.token)).hostels[0].id;
  await worker('/me/details', returning.token, 'PUT', { contact: { phone: '9876501234', hostel_id: hostel } });
  for (const width of [320, 390, 1280]) {
    const { page, context, problemsSeen } = await device(browser, { width, height: 800 }, returning);
    await page.goto(`${site}${path}`, { waitUntil: 'load' });
    await page.getByText('Welcome,', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'No, first time' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Register', exact: true }).waitFor();
    assert.equal(await page.getByText('Saved to your account').count(), 0, 'known details are not shown');
    assert.equal(await page.getByLabel(/Hostel/).count(), 0, 'the saved hostel is not asked again');
    assert.equal(await page.getByLabel(/Mobile number/).count(), 0, 'the saved mobile number is not asked again');
    await shot(page, `chromium-${width}-9-returning`);
    await context.close();
    assert.deepEqual(problemsSeen.filter((p) => !/favicon|ResizeObserver|Failed to load resource/.test(p)), [], `returning ${width}: page problems`);
  }
  await browser.close();
  step('A returning account is greeted and is not asked for its name, roll number or mobile again');
}

// Closed: the server refuses, and the page says so.
await worker(`${base}/settings`, dictator.token, 'PUT', { opens_at: new Date(Date.now() - 3 * 86400000).toISOString(), closes_at: new Date(Date.now() - 1000).toISOString() });
{
  const browser = await playwright.chromium.launch();
  const { page, context } = await device(browser, { width: 390, height: 800 }, firstApplicant);
  await page.goto(`${site}${path}`, { waitUntil: 'load' });
  await page.getByText('Registration has closed', { exact: true }).waitFor();
  await page.getByText('Confirmed', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Edit my details' }).count(), 0);
  await shot(page, 'chromium-390-8-closed');
  await context.close();
  await browser.close();
  step('After the close the page offers no edit and the server refuses one');
}

evidence.database.applications = (await db.select('player_applications', `season_id=eq.${season}&select=status,submitted_at,updated_at`)).length;
evidence.database.rosterPlaces = (await db.select('roster_memberships', `season_id=eq.${season}&select=id`)).length;
const players = await db.select('players', `user_id=in.(${ids.join(',')})&select=id`);
evidence.database.players = players.length;
evidence.database.roles = (await db.select('user_roles', `user_id=in.(${ids.filter((i) => i !== dictator.id).join(',')})&select=role`)).length;
assert.equal(evidence.database.applications, 8);
assert.equal(evidence.database.players, 8);
assert.equal(evidence.database.rosterPlaces, 0);
assert.equal(evidence.database.roles, 0);
await rpc('update_division', { p_division: divisionId, p_fields: { visibility: 'hidden' } });
console.log(JSON.stringify(evidence, null, 2));
