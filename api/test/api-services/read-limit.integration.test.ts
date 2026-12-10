// Group: api-services. The Worker's read limit counts a signed-in reader by account, and a visitor by address and
// browser. On a campus many phones share one public address and send the same user agent; a registration rush must not
// exhaust one shared allowance for everyone signed in behind it.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { account, startFixture, type Roles } from '../roles/fixture';

let f: Roles;
let tokens: string[] = [];

beforeAll(async () => {
  f = startFixture();
  Object.assign(process.env, { SUPABASE_URL: f.keys.url, SUPABASE_PUBLISHABLE_KEY: f.keys.publishable, SUPABASE_SECRET_KEY: f.keys.secret });
  tokens = [(await account(f, 'reader-a')).token, (await account(f, 'reader-b')).token];
}, 60000);

afterAll(async () => {
  for (const id of f?.users ?? []) await f.admin.auth.admin.deleteUser(id);
});

// Reads from one shared address and browser, as a campus network sends them; the status of the last one.
async function reads(count: number, token: string | null, agent: string) {
  const app = createApp();
  let last = 0;
  for (let i = 0; i < count; i += 1) {
    const headers: Record<string, string> = { 'user-agent': agent, 'cf-connecting-ip': '203.0.113.7' };
    if (token) headers.authorization = `Bearer ${token}`;
    last = (await app.request('http://localhost/api/nothing-here', { headers })).status;
  }
  return last;
}

it('counts signed-in readers by account, so two of them behind one address each get the full allowance', async () => {
  const agent = `campus-phone-${Date.now()}`;
  expect(await reads(100, tokens[0], agent)).toBe(404);
  expect(await reads(100, tokens[1], agent)).toBe(404);
  expect(await reads(21, tokens[0], agent)).toBe(429);
}, 60000);

it('still counts visitors by address and browser', async () => {
  const agent = `campus-visitor-${Date.now()}`;
  expect(await reads(60, null, agent)).toBe(404);
  expect(await reads(1, null, agent)).toBe(429);
  expect(await reads(1, 'not-a-token', `${agent}-2`)).toBe(404);
}, 60000);
