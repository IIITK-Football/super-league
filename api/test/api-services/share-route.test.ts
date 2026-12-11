// Group: api-services. The share routes are mounted: the public target validates its input before reading anything,
// the dictator routes refuse a visitor, and a share picture gets a server-made key of an allowed type only.
import { expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { keys } from '../../src/lib/storage';
import { localKeys } from '../auth/local-supabase';

it('refuses malformed and unauthenticated calls, and keys pictures by season', async () => {
  const k = localKeys();
  Object.assign(process.env, { SUPABASE_URL: k.url, SUPABASE_PUBLISHABLE_KEY: k.publishable, SUPABASE_SECRET_KEY: k.secret, SL_ENVIRONMENT: 'local' });
  const app = createApp();
  const headers = { 'User-Agent': 'share-route-test' };
  expect((await app.request('http://localhost/api/share/target?division=Bad%20Slug', { headers })).status).toBe(400);
  const season = '11111111-1111-4111-8111-111111111111';
  for (const [path, method] of [[`/admin/seasons/${season}/share`, 'GET'], [`/admin/seasons/${season}/share`, 'PUT'], [`/admin/seasons/${season}/share/image`, 'POST']]) {
    expect((await app.request(`http://localhost/api${path}`, { method, headers })).status, `${method} ${path}`).toBe(401);
  }
  expect(keys.shareImage(season, 'abc', 'image/webp')).toBe(`share/${season}/abc.webp`);
  expect(() => keys.shareImage(season, 'abc', 'image/gif')).toThrow(/PNG, JPEG or WebP/);
});
