#!/usr/bin/env node
// R10 walkthrough of the division logo, in a real browser:
//   node scripts/ui-walkthrough/division-logo.mjs local     the running local site (http://localhost:5173) and Worker
//   node scripts/ui-walkthrough/division-logo.mjs staging   the staging site, behind Cloudflare Access (Keychain token)
// A temporary dictator, a normal user and a public test division are created through the target's own Auth and Data
// API, then removed. The dictator opens Divisions & Seasons, sees "no logo", chooses a synthetic PNG (drawn here), sees
// the preview, saves it, and a visitor sees it in the region bar; the dictator replaces it (the old file is gone) and
// removes it (the name remains, no image). A normal user's upload is refused. Prints one JSON evidence document.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serverApi } from '../parity/lib.mjs';
import { makePng } from '../media-fixtures.mjs';
import { loadEnvText, STAGING_REF, verifyTarget } from '../staging-checks.mjs';
import { accessHeaders, verifySite } from '../staging-media-check.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = createRequire(join(root, 'frontend/package.json'))('playwright');
const target = process.argv[2];
if (!['local', 'staging'].includes(target)) throw new Error('usage: node scripts/ui-walkthrough/division-logo.mjs local|staging');
const local = target === 'local';

function connection() {
  if (!local) {
    const env = loadEnvText(readFileSync(join(root, '.env.staging.local'), 'utf8'));
    const site = (process.env.STAGING_SITE_URL || 'https://develop.super-league.pages.dev').replace(/\/+$/, '');
    const issues = [...verifyTarget(env), ...verifySite(site)];
    if (issues.length) throw new Error(issues.join('; '));
    return { site, access: accessHeaders(), storageKey: `sb-${STAGING_REF}-auth-token`,
      db: serverApi({ url: `https://${STAGING_REF}.supabase.co`, secretKey: env.SUPABASE_SECRET_KEY, publishableKey: env.SUPABASE_PUBLISHABLE_KEY }) };
  }
  const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: root, encoding: 'utf8' });
  if (status.status !== 0) throw new Error('Local Supabase must be running.');
  const keys = JSON.parse(status.stdout.slice(status.stdout.indexOf('{')));
  if (keys.API_URL !== 'http://127.0.0.1:54321') throw new Error('Refusing: not this repository\'s local stack.');
  return { site: 'http://localhost:5173', access: {}, storageKey: 'sb-127-auth-token',
    db: serverApi({ url: keys.API_URL, secretKey: keys.SECRET_KEY, publishableKey: keys.PUBLISHABLE_KEY }) };
}

const { site, access, storageKey, db } = connection();
const tag = `sl-check-logo-${Date.now().toString(36)}`;
const steps = [];
const note = (scenario, outcome) => steps.push({ scenario, outcome });
const ids = [];
let divisionId;
let browser;

