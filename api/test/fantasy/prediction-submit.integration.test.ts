// Group: fantasy. Submitting a prediction through the API route runs as the signed-in fan (D-04): the route forwards
// their token, so row level security stores the prediction under their own id. Before 2026-11-26 the route built its
// client without the token and refused every fan with 401. A visitor is still refused and nothing is stored.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clients, localKeys, uniqueEmail } from '../auth/local-supabase';

let admin: SupabaseClient;
let caller: SupabaseClient;
let fan = { id: '', token: '' };
let matchId = '';

const submit = async (token: string | null, body: Record<string, unknown>) => {
  const { POST } = await import('../../src/handlers/predictions-by-match');
  const res = await POST(new Request(`http://localhost/api/predictions/${matchId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ match_id: matchId }) });
  return { status: res.status, body: await res.json() };
};

beforeAll(async () => {
  const keys = localKeys();
  Object.assign(process.env, { SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret });
  admin = clients(keys).admin;
  const { data: season } = await admin.from('seasons').select('id, division:divisions!inner(slug)').eq('division.slug', 'harbor-league').eq('is_current', true).single();
  const teams = ((await admin.from('team_entries').select('team_id').eq('season_id', season!.id).limit(2)).data ?? []).map((e) => e.team_id);
  const { data: match, error } = await admin.from('matches').insert({
    home_team_id: teams[0], away_team_id: teams[1], season_id: season!.id, status: 'scheduled', date: '2031-03-01T10:00:00Z',
  }).select('id').single();
  if (error) throw error;
  matchId = match!.id;

  const email = uniqueEmail('predict');
  const { data, error: userError } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (userError) throw userError;
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  caller = clients(keys).anon();
  const v = await caller.auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: 'magiclink' });
  if (v.error) throw v.error;
  fan = { id: data.user.id, token: v.data.session!.access_token };
}, 60000);

afterAll(async () => {
  if (!admin) return;
  if (matchId) {
    await admin.from('predictions').delete().eq('match_id', matchId);
    await admin.from('matches').delete().eq('id', matchId);
  }
  if (fan.id) await admin.auth.admin.deleteUser(fan.id);
}, 30000);

describe('prediction submission', () => {
  const prediction = () => ({ predicted_home_score: 1, predicted_away_score: 0, predicted_scorers: ['someone'], predicted_assists: [] });

  it('stores a signed-in fan\'s prediction under their own id', async () => {
    const r = await submit(fan.token, prediction());
    expect(r.status).toBe(200);
    const { data } = await admin.from('predictions').select('user_id, predicted_home_score, predicted_away_score').eq('match_id', matchId);
    expect(data).toEqual([{ user_id: fan.id, predicted_home_score: 1, predicted_away_score: 0 }]);
  });

  it('keeps picks locked after an early kickoff is undone', async () => {
    const change = await admin.from('matches').update({ kickoff_undone_at: new Date().toISOString() }).eq('id', matchId);
    if (change.error) throw change.error;
    const updated = { ...prediction(), predicted_home_score: 2 };
    try {
      expect((await submit(fan.token, updated)).status).toBe(409);
      const direct = await caller.from('predictions').update({ predicted_home_score: 2 }).eq('match_id', matchId);
      expect(direct.error?.code).toBe('22023');
    } finally {
      await admin.from('matches').update({ kickoff_undone_at: null }).eq('id', matchId);
    }
  });

  it('refuses a visitor and stores nothing for them', async () => {
    const before = (await admin.from('predictions').select('id', { count: 'exact', head: true }).eq('match_id', matchId)).count;
    expect((await submit(null, prediction())).status).toBe(401);
    expect((await admin.from('predictions').select('id', { count: 'exact', head: true }).eq('match_id', matchId)).count).toBe(before);
  });

  it('keeps archive picks private and readable while refusing writes through the Worker and Data API', async () => {
    const { data: current, error: currentError } = await admin.from('matches')
      .select('home_team_id, away_team_id, season:seasons!inner(division_id,division:divisions!inner(slug))')
      .eq('id', matchId).single();
    if (currentError) throw currentError;
    const scope = current.season as unknown as { division_id: string; division: { slug: string } };
    const slug = `fantasy-archive-${Date.now()}`;
    const { data: season, error: seasonError } = await admin.from('seasons')
      .insert({ division_id: scope.division_id, name: 'Fantasy archive', slug, visibility: 'public' })
      .select('id').single();
    if (seasonError) throw seasonError;
    let archivedMatch: string | undefined;
    let otherFan: string | undefined;
    try {
      const settings = await admin.from('season_sections').upsert({ season_id: season.id, section_key: 'fantasy', enabled: true });
      if (settings.error) throw settings.error;
      const match = await admin.from('matches').insert({
        home_team_id: current.home_team_id, away_team_id: current.away_team_id,
        season_id: season.id, status: 'scheduled', date: '2031-04-01T10:00:00Z',
      }).select('id').single();
      if (match.error) throw match.error;
      archivedMatch = match.data.id;
      const archiveUrl = `http://localhost/api/predictions/${archivedMatch}`;
      const params = { params: Promise.resolve({ match_id: archivedMatch! }) };
      const headers = { Authorization: `Bearer ${fan.token}`, 'Content-Type': 'application/json' };
      const { GET, POST } = await import('../../src/handlers/predictions-by-match');
      const archivedWrite = await POST(new Request(archiveUrl, {
        method: 'POST', headers, body: JSON.stringify(prediction()),
      }), params);
      expect(archivedWrite.status).toBe(409);
      expect((await archivedWrite.json()).message).toBe('Predictions are closed for this season.');
      const pick = { ...prediction(), user_id: fan.id, match_id: archivedMatch };
      const directInsert = await caller.from('predictions').insert(pick);
      expect(directInsert.error?.code).toBe('42501');

      const created = await admin.auth.admin.createUser({ email: uniqueEmail('other-predict'), email_confirm: true });
      if (created.error) throw created.error;
      otherFan = created.data.user.id;
      const existing = await admin.from('predictions').insert([
        pick, { ...pick, user_id: otherFan, predicted_home_score: 5 },
      ]).select('id, user_id');
      if (existing.error) throw existing.error;
      const ownId = existing.data.find((row) => row.user_id === fan.id)!.id;

      const directEdit = await caller.from('predictions')
        .update({ predicted_home_score: 2 }).eq('id', ownId).select('id');
      expect(directEdit.error).toBeNull();
      expect(directEdit.data).toEqual([]);
      const directRead = await caller.from('predictions').select('id, predicted_home_score').eq('match_id', archivedMatch);
      expect(directRead.data).toEqual([{ id: ownId, predicted_home_score: 1 }]);
      const saved = await GET(new Request(archiveUrl, { headers }), params);
      expect(saved.status).toBe(200);
      expect((await saved.json()).data).toMatchObject({ id: ownId, predicted_home_score: 1 });

      const history = await import('../../src/handlers/predictions-history');
      const historyUrl = `http://localhost/api/predictions/history?division=${scope.division.slug}&season=${slug}`;
      const response = await history.GET(new Request(historyUrl, { headers }));
      expect(response.status).toBe(200);
      expect((await response.json()).data.map((row: { id: string }) => row.id)).toEqual([ownId]);
    } finally {
      if (archivedMatch) {
        await admin.from('predictions').delete().eq('match_id', archivedMatch);
        await admin.from('matches').delete().eq('id', archivedMatch);
      }
      if (otherFan) await admin.auth.admin.deleteUser(otherFan);
      await admin.from('seasons').delete().eq('id', season.id);
    }
  });

  it('refuses match prediction reads and writes when its season has disabled fantasy', async () => {
    const { data: existing } = await admin.from('matches').select('home_team_id, away_team_id, season:seasons(division_id)')
      .eq('id', matchId).single();
    const scope = existing!.season as unknown as { division_id: string };
    const { data: season, error: seasonError } = await admin.from('seasons').insert({
      division_id: scope.division_id, name: 'Disabled fantasy', slug: `fantasy-off-${Date.now()}`, visibility: 'public',
    }).select('id').single();
    if (seasonError) throw seasonError;
    let disabledMatch: string | undefined;
    try {
      const settings = await admin.from('season_sections').insert({ season_id: season!.id, section_key: 'fantasy', enabled: false });
      if (settings.error) throw settings.error;
      const { data, error } = await admin.from('matches').insert({
        home_team_id: existing!.home_team_id, away_team_id: existing!.away_team_id,
        season_id: season!.id, status: 'scheduled', date: '2031-03-01T10:00:00Z',
      }).select('id').single();
      if (error) throw error;
      disabledMatch = data!.id;
      const { GET, POST } = await import('../../src/handlers/predictions-by-match');
      const params = { params: Promise.resolve({ match_id: disabledMatch! }) };
      const url = `http://localhost/api/predictions/${disabledMatch}`;
      const headers = { Authorization: `Bearer ${fan.token}`, 'Content-Type': 'application/json' };
      expect((await GET(new Request(url, { headers }), params)).status).toBe(404);
      expect((await POST(new Request(url, { method: 'POST', headers, body: JSON.stringify(prediction()) }), params)).status).toBe(409);
      const { count } = await admin.from('predictions').select('id', { count: 'exact', head: true }).eq('match_id', disabledMatch);
      expect(count).toBe(0);
    } finally {
      if (disabledMatch) await admin.from('matches').delete().eq('id', disabledMatch);
      await admin.from('seasons').delete().eq('id', season!.id);
    }
  });

});
