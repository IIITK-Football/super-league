#!/usr/bin/env node
// R10 walkthrough of link previews and short links:
//   PAGES=http://localhost:5374 node scripts/ui-walkthrough/share-links.mjs local
//   node scripts/ui-walkthrough/share-links.mjs staging
// Locally, PAGES serves the same build through wrangler pages dev so the Pages Function runs.
// A temporary dictator and a normal user are created and removed. In Chromium and WebKit at 320 and 390 px:
// the dictator sets the home page and Standings to Custom with a synthetic 1200x630 cover (a wrong size is refused),
// sees the live preview, and sets the home page back to Automated; a visitor shares a match and the short link opens
// the match; the crawler view of each address (home, a section, /s/, /j/, an old /join/ and /go/) carries the full tag
// set. A normal user's save is refused. Prints one JSON evidence document; screenshots go to the scratch folder given
// as SHOTS (optional).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localStackPorts } from '../parity/lib.mjs';
import { makePng } from '../media-fixtures.mjs';
import { walkTarget } from './target.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium, webkit } = createRequire(join(root, 'frontend/package.json'))('playwright');
const target = await walkTarget(root, process.argv[2] ?? 'local');
const { db, site, headers, storageKey, servedCommit } = target;
const pages = target.local ? new URL(process.env.PAGES ?? 'http://localhost:5374').origin : site;
if (target.local) assert.match(pages, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
const shots = process.env.SHOTS ?? null;
const division = 'harbor-league';
const season = '2026';
const tag = `sl-check-share-${Date.now().toString(36)}`;
const steps = [];
const psql = (sql) => {
  assert.ok(target.local);
  const run = spawnSync('psql', [`postgresql://postgres:postgres@127.0.0.1:${localStackPorts().db}/postgres`, '-qAtc', sql], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(run.stderr || run.error?.message);
};
const note = (scenario, outcome) => steps.push({ scenario, outcome });
const oldToken = randomBytes(32).toString('hex');
const restore = [];

function captureClipboard() {
  Object.defineProperty(window, 'ClipboardItem', { value: undefined, configurable: true });
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (url) => { window.copiedShareUrl = url; } },
    configurable: true,
  });
  Object.defineProperty(navigator, 'share', {
    value: async () => { throw new Error('Sharing should only copy the URL'); },
    configurable: true,
  });
}

