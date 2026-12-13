#!/usr/bin/env node
// R10 for deleting a team with no fixtures and the required 1024x512 news cover, through the real app. Serve the web app
// and Worker from this checkout first (local: against local Supabase; SL_STREAM picks a stream stack).
// node scripts/ui-walkthrough/team-delete-news-cover.mjs local|staging [--shots <folder>]
//
// Per engine and phone width: a dictator opens a team that has a fixture (the Delete button is off and the fixture is
// listed), then a team with a player, a captain and no fixtures: Delete asks for the team's name, the team goes, its
// player stays but is on no team, and the audit history holds the deletion. An editor tries to publish an article with
// no cover (refused), a 1200x630 cover (refused, naming 1024x512), then a 1024x512 cover with an inline image of
// another size (published).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, crc32 } from 'node:zlib';
import { cleanupFixtures, createFixtures } from '../parity/lib.mjs';
import { walkTarget } from './target.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const targetName = process.argv[2];
assert.ok(['local', 'staging'].includes(targetName), 'usage: node scripts/ui-walkthrough/team-delete-news-cover.mjs local|staging [--shots <folder>]');
const playwright = createRequire(join(root, 'frontend/package.json'))('playwright');
const shotIndex = process.argv.indexOf('--shots');
const shots = shotIndex === -1 ? null : process.argv[shotIndex + 1];
if (shots) mkdirSync(shots, { recursive: true });
const target = await walkTarget(root, targetName);
const { site, db, servedCommit } = target;
if (target.local) {
  const health = await fetch(`${site}/api/health`, { signal: AbortSignal.timeout(5000) });
  assert.equal(health.status, 200, 'Start the local Vite site and Worker in this checkout.');
}

