#!/usr/bin/env node
// Visit the public Stats centre, Standings and Fixtures of the seeded season.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const name = process.argv[2];
assert.ok(['local', 'staging'].includes(name), 'usage: node scripts/ui-walkthrough/entity-links.mjs local|staging');
const target = await walkTarget(root, name);
const { site, servedCommit } = target;
const healthResponse = await fetch(`${site}/api/health`, { headers: target.headers, signal: AbortSignal.timeout(5000) });
assert.equal(healthResponse.status, 200);
assert.equal((await healthResponse.json()).environment, name);

const season = '/harbor-league/2026';
const paths = {
  club: new RegExp(`^${season}/teams/[^/]+$`),
  player: new RegExp(`^${season}/teams/[^/]+/[^/]+$`),
  match: /^\/matches\/[^/]+$/,
};
const evidence = { target: name, servedCommit, steps: [] };

async function clickEntity(page, kind, source, selector, visible) {
  const from = source ? `${season}/${source}` : season;
  await page.goto(`${site}${from}`);
  const candidates = page.locator(selector);
  await candidates.first().waitFor().catch(async (error) => {
    throw new Error(`No ${kind} links at ${page.url()} (${await page.locator('h1').allTextContents()})`, { cause: error });
  });
  const hrefs = await candidates.evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  const index = hrefs.findIndex((href) => paths[kind].test(href));
  assert.ok(index >= 0, `No ${kind} destination on ${page.url()}`);
  const link = candidates.nth(index);
  const href = await link.getAttribute('href');
  assert.match(href, paths[kind]);
  await link.click();
  await page.waitForURL(`${site}${href}`);
  await visible(page).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${kind} page fits the viewport`);
  return { kind, from, to: href };
}

try {
  for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
    const browser = await playwright[engine].launch();
    try {
      const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true });
      await target.prepare(context);
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      const player = await clickEntity(page, 'player', '', `a[href^="${season}/teams/"]`,
        (destination) => destination.getByRole('button', { name: /^Close / }).first());
      const club = await clickEntity(page, 'club', 'standings', `tbody a[href^="${season}/teams/"]`,
        (destination) => destination.getByRole('heading', { level: 1 }).first());
      const match = await clickEntity(page, 'match', 'fixtures', 'a[href^="/matches/"]',
        (destination) => destination.getByRole('heading', { level: 1, name: / against / }));
      evidence.steps.push({ engine, width, player, club, match });
    } finally {
      await browser.close();
    }
  }
} finally {
  await target.cleanup();
}
console.log(JSON.stringify(evidence, null, 2));