// The tags a crawler receives at an address of the Pages build.
async function crawl(path) {
  const response = await fetch(`${pages}${path}`, { headers: { ...headers, Accept: 'text/html', 'User-Agent': 'WhatsApp/2.23' } });
  assert.equal(response.status, 200, `crawler request for ${path}`);
  const html = await response.text();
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
  const dictator = await db.account(`${tag}-dictator@iiitkottayam.ac.in`);
  const normal = await db.account(`${tag}-normal@iiitkottayam.ac.in`);
  await db.insert('user_roles', { user_id: dictator.id, role: 'dictator' });
  const [seasonRow] = await db.select('seasons', `select=id,division:divisions!inner(slug)&slug=eq.${season}&division.slug=eq.${division}`);
  const [match] = await db.select('matches', `select=id&season_id=eq.${seasonRow.id}&limit=1`);
  const [article] = await db.select('newsletter', 'select=id,title&order=date.desc&limit=1');
  assert.ok(article, 'the walkthrough needs a synthetic seed article');
  for (const scope of ['home', 'standings']) {
    const spec = `kind=eq.page&scope=eq.${scope}${scope === 'standings' ? `&season_id=eq.${seasonRow.id}` : ''}`;
    const [original] = await db.select('share_content', spec);
    restore.push(async () => {
      const ours = `${spec}&updated_by=eq.${dictator.id}`;
      if (original) {
        await db.must(`/rest/v1/share_content?${ours}`, { method: 'PATCH', body: JSON.stringify(original) });
      } else {
        await db.must(`/rest/v1/share_content?${ours}`, { method: 'DELETE' });
      }
    });
  }

  for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await engine.launch();
    browserCount += 1;
    try {
      for (const width of [320, 390]) {
        const context = await browser.newContext({ viewport: { width, height: 760 } });
        await target.prepare(context);
        await context.addInitScript(([key, session]) => localStorage.setItem(key, JSON.stringify(session)), [storageKey, dictator.session]);
        await context.addInitScript(captureClipboard);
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

        await list.getByRole('button', { name: /^Registration/ }).click();
        await panel.getByRole('button', { name: 'Copy link' }).click();
        const copiedRegistration = await page.waitForFunction(() => window.copiedShareUrl).then((value) => value.jsonValue());
        assert.match(new URL(copiedRegistration).pathname, /^\/s\/[0-9A-Za-z]{7}$/);
        note(`registration link (${at})`, 'the dictator copies a short registration link from Share');

        // 4. A visitor copies the short fixture and article URLs and opens them.
        const visitor = await browser.newContext({ viewport: { width, height: 760 } });
        await target.prepare(visitor);
        const vpage = await visitor.newPage();
        vpage.setDefaultTimeout(20000);
        await vpage.addInitScript(captureClipboard);
        await vpage.goto(`${site}/matches/${match.id}`, { waitUntil: 'domcontentloaded' });
        const made = vpage.waitForResponse((r) => r.url().endsWith('/api/share/link') && r.request().method() === 'POST');
        await vpage.getByRole('button', { name: 'Copy link' }).click();
        const link = await (await made).json();
        assert.match(link.data.code, /^[0-9A-Za-z]{7}$/);
        const copiedMatch = await vpage.waitForFunction(() => window.copiedShareUrl).then((value) => value.jsonValue());
        assert.equal(copiedMatch, `${site}${link.data.url}`);
        await vpage.goto(copiedMatch, { waitUntil: 'domcontentloaded' });
        await vpage.waitForURL(`${site}/matches/${match.id}`);
        const title = await vpage.waitForFunction(() => document.title !== 'Super League' && document.title).then((h) => h.jsonValue());
        note(`short link (${at})`, `Copy link copies /s/${link.data.code}; it opens /matches/${match.id} and the tab title is "${title}"`);
        await vpage.goto(`${site}/article/${article.id}`, { waitUntil: 'domcontentloaded' });
        const articleShare = vpage.waitForResponse((r) => r.url().endsWith('/api/share/link') && r.request().method() === 'POST');
        await vpage.getByRole('button', { name: 'Copy link' }).click();
        const articleLink = (await (await articleShare).json()).data;
        assert.match(articleLink.url, /^\/s\/[0-9A-Za-z]{7}$/);
        const copiedArticle = await vpage.waitForFunction(() => window.copiedShareUrl).then((value) => value.jsonValue());
        assert.equal(copiedArticle, `${site}${articleLink.url}`);
        await vpage.goto(copiedArticle, { waitUntil: 'domcontentloaded' });
        await vpage.waitForURL(`${site}/article/${article.id}`);
        note(`article link (${at})`, 'Copy link copies the short article URL, which opens the article');
        await visitor.close();
        await context.close();
      }
    } finally {
      await browser.close();
    }
  }

  // 5. The crawler view, through the Pages Function.
  async function shortFor(scope, params, expectedPath) {
    const response = await fetch(`${site}/api/share/link`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ scope, params }),
    });
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.match(data.url, /^\/s\/[0-9A-Za-z]{7}$/);
    assert.equal(data.path, expectedPath);
    const preview = await crawl(data.url);
    assert.equal(preview.tags['og:url'], `${pages}${data.url}`);
    return preview;
  }
  const shortPage = await shortFor('match', { id: match.id }, `/matches/${match.id}`);
  const full = ['og:title', 'og:description', 'og:url', 'og:site_name', 'og:image', 'og:image:width', 'og:image:height', 'og:image:type', 'og:image:alt',
    'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt'];
  const homePage = await crawl('/');
  assert.equal(homePage.tags['og:title'], 'Super League');
  assert.ok(full.every((k) => homePage.tags[k]), `home has every tag: ${JSON.stringify(homePage.tags)}`);
  const standings = await crawl(`/${division}/${season}/standings`);
  assert.equal(standings.tags['og:title'], 'Who is top? webkit 390');
  assert.equal(standings.tags['og:url'], `${pages}/${division}/${season}/standings`);
  assert.ok(full.every((k) => shortPage.tags[k]));
  const go = await crawl(`/go/${division}/${season}`);
  assert.ok(go.tags['og:title']);
  note('crawler', 'home, custom Standings, the short fixture link and /go/ carry their own crawler previews');
  const articlePage = await shortFor('article', { id: article.id }, `/article/${article.id}`);
  assert.equal(articlePage.tags['og:title'], article.title);
  const registration = await shortFor('registration', { division, season }, `/${division}/${season}/registration`);
  assert.match(registration.tags['og:title'], /registration/i);
  note('article and registration', 'both use short links and return their own crawler tags');

  // Invites: a new /j/ token and an old /join/ token both preview the team; neither is cached.
  const [entry] = await db.select('team_entries', `select=id,team:teams(name)&season_id=eq.${seasonRow.id}&limit=1`);
  const asDictator = db.as(dictator.token);
  const invite = await asDictator('/rest/v1/rpc/create_join_link', {
    method: 'POST', body: JSON.stringify({ p_entry: entry.id }),
  });
  assert.equal(invite.status, 200);
  assert.match(invite.data.token, /^[0-9A-Za-z]{16}$/);
  restore.push(async () => {
    const result = await asDictator('/rest/v1/rpc/revoke_join_link', {
      method: 'POST', body: JSON.stringify({ p_link: invite.data.id }),
    });
    assert.ok(result.status >= 200 && result.status < 300, 'the walkthrough invite was revoked');
  });
  if (target.local) {
    psql(`INSERT INTO public.team_join_links (season_id, team_entry_id, token_hash, expires_at)
      VALUES ('${seasonRow.id}', '${entry.id}', public.join_token_hash('${oldToken}'), now() + interval '1 day')`);
    restore.push(() => psql(`DELETE FROM public.team_join_links WHERE token_hash = public.join_token_hash('${oldToken}')`));
  }
  for (const [path, expectedTitle] of [[`/j/${invite.data.token}`, `Join ${entry.team.name}`],
    [`/join/${oldToken}`, target.local ? `Join ${entry.team.name}` : 'Team invite']]) {
    const res = await fetch(`${pages}${path}`, { headers: { ...headers, Accept: 'text/html' } });
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.ok(html.includes(expectedTitle), 'the invite previews the expected title');
  }
  note('invites', target.local ? 'active new and legacy invites preview the team, with private caching'
    : 'the new invite previews the team and an inactive legacy URL opens, both with private caching');

  // 6. Denied: a normal user cannot change a preview.
  const refused = await fetch(`${site}/api/admin/seasons/${seasonRow.id}/share`, {
    method: 'PUT', headers: { ...headers, Authorization: `Bearer ${normal.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'page', scope: 'home', fields: { custom: true, title: 'x', description: 'y' } }),
  });
  assert.equal(refused.status, 403);
  note('denied', 'a normal user\'s save answers 403');

  console.log(JSON.stringify({ site, pages, commit: servedCommit, engines: browserCount, steps }, null, 1));
} finally {
  const cleanup = await Promise.allSettled(restore.map(async (undo) => undo()));
  await target.cleanup();
  for (const result of cleanup) if (result.status === 'rejected') throw result.reason;
}
