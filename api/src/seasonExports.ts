// A dictator's exports of one season (registrations, rosters, results, events, statistics) as CSV or JSON, and the
// season's integrity report. Every call uses the caller's own client, so row-level security and the database's
// dictator checks apply; the export is recorded in the audit history. Emails, account ids and secrets are never selected.
import { handleError } from './lib/errorHandler';
import { requestClient } from './lib/supabase/clients';
import { applicantQuery, dictator } from './registrationApplications';

type Client = ReturnType<typeof requestClient>;
type Row = Record<string, unknown>;
type Table = { columns: string[]; rows: Row[] };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 1000;
export const EXPORT_KINDS = ['registrations', 'rosters', 'results', 'events', 'stats'] as const;
type Kind = (typeof EXPORT_KINDS)[number];
const FILTERS = ['status', 'hostel', 'year', 'placement'];

// What each finding means, in the dictator's words.
export const FINDINGS: Record<string, { title: string; explain: string }> = {
  incomplete_registration: { title: 'Registrations missing details', explain: 'Sent in or confirmed without a legal name, roll number or mobile number.' },
  duplicate_player: { title: 'One player on two registrations', explain: 'Two live registrations point at the same player. Withdraw or refuse the extra one.' },
  duplicate_roll_number: { title: 'Roll number used twice', explain: 'Two live registrations share a roll number. One may be a typo or a second account.' },
  link_conflict: { title: 'Player linked to another account', explain: 'The registration claims a player who belongs to a different account.' },
  confirmed_not_placed: { title: 'Confirmed but not on a team', explain: 'Fine while teaming is open. Place these players before the season starts.' },
  roster_not_registered: { title: 'On a team without a confirmed registration', explain: 'Expected for players carried over; check the others.' },
  match_team_missing: { title: 'Matches without a team', explain: 'A live or played match needs both teams.' },
  match_team_not_entered: { title: 'Match team not in this season', explain: 'Enter the team in the season or correct the match.' },
  event_wrong_team: { title: 'Events for a team not in the match', explain: 'Goals and cards count only for the two teams playing.' },
  event_player_not_rostered: { title: 'Events by players without a team', explain: 'The player has no roster place this season, so statistics show no club.' },
  score_below_events: { title: 'Score lower than its events', explain: 'The events add up to more goals than the recorded score. Correct a goal or the result.' },
  score_above_events: { title: 'Goals nobody is credited with', explain: 'The score is higher than its recorded goals, so some goals have no scorer in the statistics.' },
};

