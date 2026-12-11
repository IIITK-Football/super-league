import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { account, startFixture, type Roles } from '../roles/fixture';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });
let fixture: Roles;
let dictator: string;
let fan: string;
const issued: string[] = [];
const app = createApp();
const admin = '/api/admin/partner-keys';
const feed = '/api/partner/v1/feed';

function call(path: string, token?: string, init: RequestInit = {}) {
  return app.request(`http://localhost${path}`, { ...init, headers: {
    ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', ...init.headers,
  } });
}

beforeAll(async () => {
  fixture = startFixture();
  Object.assign(process.env, { SUPABASE_URL: fixture.keys.url, SUPABASE_PUBLISHABLE_KEY: fixture.keys.publishable });
  dictator = (await account(fixture, 'partner-dictator', ['dictator'])).token;
  fan = (await account(fixture, 'partner-fan')).token;
});
afterAll(async () => {
  if (!fixture) return;
  for (const id of issued) await call(`${admin}/${id}`, dictator, { method: 'DELETE' });
  for (const id of fixture.users) await fixture.admin.auth.admin.deleteUser(id);
});

it('protects all key management routes and refuses partner reads from other credentials', async () => {
  for (const token of [undefined, fan]) {
    const status = token ? 403 : 401;
    expect((await call(admin, token)).status).toBe(status);
    expect((await call(admin, token, { method: 'POST', body: '{"label":"Test"}' })).status).toBe(status);
    expect((await call(`${admin}/00000000-0000-4000-8000-000000000001`, token, { method: 'DELETE' })).status).toBe(status);
    expect((await call(feed, token)).status).toBe(401);
  }
  expect((await call(feed, `slp_${'0'.repeat(64)}`)).status).toBe(401);
  expect((await call(feed, undefined, { method: 'POST' })).status).toBe(405);
});

it('serves a stable snapshot and rejects revoked credentials against a warm cache', async () => {
  const response = await call(admin, dictator, { method: 'POST', body: '{"label":"Fixture reader"}' });
  expect(response.status).toBe(201);
  const { data: { id, key } } = await response.json();
  issued.push(id);
  const { data: list } = await (await call(admin, dictator)).json();
  const stored = list.find((entry: { id: string }) => entry.id === id);
  expect(Object.keys(stored).sort()).toEqual(['created_at', 'id', 'label', 'revoked_at']);

  const first = await call(feed, key);
  expect(first.status).toBe(200);
  expect(first.headers.get('cache-control')).toBe('private, no-cache');
  const body = await first.json();
  expect(Object.keys(body).sort()).toEqual(['divisions', 'matches', 'seasons', 'standings', 'version']);
  expect(body.version).toBe(1);
  expect(body.seasons.length).toBeGreaterThan(0);
  expect(body.matches.length).toBeGreaterThan(0);
  expect(Object.keys(body.matches[0]).sort()).toEqual(['away_penalties', 'away_score', 'away_team_id', 'away_team_name',
    'date', 'home_penalties', 'home_score', 'home_team_id', 'home_team_name', 'id', 'season_id', 'status', 'updated_at', 'venue']);
  const condition = { headers: { 'If-None-Match': first.headers.get('etag')! } };
  const same = await call(feed, key, condition);
  expect(same.status).toBe(304);
  expect(await same.text()).toBe('');
  expect((await call(feed, undefined, condition)).status).toBe(401);
  expect((await call(`${admin}/${id}`, dictator, { method: 'DELETE' })).status).toBe(200);
  expect((await call(feed, key, condition)).status).toBe(401);
});