// A flat grey PNG of any size, drawn in code (no real image).
function png(width, height) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height, 0x60);
  for (let y = 0; y < height; y += 1) rows[y * (width * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const file = (name, width, height) => ({ name, mimeType: 'image/png', buffer: png(width, height) });

const HEIGHT = 740;
const steps = [];
const until = async (check, label, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 400));
  }
};
let pages = 0;
for (const [engine, width] of [['chromium', 390], ['webkit', 320]]) {
  const browser = await playwright[engine].launch();
  const made = { users: [], teams: [], entries: [], players: [], matches: [], news: [] };
  const tag = `del${Date.now().toString(36)}`;
  const step = (message) => steps.push(`${engine} ${width}px · ${message}`);
  const openPage = async (who, name) => {
    pages += 1;
    const context = await browser.newContext({ viewport: { width, height: HEIGHT }, hasTouch: true, isMobile: engine === 'chromium', userAgent: `sl-team-delete-${engine}-${pages}` });
    await target.prepare(context);
    if (who) await context.addInitScript(([key, session]) => localStorage.setItem(key, session), [target.storageKey, JSON.stringify(who.session)]);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.label = name;
    return page;
  };
  const fit = async (page, label) => {
    let wide = null;
    for (let i = 0; i < 4 && wide !== false; i += 1) {
      if (i) await page.waitForTimeout(400);
      wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth
        && [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5).slice(-3)
          .map((el) => `${el.tagName}.${String(el.className).slice(0, 50)} right=${Math.round(el.getBoundingClientRect().right)}`));
    }
    assert.equal(wide, false, `Page overflow at ${width}px in ${label}: ${JSON.stringify(wide)}`);
    if (shots) await page.screenshot({ path: join(shots, `${engine}-${width}-${label}.png`) });
  };

  try {
    const { season, who, home, homeEntry } = await createFixtures(db, tag, made);
    const [{ slug: seasonSlug }] = await db.select('seasons', `id=eq.${season.id}&select=slug`);
    const [{ slug: divisionSlug }] = await db.select('divisions', `id=eq.${season.division_id}&select=slug`);
    const base = `${site}/dictator/${divisionSlug}/${seasonSlug}`;

    // 1. A team with a fixture cannot be deleted: the fixture is listed and the button is off.
    const boss = await openPage(who.dictator, 'dictator');
    await boss.goto(`${base}/teams/${homeEntry.id}`);
    await boss.getByRole('heading', { level: 1, name: home.name }).waitFor();
    const fixtures = boss.getByRole('list', { name: 'Fixtures of this team' });
    await fixtures.waitFor();
    assert.match(await fixtures.textContent(), new RegExp(`${home.name} v ${tag} Away`));
    const blocked = boss.getByRole('button', { name: 'Delete team' });
    assert.equal(await blocked.isDisabled(), true, 'Delete is off while the team has a fixture');
    await blocked.scrollIntoViewIfNeeded();
    await fit(boss, 'blocked');
    step(`The dictator opens ${home.name}, which has a scheduled fixture: the fixture is listed and "Delete team" is off.`);

    // 2. A team with a player and a captain and no fixtures: type the name, confirm, and it is gone.
    const [goneTeam] = await db.insert('teams', [{ name: `${tag} Gone FC`, short_name: 'GON', team_color: '#112233', logo_url: 'data:image/png;base64,AA==' }]);
    made.teams.push(goneTeam.id);
    const [goneEntry] = await db.insert('team_entries', [{ team_id: goneTeam.id, season_id: season.id }]);
    made.entries.push(goneEntry.id);
    await db.insert('captain_assignments', [{ team_entry_id: goneEntry.id, user_id: who.captain.id }]);
    for (const role of ['captain', 'scorer']) {
      const refused = await db.as(who[role].token)('/rest/v1/rpc/delete_team_entry', {
        method: 'POST', body: JSON.stringify({ p_entry: goneEntry.id }),
      });
      assert.equal(refused.status, 403, `a ${role} cannot delete the entry`);
    }
    const created = await db.as(who.dictator.token)('/rest/v1/rpc/create_player_for_account', { method: 'POST', body: JSON.stringify({ p_user: who.normal.id, p_team_entry_id: goneEntry.id, p_first_name: tag, p_last_name: 'Leaver', p_jersey_number: 5, p_position: null, p_overall_rating: null, p_attributes: null, p_image_url: null }) });
    assert.ok(created.status < 300, `fixture player: ${JSON.stringify(created.data).slice(0, 200)}`);
    made.players.push(created.data);
    const before = {
      entries: (await db.select('team_entries', `season_id=eq.${season.id}&select=id`)).length,
      places: (await db.select('roster_memberships', `season_id=eq.${season.id}&select=id`)).length,
    };
    await boss.goto(`${base}/teams/${goneEntry.id}`);
    await boss.getByRole('heading', { level: 1, name: `${tag} Gone FC` }).waitFor();
    const del = boss.getByRole('button', { name: 'Delete team' });
    await until(async () => !(await del.isDisabled()), 'Delete enabled');
    await del.scrollIntoViewIfNeeded();
    await del.tap();
    const card = boss.getByRole('alertdialog');
    await card.waitFor();
    assert.match(await card.textContent(), /1 roster place, its captain/);
    const confirmButton = card.getByRole('button', { name: 'Delete team' });
    assert.equal(await confirmButton.isDisabled(), true, 'the answer waits for the typed name');
    await card.getByLabel(/Type ".*" to confirm/).fill('not the name');
    assert.equal(await confirmButton.isDisabled(), true);
    await card.getByLabel(/Type ".*" to confirm/).fill(`${tag} Gone FC`);
    await until(async () => !(await confirmButton.isDisabled()), 'the typed name unlocks Delete');
    await fit(boss, 'confirm');
    await confirmButton.tap();
    await until(async () => (await db.select('team_entries', `id=eq.${goneEntry.id}&select=id`)).length === 0, 'the entry to be deleted');
    await boss.waitForURL(new RegExp(`/teams/?$`));
    assert.equal((await db.select('team_entries', `season_id=eq.${season.id}&select=id`)).length, before.entries - 1, 'one entry is gone');
    assert.equal((await db.select('roster_memberships', `season_id=eq.${season.id}&select=id`)).length, before.places - 1, 'one roster place is gone');
    assert.equal((await db.select('players', `id=eq.${created.data}&select=id`)).length, 1, 'the player identity stays');
    assert.equal((await db.select('teams', `id=eq.${goneTeam.id}&select=id`)).length, 0, 'the club with no other history is gone');
    assert.equal((await db.select('captain_assignments', `team_entry_id=eq.${goneEntry.id}&select=id`)).length, 0);
    const audit = await db.select('audit_log', `table_name=eq.team_entries&record_id=eq.${goneEntry.id}&action=eq.delete&select=changes`);
    assert.ok(audit.some((a) => a.changes?.operation === 'delete_team_entry' && a.changes?.removed?.roster_places === 1), 'the audit history records the deletion');
    await fit(boss, 'after');
    step(`The dictator opens ${tag} Gone FC (a player, a captain, no fixtures), taps Delete team and types its name: the team is gone, its player is kept and on no team, and the audit history holds the counts.`);

    // 3. The editor's article form: required cover, the size check, an inline image of any size.
    const editor = await openPage(who.editor, 'editor');
    await editor.goto(`${site}/editor`);
    const title = `${tag} cover test`;
    await editor.getByPlaceholder('Headline / Title').fill(title);
    await editor.getByPlaceholder('Short Summary (Subtitle)').fill('A summary');
    await editor.getByPlaceholder('Write a paragraph...').fill('Body text');
    const publish = editor.getByRole('button', { name: 'Publish Article' });
    await publish.scrollIntoViewIfNeeded();
    await publish.tap();
    await editor.getByRole('alert').filter({ hasText: /needs a cover image of exactly 1024×512/ }).waitFor();
    await fit(editor, 'no-cover');
    const cover = editor.getByLabel('Cover image');
    await cover.setInputFiles(file('wide.png', 1200, 630));
    await editor.getByRole('alert').filter({ hasText: 'The cover must be exactly 1024×512 pixels. This one is 1200×630.' }).waitFor();
    await fit(editor, 'wrong-size');
    await cover.setInputFiles(file('cover.png', 1024, 512));
    await editor.getByText(/Chosen: cover\.png/).waitFor();
    await editor.getByRole('button', { name: /Add Image/ }).tap();
    await editor.locator('input[type="file"]').nth(1).setInputFiles(file('small.png', 300, 200));
    await editor.getByPlaceholder('Image Caption / Alt Text').fill('A small picture');
    await publish.scrollIntoViewIfNeeded();
    await publish.tap();
    await editor.getByText(/Article published\.|was not published/).first().waitFor().catch(async (e) => { console.error('PAGE:', await editor.evaluate(() => [...document.querySelectorAll('form :invalid')].map((el) => el.tagName + ' ' + (el.placeholder || el.type || '') + ' ' + el.validationMessage).join(' | '))); throw e; });
    const outcome = await editor.getByText(/Article published\.|was not published/).first().textContent();
    assert.match(outcome, /Article published\./, outcome);
    const [article] = await db.select('newsletter', `title=eq.${encodeURIComponent(title)}&select=id,image_url,content`);
    assert.ok(article?.image_url, 'the article has a cover');
    made.news.push(article.id);
    assert.ok(article.content.some((b) => b.type === 'image'), 'the inline image of another size is accepted');
    await fit(editor, 'published');
    step('The editor publishes with no cover (refused), with a 1200×630 cover (refused, naming 1024×512), then with a 1024×512 cover and a 300×200 inline image (published).');

    // 4. The article page shows the cover no wider than 512 CSS px.
    const reader = await openPage(null, 'visitor');
    await reader.goto(`${site}/${divisionSlug}/${seasonSlug}/news`);
    await reader.locator(`a[href="/article/${article.id}"]`).first().click();
    const img = reader.locator('article > img').first();
    await img.waitFor({ state: 'visible', timeout: 8000 }).catch(async (e) => { console.error('PAGE:', reader.url(), (await reader.locator('body').innerText()).slice(0, 400)); throw e; });
    await img.evaluate((image) => image.decode());
    const shown = await img.boundingBox();
    assert.ok(shown && shown.width <= 512.5, `the cover is at most 512 CSS px wide (${shown?.width})`);
    await fit(reader, 'article');
    step(`A visitor opens the article: the cover is ${Math.round(shown.width)} CSS px wide, no sideways scroll.`);
  } finally {
    await cleanupFixtures(db, made).catch((e) => console.error('cleanup:', e.message));
    await browser.close();
  }
}
await target.cleanup();
console.log(`served commit: ${servedCommit}`);
console.log(steps.join('\n'));
console.log('All steps passed.');
