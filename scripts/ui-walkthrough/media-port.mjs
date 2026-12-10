// Walkthrough: the dictator's Media screen. Plan, copy and verify, change the stored addresses, undo, change them again;
// then every changed address is read from its new bucket. Chromium at 390 does the whole cycle, WebKit at 320 checks the
// screen fits. Synthetic data only: local, or staging (never production).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const [name, flag, shots] = process.argv.slice(2);
if (!['local', 'staging'].includes(name) || (flag && (flag !== '--shots' || !shots))) {
  throw new Error('usage: node scripts/ui-walkthrough/media-port.mjs local|staging [--shots <folder>]');
}
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, name);
const { db, site } = target;
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const tag = `media-port-${Date.now().toString(36)}`;
const steps = [];
const fits = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');

const open = async (browser, width, dictator) => {
  const context = await browser.newContext({ viewport: { width, height: 844 }, userAgent: `SuperLeagueWalkthrough/${tag}-${width}`, reducedMotion: 'reduce' });
  await target.prepare(context);
  await context.addInitScript(([storage, session]) => localStorage.setItem(storage, JSON.stringify(session)), [target.storageKey, dictator.session]);
  const page = await context.newPage();
  await page.goto(`${site}/dictator/club/media`);
  await page.getByRole('heading', { name: 'Media', exact: true }).waitFor();
  return { context, page };
};
// A legacy logo of its own: an object in the OLD logos bucket and a team whose address names it, so the port has a cell to change.
const OLD_BUCKET = target.local ? 'sl-local-team-logos' : 'sl-staging-team-logos';
const OLD_BASE = target.local ? 'http://127.0.0.1:5173/api/local-media-old/logos' : 'https://stg-logos.superleague.dpdns.org';
const wrangler = (args) => execFileSync('pnpm', ['--dir', join(root, 'api'), 'exec', 'wrangler', 'r2', 'object', ...args, target.local ? '--local' : '--remote'], { stdio: ['ignore', 'pipe', 'pipe'] });
const legacyKey = `${tag}.png`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let team;
const moves = () => db.select('media_moves', 'select=status,applied_at,new_url,rewrite_table,purpose');

let dictator;
try {
  dictator = await db.account(`${tag}@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const fan = await db.account(`${tag}-fan@iiitkottayam.ac.in`);
  const file = join(tmpdir(), legacyKey);
  writeFileSync(file, PNG);
  wrangler(['put', `${OLD_BUCKET}/${legacyKey}`, '--file', file, '--content-type', 'image/png']);
  [team] = await db.insert('teams', { name: `Port ${tag}`, logo_url: `${OLD_BASE}/${legacyKey}` });
  const denied = await fetch(`${site}/api/admin/media/port`, { headers: { ...target.headers, Authorization: `Bearer ${fan.token}` } });
  assert.equal(denied.status, 403);
  // A run that stopped half way leaves its addresses changed, which disables Plan: put the environment back first.
  const portCall = async (path, method = 'GET') => (await fetch(`${site}/api/admin/media/${path}`, { method, headers: { ...target.headers, Authorization: `Bearer ${dictator.token}` } })).json();
  const left = (await portCall('port')).data?.counts?.reduce((n, row) => n + Number(row.applied), 0) ?? 0;
  if (left > 0) { assert.ok((await portCall('port/undo', 'POST')).success !== false, 'the leftover addresses were restored'); steps.push(`undid ${left} addresses left by an earlier run`); }

  const chromium = await playwright.chromium.launch();
  try {
    const { context, page } = await open(chromium, 390, dictator);
    try {
      await fits(page);
      await page.getByRole('button', { name: '1. Plan' }).click();
      await page.getByText(/^Planned \d+ files and \d+ stored addresses\.$/).waitFor({ timeout: 120_000 });
      await fits(page);
      await page.getByRole('button', { name: '2. Copy and verify' }).click();
      await page.getByText(/^Copied and verified \d+ files/).waitFor({ timeout: 600_000 });
      const copied = await moves();
      assert.ok(copied.length > 0 && copied.every((m) => m.status === 'verified'), 'every copy is verified');
      assert.ok(copied.every((m) => !m.applied_at), 'no address changed yet');
      if (shots) await page.screenshot({ path: join(shots, 'chromium-390-copied.png') });

      for (const round of ['first', 'again']) {
        await page.getByRole('button', { name: '3. Change addresses' }).click();
        await page.getByRole('alertdialog').getByRole('button', { name: 'Change addresses' }).click();
        await page.getByText(/^Changed \d+ stored addresses\.$/).waitFor({ timeout: 120_000 });
        const rewritten = (await moves()).filter((m) => m.rewrite_table);
        assert.ok(rewritten.length > 0, `${round}: the legacy logo is in the plan`);
        const [now] = await db.select('teams', `id=eq.${team.id}&select=logo_url`);
        assert.ok(now.logo_url.endsWith(`/teams/${team.id}/logo.png`), `${round}: the team's logo moved to its organised key`);
        assert.ok(rewritten.every((m) => m.applied_at), `${round}: every referenced address changed`);
        // Only this run's own logo: moves left by an earlier, interrupted run point at files its cleanup removed.
        const sample = rewritten.filter((m) => /^https?:/.test(m.new_url ?? '') && m.new_url.includes(team.id)).slice(0, 6);
        assert.ok(sample.length > 0, `${round}: the new logo address is among the changed ones`);
        for (const move of sample) {
          const res = await fetch(move.new_url, { method: 'HEAD' });
          assert.equal(res.status, 200, `${round}: ${move.new_url} is served`);
        }
        await fits(page);
        if (round === 'first') {
          await page.getByRole('button', { name: 'Undo', exact: true }).click();
          await page.getByRole('alertdialog').getByRole('button', { name: 'Undo' }).click();
          await page.getByText(/^Restored \d+ stored addresses\.$/).waitFor({ timeout: 120_000 });
          assert.ok((await moves()).every((m) => !m.applied_at), 'undo re-opens every move');
          const [back] = await db.select('teams', `id=eq.${team.id}&select=logo_url`);
          assert.equal(back.logo_url, `${OLD_BASE}/${legacyKey}`, 'undo restored the exact address');
        }
      }
      if (shots) await page.screenshot({ path: join(shots, 'chromium-390-applied.png') });
      steps.push({ engine: 'chromium', width: 390, result: 'Plan, verified copy, change, undo, change again, new addresses served, no sideways scroll' });
    } finally {
      await context.close();
    }
  } finally {
    await chromium.close();
  }

  const webkit = await playwright.webkit.launch();
  try {
    const { context, page } = await open(webkit, 320, dictator);
    try {
      await page.getByRole('list', { name: 'Old buckets' }).waitFor();
      await fits(page);
      if (shots) await page.screenshot({ path: join(shots, 'webkit-320.png') });
      steps.push({ engine: 'webkit', width: 320, result: 'Screen fits without sideways scroll' });
    } finally {
      await context.close();
    }
  } finally {
    await webkit.close();
  }
} finally {
  if (team) await db.remove('teams', `id=eq.${team.id}`).catch(() => {});
  for (const [bucket, key] of [[OLD_BUCKET, legacyKey], [target.local ? 'sl-local-media-logos' : 'sl-staging-media-logos', `teams/${team?.id}/logo.png`]]) {
    try { wrangler(['delete', `${bucket}/${key}`]); } catch { /* already gone */ }
  }
  await target.cleanup();
}
console.log(JSON.stringify({ servedCommit: target.servedCommit, steps, shots }, null, 2));
