// Group: api-services. The season fantasy settings route is mounted and refuses a caller with no session before anything
// is read or written; the database-backed cases are in test/fantasy.
import { expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { localKeys } from '../auth/local-supabase';

it('answers 401 to a visitor, on read and on save', async () => {
  const keys = localKeys();
  Object.assign(process.env, { SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret, SL_ENVIRONMENT: 'local' });
  const app = createApp();
  const url = 'http://localhost/api/admin/seasons/11111111-1111-4111-8111-111111111111/fantasy';
  expect((await app.request(url)).status).toBe(401);
  expect((await app.request(url, { method: 'PUT', body: '{}', headers: { 'Content-Type': 'application/json' } })).status).toBe(401);
});
