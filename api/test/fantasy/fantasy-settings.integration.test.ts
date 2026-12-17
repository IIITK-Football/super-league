// Group: fantasy. A season's fantasy settings through the Worker handlers and the real local database: only a dictator
// reads or saves them; a pick can be saved and changed until kickoff and is then refused; a win/draw/loss season takes an
// outcome pick; switched off, new picks are refused while saved picks and the standings stay readable.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clients, localKeys, uniqueEmail } from '../auth/local-supabase';

let admin: SupabaseClient;
let fan = { id: '', token: '' };
let boss = { id: '', token: '' };
let seasonId = '';
let divisionId = '';
let divisionSlug = '';
let seasonSlug = '';
let matchId = '';

async function signIn(label: string) {
  const keys = localKeys();
  const email = uniqueEmail(label);
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const v = await clients(keys).anon().auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type: 'magiclink' });
  if (v.error) throw v.error;
  return { id: data.user.id, token: v.data.session!.access_token };
}
const json = (token: string | null, body?: unknown) => ({
  method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const pick = async (token: string, body: unknown) => {
  const { POST } = await import('../../src/handlers/predictions-by-match');
  const res = await POST(new Request(`http://localhost/api/predictions/${matchId}`, json(token, body)), { params: Promise.resolve({ match_id: matchId }) });
  return { status: res.status, body: await res.json() };
};
const settingsRoute = async (method: 'GET' | 'PUT', token: string | null, body?: unknown, id = seasonId) => {
  const { fantasyAdmin } = await import('../../src/seasonFantasy');
  const res = await fantasyAdmin[method](new Request(`http://localhost/api/admin/seasons/${id}/fantasy`, { ...json(token, body), method }), { params: Promise.resolve({ id }) });
  return { status: res.status, body: await res.json() };
};
const SETTINGS = { scoreline_enabled: true, outcome_enabled: true, exact_points: 300, outcome_points: 100, goal_penalty: 10, scorer_points: 100, assist_points: 50 };

beforeAll(async () => {
  const keys = localKeys();
  Object.assign(process.env, { SUPABASE_URL: keys.url, SUPABASE_PUBLISHABLE_KEY: keys.publishable, SUPABASE_SECRET_KEY: keys.secret });
  admin = clients(keys).admin;
  divisionSlug = `fantasy-div-${Date.now()}`;
  const { data: division, error: divisionError } = await admin.from('divisions').insert({ name: 'Fantasy settings division', slug: divisionSlug, visibility: 'public' }).select('id, slug').single();
  if (divisionError) throw divisionError;
  divisionId = division!.id;
  seasonSlug = `fantasy-settings-${Date.now()}`;
  const { data: season, error } = await admin.from('seasons').insert({
    division_id: division!.id, name: 'Fantasy settings', slug: seasonSlug, visibility: 'public', is_current: true,
  }).select('id').single();
  if (error) throw error;
  seasonId = season!.id;
  await admin.from('season_sections').upsert({ season_id: seasonId, section_key: 'fantasy', enabled: true, nav_visible: true });
  const teams = ((await admin.from('team_entries').select('team_id').limit(2)).data ?? []).map((e) => e.team_id);
  const { data: match, error: matchError } = await admin.from('matches').insert({
    home_team_id: teams[0], away_team_id: teams[1], season_id: seasonId, status: 'scheduled', date: '2031-05-01T10:00:00Z',
  }).select('id').single();
  if (matchError) throw matchError;
  matchId = match!.id;
  fan = await signIn('fs-fan');
  boss = await signIn('fs-boss');
  await admin.from('user_roles').insert({ user_id: boss.id, role: 'dictator' });
}, 90000);

afterAll(async () => {
  if (!admin) return;
  await admin.from('predictions').delete().eq('match_id', matchId);
  await admin.from('matches').delete().eq('id', matchId);
  await admin.from('seasons').delete().eq('id', seasonId);
  await admin.from('divisions').delete().eq('id', divisionId);
  for (const user of [fan, boss]) if (user.id) await admin.auth.admin.deleteUser(user.id);
}, 30000);

describe('fantasy settings', { timeout: 30000 }, () => {
  it('is for dictators only', async () => {
    expect((await settingsRoute('GET', null)).status).toBe(401);
    expect((await settingsRoute('GET', fan.token)).status).toBe(403);
    expect((await settingsRoute('PUT', fan.token, { enabled: true, settings: SETTINGS })).status).toBe(403);
    const read = await settingsRoute('GET', boss.token);
    expect(read.status).toBe(200);
    expect(read.body.data).toMatchObject({ enabled: true, settings: SETTINGS });
  });

  it('refuses settings with no prediction type or a bad number', async () => {
    expect((await settingsRoute('PUT', boss.token, { enabled: true, settings: { ...SETTINGS, scoreline_enabled: false, outcome_enabled: false } })).status).toBe(400);
    expect((await settingsRoute('PUT', boss.token, { enabled: true, settings: { ...SETTINGS, exact_points: -1 } })).status).toBe(400);
    expect((await settingsRoute('PUT', boss.token, { enabled: 'yes', settings: SETTINGS })).status).toBe(400);
  });

  it('saves a scoreline, changes it before kickoff, and refuses once the match is live', async () => {
    expect((await pick(fan.token, { predicted_home_score: 1, predicted_away_score: 0 })).body).toMatchObject({ success: true, updated: false });
    const again = await pick(fan.token, { predicted_home_score: 2, predicted_away_score: 2 });
    expect(again.body).toMatchObject({ success: true, updated: true });
    const { data } = await admin.from('predictions').select('predicted_home_score, predicted_away_score').eq('match_id', matchId);
    expect(data).toEqual([{ predicted_home_score: 2, predicted_away_score: 2 }]);
    expect((await pick(fan.token, { predicted_home_score: -1, predicted_away_score: 2 })).status).toBe(400);
    await admin.from('matches').update({ status: 'live' }).eq('id', matchId);
    expect((await pick(fan.token, { predicted_home_score: 3, predicted_away_score: 3 })).status).toBe(409);
    await admin.from('matches').update({ status: 'scheduled', date: new Date(Date.now() - 60000).toISOString() }).eq('id', matchId);
    expect((await pick(fan.token, { predicted_home_score: 3, predicted_away_score: 3 })).status).toBe(409);
    await admin.from('matches').update({ date: '2031-05-01T10:00:00Z' }).eq('id', matchId);
  });

  it('takes a win/draw/loss pick when the scoreline type is off, and grades it with the configured points', async () => {
    const saved = await settingsRoute('PUT', boss.token, { enabled: true, settings: { ...SETTINGS, scoreline_enabled: false, outcome_points: 150 } });
    expect(saved.body.data.settings).toMatchObject({ scoreline_enabled: false, outcome_points: 150 });
    expect((await pick(fan.token, { predicted_home_score: 1, predicted_away_score: 0 })).status).toBe(400);
    expect((await pick(fan.token, { predicted_outcome: 'home' })).status).toBe(200);
    const { data } = await admin.from('predictions').select('predicted_home_score, predicted_outcome').eq('match_id', matchId).single();
    expect(data).toEqual({ predicted_home_score: null, predicted_outcome: 'home' });
    await admin.from('matches').update({ status: 'completed', home_score: 2, away_score: 0 }).eq('id', matchId);
    const grader = clients(localKeys()).anon();
    await grader.auth.setSession({ access_token: boss.token, refresh_token: 'x' }).catch(() => undefined);
    const { data: points } = await admin.rpc('prediction_points', {
      p_pred_home: null, p_pred_away: null, p_pred_outcome: 'home', p_scorers: [], p_assists: [], p_home: 2, p_away: 0,
      p_actual_scorers: [], p_actual_assists: [], p_settings: saved.body.data.settings,
    });
    expect(points).toBe(150);
    await admin.from('matches').update({ status: 'scheduled' }).eq('id', matchId);
  });

  it('switched off, refuses new picks but leaves saved picks and the standings readable', async () => {
    await settingsRoute('PUT', boss.token, { enabled: false, settings: SETTINGS });
    const { data: section } = await admin.from('season_sections').select('enabled, nav_visible').eq('season_id', seasonId).eq('section_key', 'fantasy').single();
    expect(section).toEqual({ enabled: false, nav_visible: false });
    expect((await pick(fan.token, { predicted_outcome: 'draw' })).status).toBe(409);

    const { GET } = await import('../../src/handlers/predictions-by-match');
    const mine = await GET(new Request(`http://localhost/api/predictions/${matchId}`, json(fan.token)), { params: Promise.resolve({ match_id: matchId }) });
    expect(mine.status).toBe(200);
    expect((await mine.json())).toMatchObject({ has_predicted: true, open: false });

    const history = await import('../../src/handlers/predictions-history');
    const scoped = `division=${divisionSlug}&season=${seasonSlug}`;
    const read = await history.GET(new Request(`http://localhost/api/predictions/history?${scoped}`, json(fan.token)));
    expect(read.status).toBe(200);
    expect((await read.json()).fantasy.enabled).toBe(false);

    const leaderboard = await import('../../src/handlers/predictions-leaderboard');
    const boardUrl = `http://localhost/api/predictions/leaderboard?${scoped}`;
    expect((await leaderboard.GET(new Request(boardUrl))).status).toBe(401);
    const board = await leaderboard.GET(new Request(boardUrl, json(fan.token)));
    expect(board.status).toBe(200); // the page learns the game is off from the answer, even with no points yet
    const empty = await board.json();
    expect([empty.data.fantasy.enabled, empty.data.overall]).toEqual([false, []]);

    await admin.from('predictions').update({ points_awarded: 40, status: 'graded' }).eq('match_id', matchId);
    const withPoints = await leaderboard.GET(new Request(boardUrl, json(fan.token)));
    expect(withPoints.status).toBe(200);
    expect((await withPoints.json()).data.overall).toHaveLength(1);
  });

  it('re-enabling does not reopen a match that has passed its deadline', async () => {
    await admin.from('matches').update({ date: new Date(Date.now() - 3600000).toISOString() }).eq('id', matchId);
    await settingsRoute('PUT', boss.token, { enabled: true, settings: SETTINGS });
    expect((await pick(fan.token, { predicted_home_score: 1, predicted_away_score: 1 })).status).toBe(409);
  });
});
