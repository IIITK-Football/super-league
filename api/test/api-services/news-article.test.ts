// Group: api-services. The article page asks for one article by its id and gets it, however far down the list it
// sits; an id that is not one gets nothing rather than an error.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { clients, localKeys } from '../auth/local-supabase';

const keys = localKeys();
const admin = clients(keys).admin;
let app: ReturnType<typeof createApp>;
const prefix = `article-by-id-${Date.now()}`;
let oldest = '';

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret, SL_ENVIRONMENT: 'local' });
  app = createApp();
  // Eleven newer articles push the first one off the list's first page.
  const rows = Array.from({ length: 12 }, (_, i) => ({ title: `${prefix}-${i}`, summary: 's', content: [], category: 'Official Editorial', author: 'Desk', date: new Date(Date.UTC(2099, 0, 1 + i)).toISOString() }));
  const { data, error } = await admin.from('newsletter').insert(rows).select('id, title');
  if (error) throw error;
  oldest = data!.find((r) => r.title === `${prefix}-0`)!.id;
});
afterAll(async () => { await admin.from('newsletter').delete().like('title', `${prefix}-%`); });

const get = async (query: string) => (await app.request(`http://localhost/api/news?${query}`)).json();

describe('one article by its id', () => {
  it('finds an article that is not on the first page of the list', async () => {
    const list = await get('page=1');
    expect(list.data.map((a: { id: string }) => a.id)).not.toContain(oldest);
    const one = await get(`id=${oldest}`);
    expect(one.data.map((a: { id: string }) => a.id)).toEqual([oldest]);
  });

  it('answers an id that is not one with nothing, not an error', async () => {
    const one = await get('id=not-an-id');
    expect(one).toMatchObject({ success: true, data: [] });
  });
});
