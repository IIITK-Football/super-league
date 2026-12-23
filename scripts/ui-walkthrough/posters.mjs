#!/usr/bin/env node
// R10 walkthrough of fixture share posters (SL-128) in real browsers against the local stack or staging:
//   node scripts/ui-walkthrough/posters.mjs local|staging [--shots <folder>]
// For Chromium at 390 px and WebKit at 320 px, in the seeded Harbor League season: the dictator picks the poster
// background, adds a fixture and sees its poster stored before success; the assigned scorer redraws it with other
// players; an unassigned scorer and a normal account are refused; a venue change marks it Poster needed and Redraw all
// stale clears it; the short link's crawler tags show the poster; the scorer ends the match and the result poster is
// drawn; the dictator's custom cover replaces it. The fixtures made here are deleted at the end.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const targetName = process.argv[2];
if (!['local', 'staging'].includes(targetName)) throw new Error('usage: node scripts/ui-walkthrough/posters.mjs local|staging [--shots <folder>]');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, headers, servedCommit } = target;
const division = 'harbor-league';
const season = '2026';
const tag = `sl-check-poster-${Date.now().toString(36)}`;
const evidence = { target: targetName, site, servedCommit, steps: [], posters: [] };
const step = (text) => evidence.steps.push(text);
const made = [];

const until = async (probe, what, ms = 60000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value) return value;
    assert.ok(Date.now() < end, `timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 300));
  }
};
const row = async (id) => (await db.select('matches', `id=eq.${id}&select=status,share_image_url,poster_version,poster_needed,poster_stale,poster_layout`))[0];
const meta = async (id, token) => (await db.as(token)('/rest/v1/rpc/share_meta', { method: 'POST', body: JSON.stringify({ p_scope: 'match', p_params: { id } }) })).data;

// The stored preview as a chat app fetches it: a 1200×630 JPEG under 300 KB.
async function preview(url, name) {
  const address = new URL(url, site).href;
  const response = await fetch(address, { headers: address.startsWith(site) ? headers : {} });
  assert.equal(response.status, 200, `the poster at ${address}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.ok(bytes.length <= 300 * 1024, `the preview is ${bytes.length} bytes`);
  let at = 2;
  while (bytes[at] === 0xff && ![0xc0, 0xc2].includes(bytes[at + 1])) at += 2 + bytes.readUInt16BE(at + 2);
  assert.deepEqual([bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)], [1200, 630]);
  if (shots) writeFileSync(join(shots, `${name}.jpg`), bytes);
  const asset = await fetch(`${site}/api/media/poster-asset?src=${encodeURIComponent(address)}`, { headers });
  if (/posters\//.test(address)) assert.ok(asset.status === 200 || asset.status === 404, `the same-origin picture route answered ${asset.status}`);
  evidence.posters.push({ name, bytes: bytes.length });
}

const blank = async (page) => page.evaluate(() => new Promise((resolve) => {
  const canvas = document.createElement('canvas');
  canvas.width = 1200; canvas.height = 630;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#335577'; ctx.fillRect(0, 0, 1200, 630);
  resolve(canvas.toDataURL('image/png').split(',')[1]);
}));

