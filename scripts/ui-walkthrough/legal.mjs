import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const [name, flag, shots] = process.argv.slice(2);
if (!['local', 'staging'].includes(name) || (flag && (flag !== '--shots' || !shots))) {
  throw new Error('usage: node scripts/ui-walkthrough/legal.mjs local|staging [--shots <folder>]');
}
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, name);
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const steps = [];

try {
  for (const engine of ['chromium', 'webkit']) {
    const browser = await playwright[engine].launch();
    try {
      for (const width of [320, 390]) {
        const context = await browser.newContext({ viewport: { width, height: 844 },
          userAgent: `SuperLeagueWalkthrough/legal-${engine}-${width}`, reducedMotion: 'reduce' });
        try {
          await target.prepare(context);
          const page = await context.newPage();
          for (const [slug, heading, footerLabel] of [
            ['privacy', 'Privacy policy', 'Privacy'], ['terms', 'Terms of use', 'Terms'],
          ]) {
            assert.equal((await page.goto(`${target.site}/${slug}`)).status(), 200);
            await page.getByRole('heading', { level: 1, name: heading }).waitFor();
            assert.equal(new URL(page.url()).pathname, `/${slug}`);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${engine} ${width} ${slug} overflows`);
            if (shots) await page.screenshot({ path: join(shots, `${engine}-${width}-${slug}.png`), fullPage: true });
            await page.goto(target.site);
            await page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: footerLabel, exact: true }).click();
            await page.getByRole('heading', { level: 1, name: heading }).waitFor();
            await page.goto(`${target.site}/login`);
            await page.getByRole('link', { name: heading === 'Terms of use' ? 'Terms' : heading, exact: true }).first().click();
            await page.getByRole('heading', { level: 1, name: heading }).waitFor();
          }
          steps.push({ engine, width, result: 'Both legal pages, homepage and sign-in links, and horizontal fit passed' });
        } finally {
          await context.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await target.cleanup();
}
console.log(JSON.stringify({ servedCommit: target.servedCommit, steps, shots }, null, 2));
