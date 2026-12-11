#!/usr/bin/env node
// Phone-layout sweep over the LOCAL stack: opens the main public and dictator pages at phone widths and records, for each,
// sideways scroll, controls smaller than 40 px and text that is cut off, with a screenshot of the page:
//   node scripts/ui-walkthrough/phone-sweep.mjs local --shots <folder> [--only <text>]
// Chromium at 390 px and WebKit at 320 px. It reads only; the dictator is a throwaway account that is deleted after.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
if (process.argv[2] !== 'local') throw new Error('usage: node scripts/ui-walkthrough/phone-sweep.mjs local --shots <folder> [--only <text>]');
const shots = arg('--shots');
if (!shots) throw new Error('--shots <folder> is required');
mkdirSync(shots, { recursive: true });
const only = arg('--only');
const target = await walkTarget(root, 'local');
const { site, db } = target;
const run = Date.now().toString(36);

const [{ slug, season }] = (await db.select('divisions', 'visibility=eq.public&select=slug,seasons(slug,is_current)&order=sort_order&limit=1'))
  .map((d) => ({ slug: d.slug, season: d.seasons.find((s) => s.is_current)?.slug ?? d.seasons[0].slug }));
const publicPages = ['', 'fixtures', 'standings', 'stats', 'teams', 'news', 'rules', 'fantasy', 'registration'].map((s) => [`public-${s || 'home'}`, `/${slug}/${season}${s ? `/${s}` : ''}`]);
const workspace = ['overview', 'registration', 'captains', 'teaming', 'teams', 'matches', 'competition', 'rules', 'fantasy', 'share'].map((p) => [`dictator-${p}`, `/dictator/${slug}/${season}/${p}`]);
const club = ['divisions', 'people', 'site', 'signin', 'media', 'partner-feed', 'audit'].map((p) => [`dictator-club-${p}`, `/dictator/club/${p}`]);
const pages = [['profile', '/profile'], ...publicPages, ...workspace, ...club].filter(([name]) => !only || name.includes(only));

const dictator = await db.account(`sl-check-sweep-${run}@iiitkottayam.ac.in`);
await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });

const measure = () => {
  const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const name = (e) => `${e.tagName.toLowerCase()}:${(e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28)}`;
  const wide = document.documentElement.scrollWidth > window.innerWidth + 1
    ? [...document.querySelectorAll('body *')].filter((e) => visible(e) && e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 4).map(name) : [];
  const small = [...document.querySelectorAll('a[href]:not(.sr-only), button, [role=tab], [role=menuitem], input, select')]
    .filter((e) => visible(e) && !e.closest('[aria-hidden=true]') && e.getBoundingClientRect().height < 36 && e.getBoundingClientRect().width > 4 && !(e.tagName === 'A' && e.closest('p, li, footer') && e.getBoundingClientRect().height >= 20)).map(name);
  const cut = [...document.querySelectorAll('h1, h2, h3, button, a')].filter((e) => visible(e) && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible' && getComputedStyle(e).textOverflow !== 'ellipsis').map(name);
  return { wide, small: [...new Set(small)].slice(0, 6), smallCount: small.length, cut: [...new Set(cut)].slice(0, 4), height: document.documentElement.scrollHeight };
};

const report = [];
for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const browser = await playwright[engine].launch();
  // Public pages are measured as a visitor; the dictator's pages signed in.
  const open = async (signedIn) => {
    const context = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 1 });
    if (signedIn) await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, dictator.session]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    return page;
  };
  const visitor = await open(false);
  const signed = await open(true);
  for (const [name, path] of pages) {
    const page = name.startsWith('dictator') ? signed : visitor;
    const errors = [];
    const listen = (r) => { if (r.status() >= 500 && r.url().startsWith(site)) errors.push(`${r.status()} ${r.url().replace(site, '')}`); };
    page.on('response', listen);
    try {
      await page.goto(`${site}${path}`, { waitUntil: 'load' });
      await page.waitForTimeout(1800);
      const m = await page.evaluate(measure);
      await page.screenshot({ path: join(shots, `${name}-${width}.png`), fullPage: true, clip: undefined });
      report.push({ page: name, width, ...m, errors });
    } catch (e) { report.push({ page: name, width, failed: String(e.message).split('\n')[0] }); }
    page.off('response', listen);
  }
  await browser.close();
}
await target.cleanup();
writeFileSync(join(shots, 'report.json'), JSON.stringify(report, null, 2));
for (const r of report) {
  const flags = r.failed ? [`FAILED ${r.failed}`] : [r.wide.length && `WIDE ${r.wide.join(' | ')}`, r.smallCount && `small×${r.smallCount} ${r.small.slice(0, 3).join(' | ')}`, r.cut.length && `CUT ${r.cut.join(' | ')}`, r.errors.length && `5xx ${r.errors.join(' | ')}`].filter(Boolean);
  process.stdout.write(`${r.width} ${r.page} (${r.height ?? '-'}px): ${flags.length ? flags.join('  ·  ') : 'ok'}\n`);
}