async function device(browser, width, account, label) {
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  await target.prepare(context);
  await context.addInitScript(() => {
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await fetchOriginal(input, init);
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
      if (!window.posterWalkthroughBroken || !url.pathname.endsWith('/rest/v1/roster_memberships')
          || !url.searchParams.get('select')?.includes('image_url') || !response.ok) return response;
      const roster = await response.json();
      for (const row of roster) {
        const player = Array.isArray(row.player) ? row.player[0] : row.player;
        if (player?.image_url) player.image_url = 'data:image/png;base64,AA==';
      }
      return new Response(JSON.stringify(roster), { status: response.status, headers: { 'Content-Type': 'application/json' } });
    };
  });
  await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [target.storageKey, account.session]);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const seen = [];
  page.on('pageerror', (e) => seen.push(`${label} pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 500 && r.url().startsWith(site)) seen.push(`${label} ${r.status()} ${r.url()}`); });
  return { context, page, seen };
}
const fits = async (page, what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${what} scrolls sideways`);

try {
  const [found] = await db.select('seasons', `select=id,poster_plate,division:divisions!inner(slug)&slug=eq.${season}&divisions.slug=eq.${division}`);
  const entries = await db.select('team_entries', `season_id=eq.${found.id}&select=team:teams(id,name)&limit=2`);
  const [home, away] = entries.map((e) => e.team);

  for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
    const at = `${engine}-${width}`;
    const dictator = await db.account(`${tag}-${engine}-dictator@iiitkottayam.ac.in`);
    const scorer = await db.account(`${tag}-${engine}-scorer@iiitkottayam.ac.in`);
    const stranger = await db.account(`${tag}-${engine}-other@iiitkottayam.ac.in`);
    const normal = await db.account(`${tag}-${engine}-fan@iiitkottayam.ac.in`);
    await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
    await db.insert('user_roles', { user_id: scorer.id, role: 'scorer' });
    await db.insert('user_roles', { user_id: stranger.id, role: 'scorer' });
    const browser = await playwright[engine].launch();
    try {
      const boss = await device(browser, width, dictator, at);
      const page = boss.page;
      const base = `${site}/dictator/${division}/${season}`;

      await page.goto(`${base}/share`);
      assert.equal((await db.select('seasons', `id=eq.${found.id}&select=poster_plate`))[0].poster_plate, 'fog');
      assert.equal(await page.getByRole('radio', { name: 'Stadium', exact: true }).count(), 0);
      await fits(page, `${at} share`);
      step(`${at}: the season uses Floodlight and the retired background is absent`);

      await page.goto(`${base}/matches/fixtures`);
      await page.getByRole('button', { name: 'Add a fixture' }).click();
      const sheet = page.getByRole('dialog', { name: 'Add a fixture' });
      for (const [label, team] of [['Home team', home], ['Away team', away]]) {
        await sheet.getByRole('button', { name: label }).click();
        await page.getByRole('menuitemradio', { name: team.name, exact: true }).click();
      }
      await sheet.getByLabel('Kickoff').fill('2027-03-06T16:30');
      await sheet.getByLabel('Venue').fill(`${tag}-${engine}`);
      await sheet.getByRole('button', { name: 'Add fixture' }).click();
      await page.getByText('Fixture added with its share poster.').waitFor({ timeout: 90000 });
      const [match] = await db.select('matches', `venue=eq.${tag}-${engine}&select=id`);
      made.push({ id: match.id, token: dictator.token });
      const first = await row(match.id);
      assert.ok(first.share_image_url && first.poster_version === 1 && !first.poster_needed);
      await preview(first.share_image_url, `${at}-fixture`);
      await fits(page, `${at} fixtures`);
      step(`${at}: the fixture was added and its poster (${first.poster_layout}) stored before success`);

      await db.insert('scorer_assignments', { user_id: scorer.id, match_id: match.id });
      const referee = await device(browser, width, scorer, at);
      await referee.page.goto(`${site}/workspaces/scorer/live`);
      const mine = referee.page.locator('li').filter({ has: referee.page.locator(`a[href*="${match.id}"]`) }).first();
      await mine.getByRole('button', { name: 'Share poster' }).click({ timeout: 30000 }).catch(async (error) => {
        if (shots) await referee.page.screenshot({ path: join(shots, `${at}-scorer-failure.png`), fullPage: true });
        console.error('scorer list:', (await referee.page.locator('main').innerText()).slice(0, 600), referee.seen);
        throw error;
      });
      await mine.getByRole('button', { name: 'Auto-pick players' }).click();
      await mine.getByRole('button', { name: 'Use this poster' }).click();
      await until(async () => (await row(match.id)).poster_version === 2, 'the scorer’s redraw');
      await fits(referee.page, `${at} scorer list`);
      step(`${at}: the assigned scorer redrew the poster`);
      // Make the chosen portraits temporarily unavailable on this phone only.
      const panel = referee.page.getByRole('region', { name: 'Share poster' });
      await panel.getByRole('button', { name: 'Choose players' }).click();
      for (const team of [home, away]) {
        await panel.getByRole('button', { name: `Player for ${team.name}` }).click();
        await referee.page.getByRole('menuitemradio').first().click();
      }
      await referee.page.evaluate(() => { window.posterWalkthroughBroken = true; });
      await panel.getByRole('button', { name: 'Preview chosen players' }).click();
      await panel.getByText(/Unavailable portrait/).waitFor({ timeout: 15000 }).catch(async (error) => {
        throw new Error(`${at} missing portrait: ${(await panel.innerText()).slice(0, 400)}`, { cause: error });
      });
      await panel.getByRole('button', { name: 'Use this poster' }).click();
      await until(async () => (await row(match.id)).poster_version === 3, 'the crests-only fallback');
      assert.equal((await row(match.id)).poster_layout, 'logos');
      const [preference] = await db.select('match_poster_preferences', `match_id=eq.${match.id}&select=mode,home_player_id,away_player_id`);
      assert.ok(preference.home_player_id && preference.away_player_id);
      assert.equal(preference.mode, 'manual');
      await referee.page.evaluate(() => { window.posterWalkthroughBroken = false; });
      await panel.getByRole('button', { name: 'Refresh', exact: true }).click();
      await panel.getByRole('button', { name: 'Use this poster' }).click();
      await until(async () => (await row(match.id)).poster_version === 4, 'the chosen portraits return after recovery');
      assert.equal((await row(match.id)).poster_layout, 'players');
      step(`${at}: the saved crests fallback recovered the chosen roster pair on refresh`);


      for (const [who, account] of [['an unassigned scorer', stranger], ['a normal account', normal]]) {
        const refused = await fetch(`${site}/api/admin/matches/${match.id}/poster`, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${account.token}` }, body: new FormData() });
        assert.equal(refused.status, 403, `${who} is refused`);
      }
      step(`${at}: an unassigned scorer and a normal account were refused (403)`);

      await page.goto(`${base}/matches/fixtures`);
      const fixtureRow = page.getByRole('button', { name: new RegExp(`${home.name} vs ${away.name}, `) });
      await page.getByRole('button', { name: 'Add a fixture' }).waitFor();
      await fixtureRow.filter({ hasText: `${tag}-${engine}` }).click();
      const edit = page.getByRole('dialog');
      await edit.getByLabel('Venue').fill(`${tag}-${engine}-b`);
      await edit.getByRole('button', { name: 'Save', exact: true }).click();
      await until(async () => (await row(match.id)).poster_needed, 'the venue change marks the poster stale');
      assert.notEqual((await meta(match.id, normal.token)).image.url, first.share_image_url);
      await page.getByRole('button', { name: /^Redraw all stale/ }).click();
      await until(async () => !(await row(match.id)).poster_needed, 'Redraw all stale', 180000);
      step(`${at}: a venue change marked the poster needed, the preview fell back, and Redraw all stale cleared it`);

      const link = await (await fetch(`${site}/api/share/link`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ scope: 'match', params: { id: match.id } }) })).json();
      if (!target.local) {
        const html = await (await fetch(`${site}${link.data.url}`, { headers: { ...headers, Accept: 'text/html', 'User-Agent': 'WhatsApp/2.23' } })).text();
        assert.ok(html.includes((await row(match.id)).share_image_url), 'the crawler tags carry the poster');
      }
      assert.equal((await meta(match.id, normal.token)).image.url, (await row(match.id)).share_image_url);
      step(`${at}: the short link ${link.data.url} previews the current poster`);

      await referee.page.goto(`${site}/workspaces/scorer/${match.id}`);
      await referee.page.getByRole('tab', { name: 'Result' }).click();
      await referee.page.getByRole('button', { name: 'Final whistle' }).click();
      await referee.page.getByRole('dialog').getByRole('button', { name: 'End the match' }).click();
      await referee.page.getByText('The result poster is ready to share.').waitFor({ timeout: 90000 });
      const result = await row(match.id);
      assert.ok(result.status === 'completed' && !result.poster_stale);
      await preview(result.share_image_url, `${at}-result`);
      assert.equal((await meta(match.id, normal.token)).image.url, result.share_image_url);
      await fits(referee.page, `${at} scorer match`);
      step(`${at}: full time drew the result poster`);

      await page.goto(`${base}/matches/fixtures`);
      await fixtureRow.first().waitFor();
      await page.getByRole('button', { name: new RegExp(`${home.name} vs ${away.name}, `) }).filter({ hasText: `${tag}-${engine}-b` }).click();
      const cover = join(mkdtempSync(join(tmpdir(), 'sl-posters-')), 'cover.png');
      writeFileSync(cover, Buffer.from(await blank(page), 'base64'));
      const open = page.getByRole('dialog');
      await open.getByLabel('Choose a custom cover').setInputFiles(cover);
      await open.getByRole('button', { name: 'Remove custom cover' }).waitFor();
      assert.match((await meta(match.id, normal.token)).image.url, /-1200x630\.png$/);
      await fits(page, `${at} fixture panel`);
      await open.getByRole('button', { name: 'Remove custom cover' }).click();
      await until(async () => (await meta(match.id, normal.token)).image.url === result.share_image_url, 'removing the custom cover');
      step(`${at}: the dictator's custom cover replaced the poster and, removed, gave it back`);

      assert.deepEqual([...boss.seen, ...referee.seen], [], `${at}: problems`);
    } finally {
      await browser.close();
    }
  }
  process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
} finally {
  for (const match of made) {
    await fetch(`${site}/api/admin/matches?id=${match.id}`, { method: 'DELETE', headers: { ...headers, Authorization: `Bearer ${match.token}` } }).catch(() => {});
  }
  if (made.length) process.stdout.write(`removed ${made.length} walkthrough fixtures\n`);
  await target.cleanup();
}
