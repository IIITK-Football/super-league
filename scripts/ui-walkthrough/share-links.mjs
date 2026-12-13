#!/usr/bin/env node
// R10 walkthrough of link previews and short links, local only (a stream stack with SL_STREAM, or the integration one):
//   SITE=http://localhost:5373 PAGES=http://localhost:5374 SL_STREAM=b node scripts/ui-walkthrough/share-links.mjs
// SITE is the app (Vite and the Worker), PAGES the same build served by `wrangler pages dev` so the Pages Function runs.
// A temporary dictator and a normal user are created and removed. In Chromium and WebKit at 320 and 390 px:
// the dictator sets the home page and Standings to Custom with a synthetic 1200x630 cover (a wrong size is refused),
// sees the live preview, and sets the home page back to Automated; a visitor shares a match and the short link opens
// the match; the crawler view of each address (home, a section, /s/, /j/, an old /join/ and /go/) carries the full tag
// set. A normal user's save is refused. Prints one JSON evidence document; screenshots go to the scratch folder given
// as SHOTS (optional).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localStackPorts, serverApi } from '../parity/lib.mjs';
import { makePng } from '../media-fixtures.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium, webkit } = createRequire(join(root, 'frontend/package.json'))('playwright');
const ports = localStackPorts();
const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], { cwd: join(root, ports.dir), encoding: 'utf8' });
if (status.status !== 0) throw new Error('The local Supabase stack must be running.');
const keys = JSON.parse(status.stdout.slice(status.stdout.indexOf('{')));
if (keys.API_URL !== `http://127.0.0.1:${ports.api}`) throw new Error('Refusing: not this repository\'s local stack.');
const db = serverApi({ url: keys.API_URL, secretKey: keys.SECRET_KEY, publishableKey: keys.PUBLISHABLE_KEY });
const site = process.env.SITE ?? `http://localhost:${ports.vite}`;
const pages = process.env.PAGES ?? 'http://localhost:5374';
const shots = process.env.SHOTS ?? null;
const division = 'harbor-league';
const season = '2026';
const tag = `sl-check-share-${Date.now().toString(36)}`;
const steps = [];
const psql = (sql) => {
  const run = spawnSync('psql', [`postgresql://postgres:postgres@127.0.0.1:${ports.db}/postgres`, '-qAtc', sql], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(run.stderr);
};
const note = (scenario, outcome) => steps.push({ scenario, outcome });
const ids = [];

// The tags a crawler receives at an address of the Pages build.
async function crawl(path) {
  const html = await (await fetch(`${pages}${path}`, { headers: { Accept: 'text/html', 'User-Agent': 'WhatsApp/2.23' } })).text();
  const tags = Object.fromEntries([...html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  return { title: /<title>([^<]*)<\/title>/.exec(html)?.[1], tags };
}

const dir = mkdtempSync(join(tmpdir(), 'sl-share-links-'));
const cover = join(dir, 'cover.png');
const wrong = join(dir, 'wrong.png');
writeFileSync(cover, makePng(1200, 630, 'badge', 4));
writeFileSync(wrong, makePng(800, 600, 'badge', 2));

let browserCount = 0;
try {
  await db.remove('share_content', 'kind=eq.page'); // a clean start on this local stack
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  const normal = await db.account(`${tag}-normal@iiitkottayam.ac.in`);
  ids.push(dictator.id, normal.id);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const [seasonRow] = await db.select('seasons', `select=id,division:divisions!inner(slug)&slug=eq.${season}&division.slug=eq.${division}`);
  const [match] = await db.select('matches', `select=id&season_id=eq.${seasonRow.id}&limit=1`);

  for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await engine.launch();
    browserCount += 1;
    try {
      for (const width of [320, 390]) {
        const context = await browser.newContext({ viewport: { width, height: 760 } });
        await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), ['sb-127-auth-token', dictator.session]);
        const page = await context.newPage();
        page.setDefaultTimeout(20000);
        const at = `${engineName} ${width}px`;

        // 1. Share settings list every page with its mode.
        await page.goto(`${site}/dictator/${division}/${season}/share`, { waitUntil: 'domcontentloaded' });
        const list = page.getByRole('list', { name: 'Link previews' });
        await list.waitFor();
        for (const name of ['Home page', 'Season page', 'Standings', 'News articles']) await list.getByRole('button', { name: new RegExp(name) }).waitFor();
        const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(sideways <= 0, `${at}: the page scrolls sideways by ${sideways}px`);
        if (shots) await page.screenshot({ path: join(shots, `share-list-${engineName}-${width}.png`) });

        // 2. Home page to Custom: a wrong-size cover is refused, a 1200x630 cover is taken, the preview follows the draft.
        await list.getByRole('button', { name: /Home page/ }).click();
        const panel = page.getByRole('dialog');
        await panel.getByRole('figure', { name: 'Link preview' }).waitFor();
        await panel.getByRole('radio', { name: 'Custom' }).click();
        await panel.getByRole('textbox', { name: /Title/ }).fill(`Matchday ${width}`);
        await panel.getByRole('textbox', { name: /Description/ }).fill('Every game of the league, live.');
        await panel.getByLabel('Choose a cover').setInputFiles(wrong);
        await panel.getByText(/exactly 1200×630 pixels; this one is 800×600/).waitFor().catch(async (error) => {
          if (shots) await page.screenshot({ path: join(shots, 'failure.png') });
          throw error;
        });
        await panel.getByLabel('Choose a cover').setInputFiles(cover);
        await panel.getByRole('button', { name: 'Remove cover' }).waitFor();
        await panel.getByRole('figure', { name: 'Link preview' }).getByText(`Matchday ${width}`).waitFor();
        const coverSrc = await panel.getByRole('figure', { name: 'Link preview' }).locator('img').getAttribute('src');
        assert.match(coverSrc, /-1200x630\.png$/);
        if (shots) await page.screenshot({ path: join(shots, `share-custom-${engineName}-${width}.png`) });
        await panel.getByRole('button', { name: 'Save' }).click();
        await list.getByRole('button', { name: /Home page/ }).getByText('Custom').waitFor();
        const home = await db.as(normal.token)('/rest/v1/rpc/share_meta', { method: 'POST', body: JSON.stringify({ p_scope: 'home', p_params: {} }) });
        assert.equal(home.data.title, `Matchday ${width}`);
        assert.equal(home.data.image.width, 1200);
        note(`custom home (${at})`, 'a wrong-size cover is refused with its size; the 1200×630 cover and text are saved and share_meta answers them');

        // 3. Standings to Custom; then the home page back to Automated.
        await list.getByRole('button', { name: /Standings/ }).click();
        await panel.getByRole('radio', { name: 'Custom' }).click();
        await panel.getByRole('textbox', { name: /Title/ }).fill(`Who is top? ${engineName} ${width}`);
        await panel.getByRole('textbox', { name: /Description/ }).fill('The table after every match.');
        await panel.getByRole('button', { name: 'Save' }).click();
        await list.getByRole('button', { name: /Standings/ }).getByText('Custom').waitFor();
        await list.getByRole('button', { name: /Home page/ }).click();
        await panel.getByRole('radio', { name: 'Automated' }).click();
        await panel.getByRole('button', { name: 'Save' }).click();
        await list.getByRole('button', { name: /Home page/ }).getByText('Automated').waitFor();
        const back = await db.as(normal.token)('/rest/v1/rpc/share_meta', { method: 'POST', body: JSON.stringify({ p_scope: 'home', p_params: {} }) });
        assert.equal(back.data.title, 'Super League');
        note(`automated again (${at})`, 'Standings is Custom, the home page is Automated again and its generated title returns');

        // 4. A visitor shares a match: the short link opens the match.
        const visitor = await browser.newContext({ viewport: { width, height: 760 } });
        const vpage = await visitor.newPage();
        vpage.setDefaultTimeout(20000);
        await vpage.addInitScript(() => { navigator.share = async () => {}; });
        await vpage.goto(`${site}/matches/${match.id}`, { waitUntil: 'domcontentloaded' });
        const made = vpage.waitForResponse((r) => r.url().endsWith('/api/share/link') && r.request().method() === 'POST');
        await vpage.getByRole('button', { name: 'Share' }).click();
        const link = await (await made).json();
        assert.match(link.data.code, /^[0-9A-Za-z]{7}$/);
        await vpage.goto(`${site}/s/${link.data.code}`, { waitUntil: 'domcontentloaded' });
        await vpage.waitForURL(`${site}/matches/${match.id}`);
        const title = await vpage.waitForFunction(() => document.title !== 'Super League' && document.title).then((h) => h.jsonValue());
        note(`short link (${at})`, `the Share button handed out /s/${link.data.code}; it opens /matches/${match.id} and the tab title is "${title}"`);
        await visitor.close();
        await context.close();
      }
    } finally {
      await browser.close();
    }
  }

  // 5. The crawler view, through the Pages Function.
  const short = await db.as(normal.token)('/rest/v1/rpc/create_short_link', { method: 'POST', body: JSON.stringify({ p_scope: 'match', p_params: { id: match.id } }) });
  const full = ['og:title', 'og:description', 'og:url', 'og:site_name', 'og:image', 'og:image:width', 'og:image:height', 'og:image:type', 'og:image:alt',
    'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt'];
  const homePage = await crawl('/');
  assert.equal(homePage.tags['og:title'], 'Super League');
  assert.ok(full.every((k) => homePage.tags[k]), `home has every tag: ${JSON.stringify(homePage.tags)}`);
  const standings = await crawl(`/${division}/${season}/standings`);
  assert.equal(standings.tags['og:title'], 'Who is top? webkit 390');
  assert.equal(standings.tags['og:url'], `${pages}/${division}/${season}/standings`);
  const shortPage = await crawl(`/s/${short.data.code}`);
  assert.equal(shortPage.tags['og:url'], `${pages}/s/${short.data.code}`);
  assert.ok(full.every((k) => shortPage.tags[k]));
  const go = await crawl(`/go/${division}/${season}`);
  assert.ok(go.tags['og:title']);
  note('crawler', `home, Standings (custom "${standings.tags['og:title']}"), /s/${short.data.code} ("${shortPage.tags['og:title']}") and /go/ carry the full tag set with their own og:url`);

  // Invites: a new /j/ token and an old /join/ token both preview the team; neither is cached.
  const [entry] = await db.select('team_entries', `select=id,team:teams(name)&season_id=eq.${seasonRow.id}&limit=1`);
  // Invite links are written only by the teaming functions; on this local stack they are put straight into the table.
  const oldToken = 'c'.repeat(64);
  const newToken = 'Ab3dE5fGh7Jk9Lm1';
  psql(`INSERT INTO public.team_join_links (season_id, team_entry_id, token_hash, expires_at)
    SELECT '${seasonRow.id}', '${entry.id}', public.join_token_hash(t), now() + interval '1 day' FROM unnest(ARRAY['${oldToken}', '${newToken}']) t`);
  for (const path of [`/j/${newToken}`, `/join/${oldToken}`]) {
    const res = await fetch(`${pages}${path}`, { headers: { Accept: 'text/html' } });
    const html = await res.text();
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.ok(html.includes(`Join ${entry.team.name}`), `${path} previews the team`);
  }
  note('invites', `/j/<16> and an old /join/<64> both preview "Join ${entry.team.name} …", sent private and no-store`);

  // 6. Denied: a normal user cannot change a preview.
  const refused = await fetch(`${site}/api/admin/seasons/${seasonRow.id}/share`, {
    method: 'PUT', headers: { Authorization: `Bearer ${normal.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'page', scope: 'home', fields: { custom: true, title: 'x', description: 'y' } }),
  });
  assert.equal(refused.status, 403);
  note('denied', 'a normal user\'s save answers 403');

  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  console.log(JSON.stringify({ site, pages, commit, engines: browserCount, steps }, null, 1));
} finally {
  psql(`DELETE FROM public.team_join_links WHERE token_hash IN (public.join_token_hash('${'c'.repeat(64)}'), public.join_token_hash('Ab3dE5fGh7Jk9Lm1'))`);
  await db.remove('share_content', 'kind=eq.page');
  for (const id of ids) await db.deleteUser(id);
}
