import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { userClient } from '../../src/lib/supabase/clients';
import { localKeys } from '../auth/local-supabase';

const app = createApp();
beforeAll(() => {
  const keys = localKeys();
  vi.stubEnv('SUPABASE_URL', keys.url);
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', keys.publishable);
  vi.stubEnv('SUPABASE_SECRET_KEY', keys.secret);
  vi.stubEnv('SL_ENVIRONMENT', 'local');
  vi.stubEnv('SL_DEV_LOGIN', '1');
});
afterAll(() => vi.unstubAllEnvs());

it('opens a real session with each fixture’s database grants', async () => {
  const roles = { normal: [], player: [], captain: ['captain'], scorer: ['scorer'], referee: ['referee'], editor: ['editor'], dictator: ['dictator'] };
  const list = await app.request('/api/dev/personas');
  expect(list.status).toBe(200);
  expect(await list.clone().text()).not.toMatch(/@iiitkottayam|token/);
  const { personas } = await list.json();
  expect(personas.map(({ key }: { key: string }) => key)).toEqual(['visitor', ...Object.keys(roles)]);
  expect((await app.request('/api/admin/home')).status).toBe(401);
  for (const [persona, expected] of Object.entries(roles)) {
    const response = await app.request('/api/dev/session', {
      method: 'POST',
      headers: { Origin: 'http://localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({ persona }),
    });
    expect(response.status, persona).toBe(200);
    const { access_token } = await response.json();
    const client = userClient(access_token);
    const grants = await client.rpc('my_roles');
    expect(grants.error).toBeNull();
    expect(grants.data).toEqual(expected);
    expect(personas.find(({ key }: { key: string }) => key === persona).roles).toEqual(expected);
    if (persona === 'player' || persona === 'normal') {
      const linked = await client.rpc('my_player');
      expect(linked.error).toBeNull();
      if (persona === 'player') expect(linked.data).toEqual(expect.objectContaining({ id: expect.any(String) }));
      else expect(linked.data).toBeNull();
    }
    if (persona === 'scorer' || persona === 'referee') {
      const assignments = await client.from(`${persona}_assignments`).select('season_id');
      expect(assignments.error).toBeNull();
      expect(assignments.data).toEqual([expect.objectContaining({ season_id: expect.any(String) })]);
    }
    const admin = await app.request('/api/admin/home', { headers: { Authorization: `Bearer ${access_token}` } });
    expect(admin.status, persona).toBe(persona === 'dictator' ? 200 : 403);
  }
}, 35_000);
