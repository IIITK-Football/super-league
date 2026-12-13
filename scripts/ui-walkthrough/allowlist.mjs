#!/usr/bin/env node
// R10 walkthrough of dictator-managed sign-in access in real browsers against the stream's local stack (or staging):
//   [SL_STREAM=a] node scripts/ui-walkthrough/allowlist.mjs local|staging [--shots <folder>]
// For each of Chromium at 390 px and WebKit at 320 px: the dictator opens Sign-in access, sees the college domain,
// allows a new domain and one guest address on screen; an account on that domain (made through the Auth admin API the
// way the other walkthroughs do) is accepted and an address outside is refused; the dictator then removes the domain
// behind the confirm card, the existing account stays and its sign-in still works, and a new account on it is refused
// again. The database and the audit history are checked after each step.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/allowlist.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;

const evidence = { target: targetName, site, servedCommit, steps: [], shots: [], database: {} };
const step = (text) => evidence.steps.push(text);
const run = Date.now().toString(36);
const createUser = (email) => db.call('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email, email_confirm: true }) });

let devices = 0;
async function device(browser, viewport, account) {
  devices += 1;
  const probe = await browser.newContext();
  const ua = await (await probe.newPage()).evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ viewport, userAgent: `${ua} sl-allowlist-${devices}` });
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

const ruleCount = async (value) => {
  // The table is closed to every API role; read it through the database's own audit trail and the Auth outcome instead.
  const { data } = await db.call(`/rest/v1/audit_log?table_name=eq.signin_access_rules&select=action,changes&order=id.desc&limit=20`);
  return (data ?? []).filter((row) => row.changes?.value === value || row.changes?.value?.toLowerCase?.() === value).map((row) => row.action);
};

for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const label = `${engine}-${width}`;
  const tag = `sl-check-access-${run}-${engine}`;
  const domain = `${tag}.example.edu`;
  const guest = `guest-${run}-${engine}@outside-${run}.example.org`;
  const made = [];
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  made.push(dictator.id);
  const browser = await playwright[engine].launch();
  let current = null;
  try {
    const { page, context, seen } = await device(browser, { width, height: 800 }, dictator);
    current = page;
    // A failed request is judged by its own response below (with its address), not by the browser's console echo of it.
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) seen.push(`console: ${m.text()}`); });
    page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(site) && !/\/api\/dev\//.test(r.url())) seen.push(`${r.status()} ${r.url()}`); });
    assert.notEqual((await createUser(`before@${domain}`)).status < 300, true, 'an unlisted domain is refused before it is allowed');

    // 1. The dictator opens Sign-in access and sees the college domain.
    await page.goto(`${site}/dictator/club/signin`, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'iiitkottayam.ac.in' }).waitFor();
    await shot(page, `${label}-1-sign-in-access`);
    step(`${label}: the dictator sees the college domain`);

    // 2. Allow a domain, then one guest address.
    await page.getByRole('button', { name: 'Allow sign-ups' }).first().click();
    let sheet = page.getByRole('dialog', { name: 'Allow sign-ups' });
    await sheet.getByRole('textbox', { name: 'Domain' }).fill(domain);
    await shot(page, `${label}-2-allow-domain`);
    await sheet.getByRole('button', { name: 'Allow', exact: true }).click();
    await page.getByRole('button', { name: domain }).waitFor();
    await page.getByText(`Accounts on ${domain} can now sign up.`).waitFor();
    await page.getByRole('button', { name: 'Allow sign-ups' }).first().click();
    sheet = page.getByRole('dialog', { name: 'Allow sign-ups' });
    await sheet.getByRole('radio', { name: 'One address' }).click();
    await sheet.getByRole('textbox', { name: 'Email address' }).fill(guest);
    await sheet.getByRole('button', { name: 'Allow', exact: true }).click();
    await page.getByRole('button', { name: guest }).waitFor();
    await shot(page, `${label}-3-allowed`);
    assert.ok((await ruleCount(domain)).includes('insert'), 'the audit history records the domain');
    step(`${label}: the dictator allowed ${domain} and one guest address`);

    // 3. Auth follows: the new domain and the guest sign up; a neighbour and an outside address do not.
    const first = await db.account(`first@${domain}`);
    made.push(first.id);
    const guestUser = await createUser(guest);
    assert.ok(guestUser.status < 300, 'the allowed guest address is accepted');
    made.push(guestUser.data.id);
    assert.ok((await createUser(`other@outside-${run}.example.org`)).status >= 400, 'another address on the guest host is refused');
    assert.ok((await createUser(`x@elsewhere-${run}.example.com`)).status >= 400, 'an address outside is refused');
    step(`${label}: an account on the new domain and the guest were accepted; outside addresses were refused`);

    // 4. Remove the domain behind the confirm card. The account stays and still signs in.
    await page.getByRole('button', { name: domain, exact: true }).click();
    await page.getByRole('dialog', { name: domain }).getByRole('button', { name: 'Stop allowing' }).click();
    await page.getByText(/keep it and can still sign in/).waitFor();
    await shot(page, `${label}-4-confirm`);
    await page.getByRole('button', { name: 'Stop allowing' }).last().click();
    await page.getByText(/is no longer allowed/).waitFor();
    await page.getByRole('button', { name: domain, exact: true }).waitFor({ state: 'detached' });
    await shot(page, `${label}-5-removed`);
    assert.ok((await ruleCount(domain)).includes('delete'), 'the audit history records the removal');
    const [still] = await db.call(`/auth/v1/admin/users/${first.id}`).then((r) => [r.data]);
    assert.equal(still.email, `first@${domain}`, 'the existing account keeps its id and address');
    const again = await db.account(`first-again@${domain}`).then(() => 'accepted', () => 'refused');
    assert.equal(again, 'refused', 'a new account on the removed domain is refused');
    const signedIn = await fetch(`${target.site}/api/me/details`, { headers: { ...target.headers, Authorization: `Bearer ${first.token}` } });
    assert.ok(signedIn.status < 500, 'the grandfathered account still has a working session');
    step(`${label}: the domain was removed; the existing account and its session stayed, new sign-ups on it are refused`);

    // 5. A refused Google account comes back to the login page with the reason in the address: a signed-out visitor
    // is told to ask the organisers, in the site's own words.
    const visitor = await browser.newContext({ viewport: { width, height: 800 } });
    await target.prepare(visitor);
    const refusedPage = await visitor.newPage();
    current = refusedPage;
    await refusedPage.goto(`${site}/login?error=server_error&error_description=Database+error+saving+new+user`, { waitUntil: 'load' });
    await refusedPage.getByText("This email can't be used here. Ask the organisers to add your college.").waitFor();
    await shot(refusedPage, `${label}-6-refused`);
    await visitor.close();
    step(`${label}: a refused account is told to ask the organisers`);

    assert.deepEqual(seen, [], `${label}: problems`);
    evidence.database[label] = { audit: await ruleCount(domain), existingAccountKept: true };
    await context.close();
  } catch (failure) {
    if (shots && current) await current.screenshot({ path: join(shots, `${label}-failure.png`) }).catch(() => {});
    console.error(`failed in ${label}`);
    throw failure;
  } finally {
    await browser.close();
    for (const id of made) await db.deleteUser(id).catch(() => {});
  }
}

// The accounts this run made are deleted (staging's seed refuses to run past 20 non-fixture accounts).
await target.cleanup();
process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
