#!/usr/bin/env node
// R10 walkthrough of player registration in real browsers (Chromium and WebKit) against the LOCAL stack that is already
// running (web on :5173 and the Worker on :8787, both started from this checkout; local Supabase on :54322):
//   [SL_WALKTHROUGH_PORT=5173] node scripts/ui-walkthrough/registration.mjs local|staging [--shots <folder>]
// On staging the legacy player and the claimer are left out: making a player with no account needs a direct local
// database session, which staging does not offer. Both run locally and in the API and database tests.
// A dictator configures a throwaway season through the real Worker routes (window, hostel, form with a first-year
// question). A new applicant then registers through every screen at 320, 390, 768 and 1280 px: signed out, who you are,
// details with an error, the rules-free review, the signing moment mid-animation, the confirmed status, an edit, and the
// closed state. Then: a legacy player matched by email, a claimer the dictator links from the Review queue, the funnel's
// figures against the lists they open, a returning player in a second season with published rules and a card edit, a
// bad mobile number sent straight to the Worker, and an edit after the close. The database state is checked at the end
// (one player per account, no roster place, no role). Prints one JSON document.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syntheticPortrait, walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/registration.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db } = target;

// Legacy players (no account, as the seed writes them) can only be made with a direct LOCAL database session.
const LOCAL_DB = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
function localInsert(table, rows) {
  const json = JSON.stringify(rows);
  assert.ok(!json.includes('$fx$'));
  const cols = Object.keys(rows[0]);
  const sql = `WITH r AS (INSERT INTO public.${table} (${cols.join(', ')}) SELECT ${cols.map((c) => `(x).${c}`).join(', ')} FROM (SELECT jsonb_populate_record(NULL::public.${table}, e) AS x FROM jsonb_array_elements($fx$${json}$fx$::jsonb) e) s RETURNING *) SELECT coalesce(json_agg(r), '[]') FROM r`;
  const res = spawnSync('psql', [LOCAL_DB, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`local insert into ${table} failed: ${res.stderr}`);
  return JSON.parse(res.stdout.trim());
}

const tag = `sl-check-reg-${Date.now().toString(36)}`;
const slug = 'sl-check-registration';
const evidence = { target: targetName, site, servedCommit: target.servedCommit, steps: [], shots: [], database: {} };
const ids = [];
const step = (name) => evidence.steps.push(name);

async function worker(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { ...target.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const json = await response.json();
  assert.ok(response.ok, `${method} ${path} answered ${response.status}: ${json.message}`);
  return json.data;
}

async function workerRaw(path, token, method = 'GET', body) {
  const response = await fetch(`${site}/api${path}`, { method, headers: { ...target.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, ...(await response.json()) };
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
const hostelEndpoint = `/admin/divisions/${divisionId}/hostels`;
for (const name of ['Kaveri Block', 'Ganga Block']) {
  const hostel = config.hostels.find((item) => item.name === name);
  if (!hostel) await worker(hostelEndpoint, dictator.token, 'POST', { name });
  else if (hostel.retired_at) await worker(hostelEndpoint, dictator.token, 'POST', { id: hostel.id, name, retired: false });
}
const ganga = (await worker(base, dictator.token)).hostels.find((hostel) => hostel.name === 'Ganga Block');
const setGangaRetired = (retired) => worker(hostelEndpoint, dictator.token, 'POST', { id: ganga.id, name: ganga.name, retired });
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
  await target.prepare(context);
  if (account) await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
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
  if (shots) {
    // The whole page, and what the screen itself shows (sheets and the bar are drawn as a person sees them).
    const file = join(shots, `${label}.png`);
    await page.screenshot({ path: file, fullPage: true });
    await page.screenshot({ path: join(shots, `${label}-screen.png`) });
    evidence.shots.push(file);
  }
  assert.equal(wide, null, `${label} scrolls sideways: ${JSON.stringify(wide)}`);
}

// The questions come one at a time. Answer whatever the current one asks from `values`; true once Register shows.
const has = async (locator) => (await locator.count()) > 0;
// The UI prepares an ordinary source image. Direct uploads still enforce the PNG contract.
const sourcePortrait = await syntheticPortrait(400);
let portraitUploads = 0;
async function answerPortrait(page) {
  const input = page.getByLabel('Portrait photo');
  if (!(await has(input)) || await has(page.getByAltText('Your portrait'))) return;
  await input.setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: sourcePortrait });
  await page.getByRole('button', { name: 'Preview photo' }).click();
  await page.getByText('Remove background', { exact: true }).click();
  assert.equal(await page.getByRole('switch', { name: 'Remove background' }).isChecked(), false, 'background removal is switched off');
  const use = page.getByRole('button', { name: 'Use photo' });
  const uploaded = page.waitForResponse((r) => r.url().includes('/api/registration/portrait'));
  await use.click();
  const answer = await uploaded;
  assert.ok(answer.ok(), `the prepared portrait answered ${answer.status()}: ${await answer.text()}`);
  await page.getByAltText('Your portrait').waitFor();
  const dimensions = await page.getByAltText('Your portrait').evaluate(async (image) => {
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  });
  assert.deepEqual(dimensions, [500, 500]);
  portraitUploads += 1;
}
async function answerShown(page, values) {
  const fill = async (label, value, exact = false) => { const f = page.getByLabel(label, { exact }); if (value != null && await has(f) && !(await f.inputValue())) await f.fill(value); };
  await fill('Player name', values.name);
  await fill('Roll number', values.roll);
  await fill(/Mobile number/, values.phone);
  await fill(/jersey number/i, values.jersey);
  await fill(/Entrance rank/, values.rank);
  await fill('Overall rating', values.rating);
  for (const stat of ['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality']) await fill(stat, values.stat, true);
  // The play style is the site's menu: its button reads "Play style: Choose a play style" until one is picked.
  const style = page.getByRole('button', { name: /^Play style/ });
  if (await has(style) && /Choose a play style/.test(await style.getAttribute('aria-label') ?? '')) {
    await style.click();
    await page.getByRole('menuitemradio', { name: 'Power Shot', exact: true }).click();
  }
  await answerPortrait(page);
  const hostel = page.getByRole('button', { name: /^Hostel/ });
  if (await has(hostel) && !/Kaveri Block/.test(await hostel.getAttribute('aria-label'))) {
    await hostel.click();
    await page.getByRole('menuitemradio', { name: 'Kaveri Block' }).click();
  }
  for (const choice of [values.played === 'yes' ? 'Yes' : 'No, first time', 'CDM', 'Left', 'Kaveri Block']) {
    const radio = page.getByRole('radio', { name: choice, exact: true });
    if (choice === 'CDM' && values.shotPosition && await has(radio)) { await shot(page, values.shotPosition); values.shotPosition = null; }
    if (await has(radio) && (await radio.getAttribute('aria-checked')) === 'false') await radio.click();
  }
}
async function answerUntilRegister(page, values, onEach, stopAtPortrait = false) {
  const beforeUpload = portraitUploads;
  for (let i = 0; i < 25; i += 1) {
    await page.getByRole('region', { name: 'Your registration' }).waitFor({ timeout: 15000 }).catch(async (e) => {
      if (shots) await page.screenshot({ path: join(shots, `no-region-${Date.now()}.png`), fullPage: true });
      throw e;
    });
    await page.waitForTimeout(650); // the question has finished arriving
    await answerShown(page, values);
    if (stopAtPortrait && portraitUploads > beforeUpload) return;
    await onEach?.(i);
    if (await has(page.getByRole('button', { name: 'Register', exact: true }))) return;
    const before = await page.locator('[data-question]').innerText({ timeout: 15000 }).catch(async (e) => {
      if (shots) await page.screenshot({ path: join(shots, `no-question-${Date.now()}.png`) });
      throw e;
    });
    const onward = await has(page.getByRole('button', { name: 'That\u2019s me' })) ? 'That\u2019s me' : 'Continue';
    await page.getByRole('button', { name: onward }).click();
    await page.waitForFunction((was) => {
      const now = document.querySelector('[data-question]');
      return (now && now.innerText !== was) || [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Register');
    }, before).catch(async (e) => { if (shots) await page.screenshot({ path: join(shots, `stuck-${Date.now()}.png`), fullPage: true }); throw e; });
  }
  throw new Error('Register never appeared');
}

async function rememberNo(page) {
  await page.getByRole('heading', { name: 'Played here before?' }).waitFor();
  assert.equal(await page.getByLabel('Player name').count(), 0);
  assert.equal(await page.getByLabel('Roll number').count(), 0);
  await page.getByRole('radio', { name: 'No, first time' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Player name').waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByLabel('Player name').waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Played here before?' }).count(), 0);
}

async function requestMatch(page, player) {
  await page.getByRole('heading', { name: 'Played here before?' }).waitFor();
  await page.getByRole('radio', { name: 'Yes' }).click();
  assert.equal(await page.getByRole('button', { name: 'Send for review' }).getAttribute('aria-disabled'), 'true');
  if (player) {
    await page.getByLabel('Search for your name').fill(player);
    await page.getByRole('button', { name: new RegExp(player) }).click();
  } else {
    await page.getByRole('button', { name: 'I cannot find myself' }).click();
    await page.getByLabel(/Season \(for example/).fill('2025');
    await page.getByLabel('Team', { exact: true }).fill('Walkthrough Team');
  }
  await page.getByRole('button', { name: 'Send for review' }).click();
  await page.getByRole('heading', { name: 'Waiting for a player match' }).waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Waiting for a player match' }).waitFor();
  for (const label of ['Player name', 'Roll number', 'Portrait photo']) assert.equal(await page.getByLabel(label).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Continue' }).count(), 0);
}

if (process.argv.includes('--history-only')) {
  const localPlayers = [];
  try {
    for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
      const browser = await playwright[engine].launch();
      try {
        const first = await db.account(`${tag}-${engine}-first@iiitkottayam.ac.in`);
        const firstPage = await device(browser, { width, height: 800 }, first);
        await firstPage.page.goto(`${site}${path}`, { waitUntil: 'domcontentloaded' });
        await rememberNo(firstPage.page);
        await firstPage.context.close();

        const returning = await db.account(`${tag}-${engine}-return@iiitkottayam.ac.in`);
        const previous = target.local ? localInsert('players', [{ first_name: 'Match', last_name: `${tag}-${engine}` }])[0] : null;
        if (previous) localPlayers.push(previous.id);
        const returnPage = await device(browser, { width, height: 800 }, returning);
        await returnPage.page.goto(`${site}${path}`, { waitUntil: 'domcontentloaded' });
        await requestMatch(returnPage.page, previous?.last_name);
        const [draft] = await db.select('player_applications', `season_id=eq.${season}&user_id=eq.${returning.id}&select=status,submitted_at,legal_name,roll_number`);
        assert.deepEqual(draft, { status: 'draft', submitted_at: null, legal_name: null, roll_number: null });
        const refused = await workerRaw(`/registration/draft?division=${slug}&season=${tag}`, returning.token, 'PUT', { identity: { played: 'no' } });
        assert.equal(refused.status, 400);
        assert.match(refused.message, /confirm your player match/);
        if (previous) {
          const review = await device(browser, { width: 1280, height: 900 }, dictator);
          await review.page.goto(`${site}/dictator/${slug}/${tag}/registration#review`, { waitUntil: 'domcontentloaded' });
          const queue = review.page.getByRole('list', { name: 'Requests to review' });
          await queue.getByRole('button', { name: new RegExp(`^${returning.email}`) }).click();
          const panel = review.page.getByRole('dialog');
          assert.equal(await panel.getByRole('button', { name: 'New player' }).count(), 0);
          await panel.getByRole('button', { name: `Link Match ${previous.last_name}` }).click();
          await review.page.getByRole('alertdialog').getByRole('button', { name: 'Link', exact: true }).click();
          await review.page.getByText(/can continue registration/).waitFor();
          await returnPage.page.getByRole('button', { name: 'Check status' }).click();
          await returnPage.page.getByLabel('Roll number').waitFor();
          assert.equal(await returnPage.page.getByLabel('Player name').count(), 0);
          await review.context.close();
        }
        await returnPage.context.close();
        step(`${engine} ${width}px: No persisted across reload; Yes stayed locked after reload${previous ? ' and resumed after the dictator linked the player' : ''}`);
      } finally {
        await browser.close();
      }
    }
  } finally {
    await rpc('update_season', { p_season: season, p_fields: { archived: true } });
    await rpc('update_division', { p_division: divisionId, p_fields: { archived: true } });
    await target.cleanup();
    for (const id of localPlayers) await db.remove('players', `id=eq.${id}`);
  }
  console.log(JSON.stringify(evidence, null, 2));
  process.exit(0);
}

if (process.argv.includes('--portrait-only')) {
  try {
    for (const engine of ['chromium', 'webkit']) {
      const browser = await playwright[engine].launch();
      try {
        const applicant = await db.account(`${tag}-portrait-${engine}@iiitkottayam.ac.in`);
        const { page } = await device(browser, { width: 390, height: 800 }, applicant);
        await page.goto(`${site}${path}`, { waitUntil: 'load' });
        await rememberNo(page);
        const beforeUpload = portraitUploads;
        await answerUntilRegister(page, {
          name: 'Portrait Walkthrough', roll: `2030${tag.replace(/[^a-z0-9]/g, '').slice(-8)}${beforeUpload}`,
          jersey: '10', rank: '4821', rating: '70', stat: '60', phone: '9876543210',
        }, undefined, true);
        assert.equal(portraitUploads, beforeUpload + 1, 'the applicant used the shared editor and uploaded a 500 × 500 PNG');
        await shot(page, `${engine}-registration-portrait`);
        step(`${engine} at 390px: cropped, previewed, kept the background and uploaded a 500 × 500 PNG`);
      } finally {
        await browser.close();
      }
    }
  } finally {
    await rpc('update_season', { p_season: season, p_fields: { archived: true } });
    await rpc('update_division', { p_division: divisionId, p_fields: { archived: true } });
    await target.cleanup();
  }
  console.log(JSON.stringify(evidence, null, 2));
  process.exit(0);
}

let n = 0;
let firstApplicant = null;
for (const engine of ['chromium', 'webkit']) {
  const browser = await playwright[engine].launch();
  for (const width of [320, 390, 768, 1280]) {
    // Exercise both the sole-hostel question and the ordinary two-hostel question in each engine.
    if (width === 320 || width === 390) await setGangaRetired(width === 320);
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
    await rememberNo(page);
    await shot(page, `${label}-2-who-you-are`);
    const values = { name: `Walkthrough Player ${n}`, roll: `2030${tag.replace(/[^a-z0-9]/g, '').slice(-10)}${n}`, jersey: '10', rank: '4821', rating: '70', stat: '60', shotPosition: `${label}-4b-position` };
    let sampled = false;
    await answerUntilRegister(page, values, async () => {
      // A bad number is refused in the browser, with the dictator's message, before the next question.
      if (sampled || !(await has(page.getByLabel(/Mobile number/)))) return;
      sampled = true;
      await page.getByLabel(/Mobile number/).fill('12345');
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByText('Enter a 10-digit Indian mobile number').waitFor();
      await shot(page, `${label}-3-details-error`);
      await page.getByLabel(/Mobile number/).fill('9876543210');
      await shot(page, `${label}-4-card-filling`);
    });
    assert.ok(sampled, 'the mobile number was asked');
    await shot(page, `${label}-5-sign`);
    const submitted = page.waitForResponse((response) => response.url().includes('/api/registration/write')
      && response.request().method() === 'POST' && response.request().postDataJSON()?.action === 'submit');
    await page.getByRole('button', { name: 'Register', exact: true }).click();
    const answer = await submitted.catch(async (error) => {
      const alerts = await page.getByRole('alert').allTextContents();
      const question = await page.locator('[data-question]').getAttribute('data-question');
      throw new Error(`Registration did not submit on question "${question}". ${alerts.join(' ')}`, { cause: error });
    });
    assert.ok(answer.ok(), `submit answered ${answer.status()}: ${await answer.text()}`);
    // The signing moment, sampled while it plays.
    await page.getByRole('status', { name: 'Registered' }).waitFor();
    await page.waitForTimeout(1100);
    await shot(page, `${label}-6-signing-moment`);
    await page.getByRole('status', { name: 'Registered' }).waitFor({ state: 'detached', timeout: 6000 });
    await page.getByRole('heading', { name: "You're registered." }).waitFor();
    await shot(page, `${label}-7-confirmed`);
    // An edit keeps the submission time.
    // Details stay out of the way until asked for: a row opens them in a sheet.
    assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).count(), 0, 'details are behind a row');
    await page.getByRole('button', { name: /^Your details/ }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    await page.waitForTimeout(500); // the sheet has risen
    await shot(page, `${label}-7b-details-sheet`);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel(/Mobile number/).fill('9123456789');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByText('Your details are saved.', { exact: true }).waitFor();
    // Withdrawing, then registering again, leads back to the form (not a dead button), and the server takes it.
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Withdraw', exact: true }).click();
    await page.getByRole('heading', { name: 'Withdrawn.' }).waitFor();
    await page.getByRole('button', { name: 'Register again' }).click();
    // The player exists now, so the FUT details their card lacks are asked too, and all of them are required.
    await answerUntilRegister(page, values);
    await page.getByRole('button', { name: 'Register', exact: true }).click();
    await page.getByRole('heading', { name: "You're registered." }).waitFor().catch(async (e) => { if (shots) await page.screenshot({ path: join(shots, `${label}-again-failed.png`), fullPage: true }); throw e; });
    await context.close();
    evidence.steps.push(`${label}: registered, edited`);
    // The one refusal the run asks for on purpose (a 400 x 400 portrait) is not a page problem.
    assert.deepEqual(problemsSeen.filter((p) => !/favicon|ResizeObserver|Failed to load resource|^400 \S+\/api\/registration\/portrait/.test(p)), [], `${label}: page problems`);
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
    await page.getByRole('region', { name: 'Your registration' }).waitFor();
    await answerUntilRegister(page, { name: 'Rina R', jersey: '7', rank: '4821', rating: '72', stat: '58' });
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

const short = tag.replace(/[^a-z0-9]/g, '').slice(-8);
const asked = (page, label) => page.evaluate((text) => [...document.querySelectorAll('label, legend, [data-question]')].some((e) => e.textContent.includes(text)), label);

if (target.local) {
// A legacy player waiting for this email: never asked whether they played before, and linked on registering.
const legacyAccount = await db.account(`${tag}-legacy@iiitkottayam.ac.in`);
ids.push(legacyAccount.id);
const [legacyPlayer] = localInsert('players', [{ first_name: 'Lena', last_name: `Legacy${short}` }]);
localInsert('player_link_keys', [{ player_id: legacyPlayer.id, email: legacyAccount.email.toLowerCase() }]);
{
  const browser = await playwright.webkit.launch();
  const { page, context, problemsSeen } = await device(browser, { width: 390, height: 800 }, legacyAccount);
  await page.goto(`${site}${path}`, { waitUntil: 'load' });
  let playedAsked = false;
  await answerUntilRegister(page, { name: 'Lena L', roll: `2030lg${short}`, phone: '9876500001', jersey: '4', rank: '1200', rating: '68', stat: '55' },
    async () => { playedAsked ||= await asked(page, 'played in Super League before'); });
  assert.equal(playedAsked, false, 'a legacy player matched by email is never asked whether they played before');
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.getByRole('heading', { name: "You're registered." }).waitFor();
  await shot(page, 'webkit-390-10-legacy-confirmed');
  await context.close();
  await browser.close();
  assert.deepEqual(problemsSeen.filter((p) => !/favicon|ResizeObserver|Failed to load resource/.test(p)), [], 'legacy: page problems');
  const [linked] = await db.select('players', `id=eq.${legacyPlayer.id}&select=user_id`);
  assert.equal(linked.user_id, legacyAccount.id, 'the legacy player is linked to the account');
  step('A legacy player matched by email registered without being asked about earlier seasons, and their record was linked');
}

// A claimer: picks their earlier player, waits in review, and the dictator links them from the Review queue.
const claimer = await db.account(`${tag}-claimer@iiitkottayam.ac.in`);
ids.push(claimer.id);
const [claimable] = localInsert('players', [{ first_name: 'Clem', last_name: `Claimable${short}` }]);
{
  const browser = await playwright.chromium.launch();
  const applicant = await device(browser, { width: 390, height: 800 }, claimer);
  const { page } = applicant;
  await page.goto(`${site}${path}`, { waitUntil: 'load' });
  await requestMatch(page, `Claimable${short}`);
  await shot(page, 'chromium-390-11-claim-in-review');

  // The dictator, in the dashboard: the funnel's figures equal the lists they open, then the claim is linked.
  const admin = await device(browser, { width: 1280, height: 900 }, dictator);
  const a = admin.page;
  // Every dashboard page has its own address: the season's Registration, one page in parts.
  await a.goto(`${site}/dictator/${slug}/${tag}/registration`, { waitUntil: 'load' });
  const applicants = a.getByRole('region', { name: 'Applicants', exact: true });
  await applicants.getByRole('list', { name: 'Applicants' }).waitFor();
  const figures = applicants.locator('button[aria-pressed]');
  const checked = [];
  for (let i = 0; i < await figures.count(); i += 1) {
    const figure = figures.nth(i);
    // A status figure is its number; a hostel or year row is "2 · 1 confirmed" with the count in bold.
    const value = Number((await (await has(figure.locator('b')) ? figure.locator('b') : figure.locator('.tabular-nums')).first().innerText()).trim());
    const label = (await figure.innerText()).replace(/\s+/g, ' ').trim();
    await figure.click();
    // The list settles on what the figure counts; if it never does, the count it shows is the failure.
    await a.waitForFunction((want) => {
      const list = document.querySelector('ul[aria-label="Applicants"]');
      const empty = [...document.querySelectorAll('p')].some((p) => p.textContent === 'No applicants here.');
      return want === 0 ? empty : list?.children.length === Math.min(want, 8);
    }, value, { timeout: 8000 }).catch(() => {});
    // The list shows its first eight rows until "Show all" is pressed.
    const more = applicants.getByRole('button', { name: /^Show all/ });
    if (await has(more)) await more.click();
    const shown = value === 0 && await has(applicants.getByText('No applicants here.')) ? 0
      : await applicants.getByRole('list', { name: 'Applicants' }).getByRole('listitem').count();
    assert.equal(shown, value, `${label}: the figure equals the list it opens`);
    checked.push(`${label} = ${shown}`);
  }
  evidence.funnel = checked;
  assert.ok(checked.length >= 7, 'the five status figures and the breakdowns were each opened');
  await shot(a, 'chromium-1280-12-funnel');
  // Registration is one page: the rail jumps to its Review part.
  await a.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: /Review/ }).click();
  const review = a.getByRole('region', { name: 'Review', exact: true });
  await review.getByRole('list', { name: 'Requests to review' }).getByRole('listitem').filter({ hasText: claimer.email }).getByRole('button').click();
  const panel = a.getByRole('dialog');
  await panel.getByText('Says they played before').waitFor();
  await shot(a, 'chromium-1280-13-review-panel');
  await panel.getByRole('list', { name: /could be/ }).getByRole('button', { name: `Link Clem Claimable${short}` }).click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Link', exact: true }).click();
  await a.getByRole('status').filter({ hasText: /is linked to Clem Claimable/ }).waitFor();
  await shot(a, 'chromium-1280-14-review-linked');
  assert.deepEqual(admin.problemsSeen.filter((p) => !/favicon|ResizeObserver|Failed to load resource|\/api\/players\?division=/.test(p)), [], 'dictator: page problems');
  await admin.context.close();

  const phone = await device(browser, { width: 390, height: 844 }, dictator);
  const mobile = phone.page;
  await mobile.goto(`${site}/dictator/${slug}/${tag}/registration#window`, { waitUntil: 'load' });
  const windowSection = mobile.getByRole('region', { name: 'Window and limits' });
  const editor = mobile.getByRole('dialog');
  await windowSection.getByRole('button', { name: 'Edit' }).click();
  const asks = editor.getByRole('switch', { name: 'Applicants may ask to captain' });
  assert.equal(await asks.isChecked(), false);
  await editor.getByText('Applicants may ask to captain', { exact: true }).click();
  assert.equal(await asks.isChecked(), true);
  await shot(mobile, 'chromium-390-registration-window-switch');
  await editor.getByRole('button', { name: 'Save' }).click();
  await windowSection.getByText('Allowed', { exact: true }).waitFor();
  await mobile.getByRole('status').filter({ hasText: 'Settings saved.' }).waitFor();
  assert.equal((await worker(base, dictator.token)).settings.captain_applications, true);
  await windowSection.getByRole('button', { name: 'Edit' }).click();
  await editor.getByText('Applicants may ask to captain', { exact: true }).click();
  await editor.getByRole('button', { name: 'Save' }).click();
  await windowSection.getByText('Off', { exact: true }).waitFor();
  const hostelList = mobile.getByRole('list', { name: 'Hostel list' });
  await hostelList.getByRole('button', { name: 'Ganga Block', exact: true }).click();
  await editor.getByRole('button', { name: 'Retire', exact: true }).click();
  const retired = mobile.getByRole('status').filter({ hasText: 'Ganga Block retired.' });
  await retired.waitFor();
  const toastBox = await retired.locator('p').boundingBox();
  assert.ok(toastBox.y + toastBox.height <= 844 - 16, 'the toast sits above the bottom of the viewport');
  await mobile.mouse.move(toastBox.x + toastBox.width / 2, toastBox.y + toastBox.height / 2);
  await mobile.mouse.down();
  await mobile.mouse.move(toastBox.x + toastBox.width / 2, toastBox.y + toastBox.height / 2 + 48);
  await mobile.mouse.up();
  await retired.waitFor({ state: 'hidden', timeout: 1000 });
  await hostelList.getByRole('button', { name: 'Ganga Block Retired' }).click();
  await editor.getByRole('button', { name: 'Bring back' }).click();
  await hostelList.getByRole('button', { name: 'Ganga Block', exact: true }).waitFor();
  assert.equal((await worker(base, dictator.token)).hostels.find((h) => h.name === 'Ganga Block').retired_at, null);
  await phone.context.close();
  step('At 390 px the dictator saved the captain applications switch, then retired and restored a hostel from its row');

  await page.reload({ waitUntil: 'load' });
  await answerUntilRegister(page, { roll: `2030cl${short}`, phone: '9876500002', jersey: '6', rank: '1300', rating: '66', stat: '57' });
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.getByRole('heading', { name: "You're registered." }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Almost there.' }).count(), 0, 'the claimer is confirmed');
  await applicant.context.close();
  await browser.close();
  const [linked] = await db.select('players', `id=eq.${claimable.id}&select=user_id`);
  assert.equal(linked.user_id, claimer.id, 'the claimed player is linked to the claimer');
  step('A claimer waited in review; the dictator opened every funnel figure (each equal to its list) and linked the claim from the Review queue');
}

}

// A bad mobile number sent straight to the Worker, the interface bypassed, is refused with the dictator's message.
{
  const direct = await db.account(`${tag}-direct@iiitkottayam.ac.in`);
  ids.push(direct.id);
  const refused = await workerRaw(`/registration/submit?division=${slug}&season=${tag}`, direct.token, 'POST', {
    identity: { legal_name: 'Direct Dee', roll_number: `2030dr${short}` },
    answers: { phone: '12345', positions: ['CM'], foot: 'right', jersey: 8, custom: { entrance_rank: '1' } },
  });
  assert.equal(refused.status, 400);
  assert.equal(refused.message, 'Enter a 10-digit Indian mobile number');
  step('A bad mobile number sent to the Worker without the interface was refused with the form’s message');
  // Every FUT detail is required: a submission without the card is refused, whatever the interface does.
  const directHostel = (await worker(`/registration?division=${slug}&season=${tag}`, direct.token)).hostels[0].id;
  const noCard = await workerRaw(`/registration/submit?division=${slug}&season=${tag}`, direct.token, 'POST', {
    identity: { legal_name: 'Direct Dee', roll_number: `2030dr${short}` },
    answers: { phone: '9876543210', hostel: directHostel, positions: ['CM'], foot: 'right', jersey: 8, custom: { entrance_rank: '1' } },
  });
  assert.equal(noCard.status, 400);
  assert.equal(noCard.message, 'Your card is missing: portrait, play style, overall rating, Pace, Shooting, Passing, Dribbling, Defending, Physicality');
  step('A submission sent to the Worker without the card was refused, naming every missing part');
}

// A returning player in a second season with published rules: asked nothing they gave before, must accept the rules,
// keeps their player, and edits their card.
const season2Slug = `${tag}-b`;
const season2 = await rpc('create_season', { p_division: divisionId, p_slug: season2Slug, p_name: 'Registration 2031', p_starts_on: null, p_ends_on: null, p_format: 'league' });
await rpc('update_season', { p_season: season2, p_fields: { visibility: 'public' } });
await db.call(`/rest/v1/season_sections?season_id=eq.${season2}&section_key=in.(registration,rules)`, { method: 'PATCH', body: JSON.stringify({ enabled: true, nav_visible: true }) });
const base2 = `/admin/seasons/${season2}/registration`;
const config2 = await worker(base2, dictator.token);
await worker(`${base2}/form/draft`, dictator.token, 'PUT', { fields: config2.defaults.fields, questions: [] });
await worker(`${base2}/form/publish`, dictator.token, 'POST');
await worker(`${base2}/settings`, dictator.token, 'PUT', { ...open, squad_min: 7, squad_max: 12 });
await rpc('save_rules_draft', { p_season: season2, p_blocks: [{ id: 'a', type: 'notice', hidden: false, tone: 'info', body: 'Play fair.' }] });
await rpc('publish_rules', { p_season: season2 });
const [rules2] = await db.select('season_rules_versions', `season_id=eq.${season2}&select=id`);
{
  const browser = await playwright.webkit.launch();
  const { page, context, problemsSeen } = await device(browser, { width: 390, height: 800 }, firstApplicant);
  await page.goto(`${site}/${slug}/${season2Slug}/registration`, { waitUntil: 'load' });
  let identityAsked = false;
  await answerUntilRegister(page, { jersey: '10' }, async () => {
    for (const label of ['Roll number', 'Mobile number', 'Player name']) identityAsked ||= await has(page.getByLabel(label));
  });
  assert.equal(identityAsked, false, 'a returning player is not asked their name, roll number or mobile again');
  assert.equal(await page.getByRole('button', { name: 'Register', exact: true }).getAttribute('aria-disabled'), 'true', 'Register waits for the rules');
  await page.getByRole('button', { name: 'Register', exact: true }).click({ force: true });
  await page.getByText('Agree to the rules first').waitFor();
  assert.equal((await db.select('player_applications', `season_id=eq.${season2}&user_id=eq.${firstApplicant.id}&status=neq.draft&select=id`)).length, 0, 'nothing is sent before the rules are accepted');
  assert.equal(await page.getByRole('link', { name: 'rules', exact: true }).getAttribute('target'), '_blank', 'the rules open in a new tab');
  await shot(page, 'webkit-390-14-rules-required');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.getByRole('heading', { name: "You're registered." }).waitFor();
  // The card editor saves to the player.
  await page.getByRole('button', { name: /^Your card/ }).click();
  await page.getByLabel('Overall').fill('77');
  const saved = page.waitForResponse((r) => r.url().includes('update_my_player'));
  await page.getByRole('button', { name: 'Save my card' }).click();
  assert.ok((await saved).ok(), 'the card saved');
  await shot(page, 'webkit-390-15-card-saved');
  await context.close();
  await browser.close();
  assert.deepEqual(problemsSeen.filter((p) => !/favicon|ResizeObserver|Failed to load resource/.test(p)), [], 'second season: page problems');
  const [first] = await db.select('player_applications', `season_id=eq.${season}&user_id=eq.${firstApplicant.id}&select=player_id`);
  const [second] = await db.select('player_applications', `season_id=eq.${season2}&user_id=eq.${firstApplicant.id}&select=player_id,status,rules_version_id`);
  assert.deepEqual(second, { player_id: first.player_id, status: 'confirmed', rules_version_id: rules2.id }, 'same player, confirmed, with the accepted rules version');
  const [card] = await db.select('players', `id=eq.${first.player_id}&select=overall_rating`);
  assert.equal(card.overall_rating, 77, 'the card edit is stored');
  step('A returning player registered for a second season without retyping, had to accept the published rules, kept their player and saved a card edit');
}

// Closed: the server refuses, and the page says so.
await worker(`${base}/settings`, dictator.token, 'PUT', { opens_at: new Date(Date.now() - 3 * 86400000).toISOString(), closes_at: new Date(Date.now() - 1000).toISOString() });
{
  const browser = await playwright.chromium.launch();
  const { page, context } = await device(browser, { width: 390, height: 800 }, firstApplicant);
  await page.goto(`${site}${path}`, { waitUntil: 'load' });
  await page.getByRole('status', { name: 'Closed' }).waitFor();
  await page.getByRole('heading', { name: "You're registered." }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Edit', exact: true }).count(), 0);
  await shot(page, 'chromium-390-8-closed');
  await context.close();
  await browser.close();
  const late = await workerRaw(`/registration/me?division=${slug}&season=${tag}`, firstApplicant.token, 'PUT', { answers: { phone: '9000000000', positions: ['CM'], foot: 'right', jersey: 9 } });
  assert.equal(late.status, 400);
  assert.equal(late.message, 'Registration has closed');
  step('After the close the page offers no edit and the server refuses one');
}

evidence.database.applications = (await db.select("player_applications", `season_id=eq.${season}&status=neq.draft&user_id=in.(${ids.join(',')})&select=status,submitted_at,updated_at`)).length;
evidence.database.rosterPlaces = (await db.select('roster_memberships', `season_id=eq.${season}&select=id`)).length;
const players = await db.select('players', `user_id=in.(${ids.join(',')})&select=id`);
evidence.database.players = players.length;
// Every player this run registered holds a complete card: portrait, rating, play style, foot and all six stats.
const cards = await db.select('players', `user_id=in.(${ids.join(',')})&select=id,image_url,overall_rating,attributes`);
const incomplete = cards.filter((c) => !c.image_url || c.overall_rating == null || !c.attributes?.playStyle || !c.attributes?.bio?.preferredFoot
  || ['Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality'].some((k) => c.attributes?.stats?.[k]?.total == null));
evidence.database.incompleteCards = incomplete.length;
assert.equal(incomplete.length, 0, `every registered player has a complete card: ${JSON.stringify(incomplete)}`);
assert.ok(portraitUploads > 0, 'the shared editor uploaded a prepared portrait');
evidence.database.roles = (await db.select('user_roles', `user_id=in.(${ids.filter((i) => i !== dictator.id).join(',')})&select=role`)).length;
const expected = target.local ? 10 : 8; // eight applicants, plus the legacy player and the claimer locally
assert.equal(evidence.database.applications, expected, 'one application per applicant');
assert.equal(evidence.database.players, expected, 'one player each, none for the returning check or the refused direct call');
assert.equal(evidence.database.rosterPlaces, 0);
assert.equal(evidence.database.roles, 0);
// Leave nothing in the dashboard: both seasons and the reused division are archived (a later run brings the division back).
for (const id of [season, season2]) await rpc('update_season', { p_season: id, p_fields: { archived: true } });
await rpc('update_division', { p_division: divisionId, p_fields: { archived: true } });
// The accounts this run made are deleted (staging's seed refuses to run past 20 non-fixture accounts).
await target.cleanup();
console.log(JSON.stringify(evidence, null, 2));
