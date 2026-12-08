import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { accessHeaders, verifySite } from '../staging-media-check.mjs';

export function walkthroughSite(target, stagingUrl = 'https://develop.super-league.pages.dev') {
  if (target === 'local') return 'http://127.0.0.1:5173';
  if (target !== 'staging') throw new Error('Usage: node scripts/ui-walkthrough/test-mode.mjs local|staging');
  const problems = verifySite(stagingUrl);
  const url = new URL(stagingUrl);
  if (problems.length || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('Use the staging Pages preview origin.');
  }
  return url.origin;
}

async function main() {
  const target = process.argv[2];
  const site = walkthroughSite(target, process.env.STAGING_SITE_URL);
  const staging = target === 'staging';
  const access = staging ? accessHeaders() : {};
  const api = async (path, headers = access) => fetch(`${site}${path}`, { headers, redirect: 'manual' });
  if (staging) {
    const anonymous = await api('/api/dev/personas', {});
    assert.ok([302, 303, 307, 401, 403].includes(anonymous.status), 'Cloudflare Access must refuse anonymous requests');
  }
  const health = await (await api('/api/health')).json();
  assert.equal(health.environment, target);
  const commit = staging
    ? (await (await api('/version.json')).json()).commit
    : execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', cwd: new URL('../../', import.meta.url) }).trim();
  assert.match(commit, /^[a-f0-9]{40}$/);
  if (staging) assert.equal(health.commit, commit, 'The Pages and Worker revisions must match');

  const { chromium } = createRequire(new URL('../../frontend/package.json', import.meta.url))('playwright');
  const browser = await chromium.launch();
  const steps = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
    if (staging) await context.route(`${site}/**`, (route) => route.continue({ headers: { ...route.request().headers(), ...access } }));
    const page = await context.newPage();
    const pill = page.getByRole('button', { name: /^Test mode/ });
    async function choose(label) {
      await pill.click();
      await page.getByRole('dialog', { name: 'Test mode' }).getByRole('button', { name: new RegExp(`^${label}\\b`, 'i') }).click();
      await page.getByRole('dialog', { name: 'Test mode' }).waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: `Test mode · ${label}`, exact: true }).waitFor();
    }
    await page.goto(`${site}/dictator`);
    await page.getByText('Sign in to open this workspace.').waitFor();
    for (const label of ['Dictator', 'Normal user', 'Player', 'Captain', 'Scorer', 'Editor', 'Visitor']) {
      await choose(label);
      await page.getByText(label === 'Dictator' ? 'Dictator dashboard' : label === 'Visitor'
        ? 'Sign in to open this workspace.' : 'This account does not have access to this workspace.', { exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, '/dictator');
      steps.push(`${label}: expected dashboard access in place`);
    }

    await choose('Scorer');
    await page.goto(`${site}/workspaces/scorer/live`);
    await page.getByRole('heading', { name: 'Your matches' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Sections menu' }).count(), 0);
    await choose('Visitor');
    await page.getByText('Sign in to open this workspace.').waitFor();
    steps.push('Scorer: the assigned match list opens at its dedicated route');

    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await pill.focus();
      await page.keyboard.press('Enter');
      const panel = page.getByRole('dialog', { name: 'Test mode' });
      await panel.waitFor();
      assert.ok(await panel.evaluate((el) => el.contains(document.activeElement) && el.scrollWidth <= el.clientWidth));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
      assert.ok(await pill.evaluate((el) => el === document.activeElement));
      steps.push(`${width}px: keyboard opens and closes the panel, focus returns, and there is no horizontal scroll`);
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify({ target, commit, workerVersion: health.version, steps }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
