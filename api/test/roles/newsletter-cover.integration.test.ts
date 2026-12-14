import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { account, cleanup, startFixture } from './fixture';

const fixture = startFixture();
const title = `Cover authorization ${crypto.randomUUID()}`;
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
  await fixture.admin.from('newsletter').delete().eq('title', title);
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