const text = (value: unknown) => (value === null || value === undefined ? '' : Array.isArray(value) ? value.join(' / ') : String(value));
// A cell starting with = + - @ would run as a formula in a spreadsheet; a leading quote keeps it text.
const cell = (value: unknown) => {
  let out = text(value);
  if (/^[=+\-@\t\r]/.test(out)) out = `'${out}`;
  return /[",\n\r]/.test(out) ? `"${out.replace(/"/g, '""')}"` : out;
};
export const toCsv = ({ columns, rows }: Table) =>
  `${[columns.join(','), ...rows.map((row) => columns.map((c) => cell(row[c])).join(','))].join('\r\n')}\r\n`;

async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

async function names(supabase: Client, table: 'teams' | 'players', ids: string[]) {
  const map = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 200) {
    const select = table === 'teams' ? 'id, name' : 'id, first_name, last_name';
    const { data, error } = await supabase.from(table).select(select).in('id', unique.slice(i, i + 200));
    if (error) throw error;
    for (const r of (data ?? []) as unknown as Array<Record<string, string>>) map.set(r.id, table === 'teams' ? r.name : `${r.first_name} ${r.last_name}`.trim());
  }
  return map;
}

async function teamOfEntries(supabase: Client, season: string) {
  const entries = await all((from, to) => supabase.from('team_entries').select('id, team_id').eq('season_id', season).order('id').range(from, to));
  const teams = await names(supabase, 'teams', entries.map((e: any) => e.team_id));
  return new Map(entries.map((e: any) => [e.id as string, teams.get(e.team_id) ?? '']));
}

const label = (key: string) => key.replace(/_/g, ' ');

// One match event as an export row. The second player is a goal's assist or a substitution's player coming on, so each
// has its own column; How is a goal's detail (penalty, free_kick, header), or for a shoot-out kick its turn and
// whether it went in ("kick 2, scored"). Half time belongs to no team.
export const EVENT_COLUMNS = ['Date', 'Match', 'Minute', 'Event', 'Team', 'Player', 'Assist', 'Came on', 'How'];
export function eventRow(e: any, m: any, team: (id: string) => string | undefined, player: (id: string) => string | undefined) {
  return {
    Date: m?.date ?? null, Match: `${team(m?.home_team_id) ?? '?'} v ${team(m?.away_team_id) ?? '?'}`, Minute: e.minute === null ? null : `${e.minute}${e.added_minute ? `+${e.added_minute}` : ''}`,
    Event: e.kind, Team: e.team_id ? team(e.team_id) ?? '' : '', Player: player(e.player_id) ?? '',
    Assist: e.kind === 'goal' ? player(e.assist_player_id) ?? '' : '',
    'Came on': e.kind === 'sub' ? player(e.assist_player_id) ?? '' : '',
    How: e.kind === 'shootout_kick' ? `kick ${e.kick_order}, ${e.kick_scored ? 'scored' : 'missed'}` : e.detail ?? '',
  };
}

async function build(supabase: Client, season: string, kind: Kind, params: URLSearchParams): Promise<Table> {
  if (kind === 'registrations') {
    const fields = 'id, name, legal_name, roll_number, roll_year, phone, hostel_name, status, positions, foot, jersey, custom, played_before, refusal_reason, submitted_at, team_entry_id';
    const [list, teams] = await Promise.all([
      all((from, to) => applicantQuery(supabase, season, params, 100000, fields).range(from, to) as any), teamOfEntries(supabase, season)]);
    const answers = [...new Set(list.flatMap((a: any) => Object.keys(a.custom ?? {})))].sort();
    const columns = ['Name', 'Legal name', 'Roll number', 'Joined', 'Mobile', 'Hostel', 'Status', 'Position', 'Foot', 'Jersey', 'Team', 'Registered', 'Refused because', ...answers.map(label)];
    const rows = list.map((a: any) => ({
      Name: a.name, 'Legal name': a.legal_name, 'Roll number': a.roll_number, Joined: a.roll_year, Mobile: a.phone, Hostel: a.hostel_name, Status: a.status,
      Position: a.positions, Foot: a.foot, Jersey: a.jersey, Team: a.team_entry_id ? teams.get(a.team_entry_id) ?? '' : '',
      Registered: a.submitted_at, 'Refused because': a.refusal_reason, ...Object.fromEntries(answers.map((k) => [label(k), a.custom?.[k] ?? null])),
    }));
    return { columns, rows };
  }
  if (kind === 'rosters') {
    const [members, teams, confirmed] = await Promise.all([
      all((from, to) => supabase.from('roster_memberships').select('player_id, team_entry_id, jersey_number, position, joined_via').eq('season_id', season).order('id').range(from, to)),
      teamOfEntries(supabase, season),
      all((from, to) => supabase.from('player_applications').select('player_id, status').eq('season_id', season).eq('status', 'confirmed').order('id').range(from, to)),
    ]);
    const players = await names(supabase, 'players', members.map((m: any) => m.player_id));
    const registered = new Set(confirmed.map((c: any) => c.player_id));
    const rows = members.map((m: any) => ({
      Team: teams.get(m.team_entry_id) ?? '', Player: players.get(m.player_id) ?? '', Jersey: m.jersey_number, Position: m.position,
      'Joined by': m.joined_via, Registered: registered.has(m.player_id) ? 'Yes' : 'No',
    })).sort((a, b) => String(a.Team).localeCompare(String(b.Team)) || String(a.Player).localeCompare(String(b.Player)));
    return { columns: ['Team', 'Player', 'Jersey', 'Position', 'Joined by', 'Registered'], rows };
  }
  if (kind === 'results') {
    const matches = await all((from, to) => supabase.from('matches')
      .select('id, date, home_team_id, away_team_id, home_score, away_score, home_penalties, away_penalties, status, result_kind, result_reason, venue')
      .eq('season_id', season).order('date').order('id').range(from, to));
    const teams = await names(supabase, 'teams', matches.flatMap((m: any) => [m.home_team_id, m.away_team_id]));
    return {
      columns: ['Date', 'Home', 'Away', 'Home goals', 'Away goals', 'Home penalties', 'Away penalties', 'Status', 'Result', 'Reason', 'Venue'],
      rows: matches.map((m: any) => ({
        Date: m.date, Home: teams.get(m.home_team_id) ?? '', Away: teams.get(m.away_team_id) ?? '', 'Home goals': m.home_score, 'Away goals': m.away_score,
        'Home penalties': m.home_penalties, 'Away penalties': m.away_penalties, Status: m.status, Result: m.result_kind, Reason: m.result_reason, Venue: m.venue,
      })),
    };
  }
  if (kind === 'events') {
    const matches = await all((from, to) => supabase.from('matches').select('id, date, home_team_id, away_team_id').eq('season_id', season).order('id').range(from, to));
    const byMatch = new Map(matches.map((m: any) => [m.id as string, m]));
    const events: any[] = [];
    const ids = [...byMatch.keys()];
    for (let i = 0; i < ids.length; i += 100) {
      events.push(...await all((from, to) => supabase.from('match_events').select('match_id, team_id, kind, player_id, assist_player_id, detail, kick_order, kick_scored, minute, added_minute')
        .in('match_id', ids.slice(i, i + 100)).is('voided_at', null).order('id').range(from, to)));
    }
    const [teams, players] = await Promise.all([
      names(supabase, 'teams', [...byMatch.values()].flatMap((m: any) => [m.home_team_id, m.away_team_id])),
      names(supabase, 'players', events.flatMap((e) => [e.player_id, e.assist_player_id])),
    ]);
    const rows = events.map((e) => {
      const m: any = byMatch.get(e.match_id);
      return eventRow(e, m, (id) => teams.get(id), (id) => players.get(id));
    }).sort((a, b) => String(a.Date).localeCompare(String(b.Date)) || String(a.Match).localeCompare(String(b.Match)) || (parseInt(String(a.Minute)) || 0) - (parseInt(String(b.Minute)) || 0));
    return { columns: EVENT_COLUMNS, rows };
  }
  const stats = await all((from, to) => supabase.from('season_player_stats').select('name, club, goals, assists, own_goals, yellow_cards, red_cards').eq('season_id', season).order('name').order('player_id').range(from, to));
  return {
    columns: ['Player', 'Team', 'Goals', 'Assists', 'Own goals', 'Yellow cards', 'Red cards'],
    rows: stats.map((s: any) => ({ Player: s.name, Team: s.club, Goals: s.goals, Assists: s.assists, 'Own goals': s.own_goals, 'Yellow cards': s.yellow_cards, 'Red cards': s.red_cards })),
  };
}

// The report and the figures of each export, for the dictator's Exports part.
async function summary(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await dictator(request);
    const { id } = await context.params;
    if (!UUID.test(id)) throw { status: 400 };
    const { data, error } = await supabase.rpc('season_integrity_findings', { p_season: id });
    if (error) throw error;
    const findings = (data ?? []).map((f: any) => ({ ...f, ...(FINDINGS[f.code] ?? { title: f.code, explain: '' }) }));
    return Response.json({ success: true, data: { kinds: EXPORT_KINDS, findings } });
  } catch (error) {
    return handleError(error, 'season_exports');
  }
}

// `format` is csv (a download), json, or count (the rows the filters match, nothing recorded). Registrations take the
// same filters as the applicants list.
async function download(request: Request, context: { params: Promise<{ id: string; kind: string }> }) {
  try {
    const supabase = await dictator(request);
    const { id, kind } = await context.params;
    if (!UUID.test(id) || !(EXPORT_KINDS as readonly string[]).includes(kind)) throw { status: 400 };
    const params = new URL(request.url).searchParams;
    const format = params.get('format') ?? 'csv';
    if (!['csv', 'json', 'count'].includes(format)) throw { status: 400 };
    const table = await build(supabase, id, kind as Kind, params);
    if (format === 'count') return Response.json({ success: true, data: { count: table.rows.length } });
    const filters = Object.fromEntries(FILTERS.filter((f) => kind === 'registrations' && params.get(f)).map((f) => [f, params.get(f)]));
    const { error } = await supabase.rpc('record_season_export', { p_season: id, p_kind: kind, p_format: format, p_rows: table.rows.length, p_filters: filters });
    if (error) throw error;
    if (format === 'json') return Response.json({ success: true, data: { kind, season: id, generatedAt: new Date().toISOString(), filters, count: table.rows.length, ...table } });
    return new Response(toCsv(table), { headers: {
      'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${kind}.csv"`,
      'X-Row-Count': String(table.rows.length), 'Cache-Control': 'no-store', 'Access-Control-Expose-Headers': 'X-Row-Count',
    } });
  } catch (error) {
    return handleError(error, 'season_export');
  }
}

export const seasonExportSummary = { GET: summary };
export const seasonExportDownload = { GET: download };
