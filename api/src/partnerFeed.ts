import { resolveCompetition, seasonTable, type CompetitionMatch, type StageRow } from './lib/competition';
import { leagueTable } from './lib/standings';
import { bearerToken, publicClient, requestClient } from './lib/supabase/clients';

const tokenPattern = /^slp_[0-9a-f]{64}$/;
const privateHeaders = { 'Cache-Control': 'no-store' };
const error = (status: number, message: string, headers = {}) =>
  Response.json({ success: false, message }, { status, headers: { ...privateHeaders, ...headers } });
const reply = (data: unknown, status = 200) =>
  Response.json({ success: true, data }, { status, headers: privateHeaders });

const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
const digest = async (text: string) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

type Season = { id: string; division_id: string; slug: string; name: string; status: string; format: string };
type Match = CompetitionMatch & { season_id: string; updated_at: string | null };
type Snapshot = {
  status: number;
  scope: string;
  retry_after?: number;
  divisions?: { id: string; slug: string; name: string }[];
  seasons?: Season[];
  matches?: Match[];
  stages?: (StageRow & { season_id: string })[];
  entries?: { id: string; name: string; season_id: string }[];
};
type Cached = { scope: string; expires: number; body: string; etag: string };

function bySeason<T extends { season_id: string }>(rows: T[]) {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const group = grouped.get(row.season_id) ?? [];
    group.push(row);
    grouped.set(row.season_id, group);
  }
  return grouped;
}

async function representation(snapshot: Snapshot): Promise<Cached> {
  const { divisions = [], seasons = [], matches = [], stages = [], entries = [] } = snapshot;
  const matchGroups = bySeason(matches);
  const stageGroups = bySeason(stages);
  const entryGroups = bySeason(entries);
  const standings = seasons.map(season => {
    const teams = (entryGroups.get(season.id) ?? []).map(({ id, name }) => ({ id, name, logo_url: null }));
    const scheduled = matchGroups.get(season.id) ?? [];
    const competition = resolveCompetition({ format: season.format, stages: stageGroups.get(season.id) ?? [],
      matches: scheduled, teams, slots: [] });
    const rows = seasonTable(competition) ?? leagueTable(teams, scheduled);
    return { season_id: season.id, rows: rows.map(({ rank, teamId, teamName, stats }) => ({
      rank, team_id: teamId, team_name: teamName, played: stats.matchesPlayed, won: stats.won,
      drawn: stats.drawn, lost: stats.lost, goals_for: stats.goalsFor, goals_against: stats.goalsAgainst,
      goal_difference: stats.goalDifference, points: stats.points,
    })) };
  });
  const date = (value: string | null | undefined) => value ? new Date(value).toISOString() : null;
  const fixtures = matches.map(({ stage_id: _stage, ...match }) =>
    ({ ...match, date: date(match.date), updated_at: date(match.updated_at) }));
  const body = JSON.stringify({ version: 1, divisions, seasons, matches: fixtures, standings });
  return {
    scope: snapshot.scope, expires: Date.now() + (matches.some(match => match.status === 'live') ? 5_000 : 30_000),
    body, etag: `"${await digest(body)}"`,
  };
}

let cached: Cached | undefined;
export async function partnerFeed(request: Request) {
  const token = bearerToken(request.headers.get('authorization'));
  if (!tokenPattern.test(token)) return error(401, 'Partner key required.', { 'WWW-Authenticate': 'Bearer' });
  try {
    const previous = cached && cached.expires > Date.now() ? cached : undefined;
    const { data, error: failure } = await publicClient().rpc('partner_feed_read', { p_key: token, p_scope: previous?.scope ?? null });
    if (failure || !data) return error(503, 'The partner feed is temporarily unavailable.');
    const snapshot: Snapshot = data;
    if (snapshot.status === 401) return error(401, 'Partner key required.', { 'WWW-Authenticate': 'Bearer' });
    if (snapshot.status === 429) return error(429, 'Too many partner requests.', { 'Retry-After': String(snapshot.retry_after) });
    if (snapshot.status !== 200) return error(503, 'The partner feed is temporarily unavailable.');
    const answer = snapshot.seasons ? await representation(snapshot) : previous;
    if (!answer) return error(503, 'The partner feed is temporarily unavailable.');
    cached = answer;
    const headers = { ETag: answer.etag, 'Cache-Control': 'private, no-cache', Vary: 'Authorization' };
    const validators = request.headers.get('if-none-match')?.split(',').map(tag => tag.trim().replace(/^W\//, ''));
    if (validators?.some(tag => tag === '*' || tag === answer.etag)) return new Response(null, { status: 304, headers });
    return new Response(answer.body, { headers: { ...headers, 'Content-Type': 'application/json' } });
  } catch {
    return error(503, 'The partner feed is temporarily unavailable.');
  }
}

function manage(run: (request: Request, client: ReturnType<typeof requestClient>, id?: string) => Promise<Response>) {
  return async (request: Request, context: { params: Promise<{ id?: string }> }) => {
    const token = bearerToken(request.headers.get('authorization'));
    if (!token) return error(401, 'Sign in to manage partner keys.');
    try {
      const client = requestClient(request);
      const { data, error: failure } = await client.auth.getClaims(token);
      if (failure || !data?.claims?.sub) return error(401, 'Sign in to manage partner keys.');
      return await run(request, client, (await context.params).id);
    } catch {
      return error(503, 'Could not manage partner keys.');
    }
  };
}

function manageResult(data: unknown, failure: { code?: string } | null, status = 200) {
  if (!failure) return reply(data, status);
  if (failure.code === '42501') return error(403, 'Only a dictator can manage partner keys.');
  if (failure.code === 'P0002') return error(404, 'Partner key not found.');
  return error(503, 'Could not manage partner keys.');
}

export const partnerKeys = {
  GET: manage(async (_request, client) => {
    const { data, error: failure } = await client.rpc('partner_feed_key_list');
    return manageResult(data, failure);
  }),
  POST: manage(async (request, client) => {
    const body = await request.json().catch(() => null);
    const label = typeof body?.label === 'string' ? body.label.trim() : '';
    if (!label || label.length > 100) return error(400, 'Enter a partner name between 1 and 100 characters.');
    const key = `slp_${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
    const { data, error: failure } = await client.rpc('partner_feed_key_issue', { p_label: label, p_hash: await digest(key) });
    return manageResult(failure ? null : { ...data, key }, failure, 201);
  }),
};

export const partnerKey = {
  DELETE: manage(async (_request, client, id) => {
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return error(400, 'Invalid partner key ID.');
    }
    const { data, error: failure } = await client.rpc('partner_feed_key_revoke', { p_id: id });
    return manageResult(data, failure);
  }),
};
