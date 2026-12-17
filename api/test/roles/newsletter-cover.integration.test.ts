import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { account, cleanup, startFixture, world } from './fixture';

const fixture = startFixture();
const title = `Cover authorization ${crypto.randomUUID()}`;
const scopedTitle = title + ' for a season';
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  const { url, publishable, secret } = fixture.keys;
  Object.assign(process.env, {
    SUPABASE_URL: url,
    SUPABASE_PUBLISHABLE_KEY: publishable,
    SUPABASE_SECRET_KEY: secret,
    SL_ENVIRONMENT: 'local',
  });
  app = createApp();
});

afterAll(async () => {
  await fixture.admin.from('newsletter').delete().in('title', [title, scopedTitle]);
  await cleanup(fixture);
});

it('requires the editor role and a cover before a news article can be published', async () => {
  const editor = await account(fixture, 'cover-editor', ['editor']);
  const scorer = await account(fixture, 'cover-scorer', ['scorer']);
  const cover = 'https://example.test/cover-1024x512.png';
  const publish = (token: string, image_url?: string) => app.request('http://localhost/api/admin/newsletter', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, summary: 'Synthetic article', category: 'Official Editorial', content: [], image_url }),
  });

  expect((await publish(scorer.token, cover)).status).toBe(403);
  expect((await publish(editor.token)).status).toBe(422);
  const before = await fixture.admin.from('newsletter').select('id').eq('title', title);
  expect(before.data).toEqual([]);

  expect((await publish(editor.token, cover)).status).toBe(200);
  const saved = await fixture.admin.from('newsletter').select('image_url').eq('title', title).single();
  expect(saved.data?.image_url).toBe(cover);
});


it('lets an editor publish a season article that requires sign-in to read', async () => {
  const season = (await world(fixture, `news-${crypto.randomUUID().slice(0, 8)}`)).seasons.cur;
  const editor = await account(fixture, 'season-news-editor', ['editor']);
  expect((await fixture.admin.from('season_sections').upsert({
    season_id: season, section_key: 'news', enabled: true, requires_login: true,
  })).error).toBeNull();

  const post = await app.request('http://localhost/api/admin/newsletter', {
    method: 'POST',
    headers: { Authorization: `Bearer ${editor.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: scopedTitle, season_id: season, summary: 'Synthetic season article', image_url: 'https://example.test/cover-1024x512.png' }),
  });
  expect(post.status).toBe(200);
  const published = (await post.json()).data;
  expect(published.season_id).toBe(season);

  const read = `http://localhost/api/news?id=${published.id}`;
  expect((await (await app.request(read)).json()).data).toEqual([]);
  const authorized = await app.request(read, { headers: { Authorization: `Bearer ${editor.token}` } });
  expect((await authorized.json()).data).toMatchObject([{ id: published.id, title: scopedTitle }]);
});