try {
  const version = await fetch(`${site}/version.json`, { headers: access }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  const normal = await db.account(`${tag}-normal@iiitkottayam.ac.in`);
  ids.push(dictator.id, normal.id);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const as = db.as(dictator.token);
  const created = await as('/rest/v1/rpc/create_division', { method: 'POST', body: JSON.stringify({ p_fields: { slug: tag, name: `Logo check ${tag.slice(-5)}`, short_name: 'LCK' } }) });
  assert.ok(created.status < 300, `create_division answered ${created.status}`);
  divisionId = created.data;
  await as('/rest/v1/rpc/update_division', { method: 'POST', body: JSON.stringify({ p_division: divisionId, p_fields: { visibility: 'public' } }) });
  const divisionName = `Logo check ${tag.slice(-5)}`;

  const dir = mkdtempSync(join(tmpdir(), 'sl-division-logo-'));
  const first = join(dir, 'first.png');
  const second = join(dir, 'second.png');
  writeFileSync(first, makePng(256, 256, 'badge', 3));
  writeFileSync(second, makePng(320, 320, 'badge', 6));

  browser = await chromium.launch();
  const open = async (account) => {
    const context = await browser.newContext();
    if (!local && Object.keys(access).length) await context.route(`${site}/**`, (route) => route.continue({ headers: { ...route.request().headers(), ...access } }));
    await context.addInitScript(([key, session, slug]) => {
      if (session) localStorage.setItem(key, JSON.stringify(session));
      sessionStorage.setItem('league:division', slug);
    }, [storageKey, account?.session ?? null, tag]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('dialog', (dialog) => dialog.accept());
    return page;
  };
  const admin = await open(dictator);
  const visitor = await open(null);
  const regionImage = (page) => page.locator('nav[aria-label="Divisions"] a[aria-current="page"] img');

  // 1. The dictator opens the division's Logo section and sees there is no logo.
  await admin.goto(`${site}/dictator`, { waitUntil: 'domcontentloaded' });
  await admin.getByRole('button', { name: 'Divisions & Seasons' }).click();
  await admin.getByRole('list', { name: 'Divisions', exact: true }).getByRole('listitem').filter({ hasText: `/${tag}` })
    .getByRole('button', { name: 'Seasons', exact: true }).click();
  const section = admin.getByRole('region', { name: `Logo of ${divisionName}` });
  await section.getByText('No logo. The division shows its name instead.').waitFor();
  note('no logo', 'the Logo section says there is no logo and the name shows instead');

  // 2. Choose, preview, save.
  await section.getByLabel(/choose a png/i).setInputFiles(first);
  await section.getByRole('img', { name: 'Preview of the new logo' }).waitFor();
  const saved = admin.waitForResponse((r) => r.url().endsWith(`/admin/divisions/${divisionId}/logo`) && r.request().method() === 'POST');
  await section.getByRole('button', { name: 'Save logo' }).click();
  assert.equal((await saved).status(), 200);
  await section.getByRole('img', { name: `${divisionName} logo` }).waitFor();
  const firstUrl = await section.getByRole('img', { name: `${divisionName} logo` }).getAttribute('src');
  assert.match(firstUrl, new RegExp(`/divisions/${divisionId}/[0-9a-f-]+\\.png`));
  note('upload', `saved under a server key (${firstUrl.split('/').slice(-3).join('/')})`);

  // 3. A visitor sees it in the region bar.
  await visitor.goto(`${site}/`, { waitUntil: 'domcontentloaded' });
  await regionImage(visitor).waitFor();
  assert.equal(await regionImage(visitor).getAttribute('src'), firstUrl);
  await regionImage(visitor).evaluate((img) => (img.complete && img.naturalWidth > 0 ? true : new Promise((resolve, reject) => {
    img.addEventListener('load', () => resolve(true));
    img.addEventListener('error', () => reject(new Error('the logo image failed to load')));
    setTimeout(() => reject(new Error('the logo image did not load in time')), 10000);
  }))).catch(async (error) => { throw new Error(`${error.message} (the address answers ${(await fetch(firstUrl, { headers: firstUrl.startsWith(site) ? access : {} })).status})`); });
  note('visitor sees it', 'the region bar of the selected division shows the logo and the image loads');

  // 4. Replace: a new address, and the old file is gone.
  await section.getByLabel(/choose a png/i).setInputFiles(second);
  const replaced = admin.waitForResponse((r) => r.url().endsWith(`/admin/divisions/${divisionId}/logo`) && r.request().method() === 'POST');
  await section.getByRole('button', { name: 'Save logo' }).click();
  assert.equal((await replaced).status(), 200);
  await admin.waitForFunction(([name, old]) => [...document.querySelectorAll('img')].some((i) => i.alt === name && i.src !== old), [`${divisionName} logo`, firstUrl]);
  const secondUrl = await section.getByRole('img', { name: `${divisionName} logo` }).getAttribute('src');
  assert.notEqual(secondUrl, firstUrl);
  const old = await fetch(firstUrl, { headers: firstUrl.startsWith(site) ? access : {} });
  assert.equal(old.status, 404, 'the replaced file is deleted');
  note('replace', 'a new address is saved and the old file answers 404');

  // 5. Remove: the name remains and no image is drawn.
  const removed = admin.waitForResponse((r) => r.url().endsWith(`/admin/divisions/${divisionId}/logo`) && r.request().method() === 'DELETE');
  await section.getByRole('button', { name: 'Remove logo' }).click();
  assert.equal((await removed).status(), 200);
  await section.getByText('No logo. The division shows its name instead.').waitFor();
  await visitor.reload({ waitUntil: 'domcontentloaded' });
  await visitor.locator('nav[aria-label="Divisions"] a[aria-current="page"]').waitFor();
  assert.equal(await regionImage(visitor).count(), 0);
  assert.ok((await visitor.locator('nav[aria-label="Divisions"] a[aria-current="page"]').innerText()).length > 0, 'the name is shown');
  note('remove', 'the Logo section is empty again and a visitor sees the name with no image');

  // 6. A normal user cannot change it.
  const body = new FormData();
  body.set('logo', new File([readFileSync(first)], 'logo.png', { type: 'image/png' }));
  const refused = await fetch(`${site}/api/admin/divisions/${divisionId}/logo`, { method: 'POST', headers: { ...access, Authorization: `Bearer ${normal.token}` }, body });
  assert.equal(refused.status, 403);
  note('denied', 'a normal user\'s upload answers 403 and stores nothing');

  console.log(JSON.stringify({ target, site, commit: version.commit ?? null, steps }, null, 1));
} finally {
  if (browser) await browser.close();
  if (divisionId) await db.remove('divisions', `id=eq.${divisionId}`);
  for (const id of ids) await db.deleteUser(id);
}
