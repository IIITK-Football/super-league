// A season's competition, computed on read from its stages, bracket slots and matches. Nothing here writes: filling a
// slot or deciding a conflict is an explicit dictator action that calls the database with what this computes.
//
// * A league stage's table counts only its own matches (and, for the season's first stage, matches with no stage).
//   Its top N seed a later knockout stage once every one of its matches is finished.
// * A knockout slot's sides come from their sources: a seed, the winner or loser of an earlier slot, a fixed team, or
//   (no source) whoever the mapped fixture names. A tie is decided by the score, then by penalties; a level score
//   without penalties, an unplayed match or a missing one is pending.
// * Slots are read by their round and place, never by dates or insertion order, so reordering fixtures changes nothing.
import { leagueTable, type TableMatch, type TableRow, type TableTeam } from './standings';

export type Source =
  | null
  | { kind: 'seed'; stage: string; rank: number }
  | { kind: 'winner' | 'loser'; slot: string }
  | { kind: 'team'; team_id: string };

export type StageRow = { id: string; kind: 'league' | 'knockout'; name: string; sort_order: number; advance_top_n: number | null };
export type SlotRow = {
  id: string; stage_id: string; code: string; round_label: string; round_order: number; position: number;
  match_id: string | null; home_source: Source; away_source: Source; manual: boolean; decision: string | null; decided_at: string | null;
};
export type CompetitionMatch = TableMatch & {
  id: string; stage_id?: string | null; date?: string | null;
  home_penalties?: number | null; away_penalties?: number | null; result_kind?: string; has_events?: boolean; minute?: string | null;
};

export type Side = { teamId: string | null; expected: string | null; source: Source; label: string };
export type ResolvedSlot = {
  id: string; code: string; roundLabel: string; roundOrder: number; position: number; matchId: string | null;
  manual: boolean; decision: string | null; home: Side; away: Side;
  state: 'unscheduled' | 'scheduled' | 'live' | 'decided' | 'level';
  winnerId: string | null; loserId: string | null; winnerTo: string | null;
  match: SlotMatch | null;
};
export type SlotMatch = {
  id: string; status: string; date: string | null; minute: string | null; home_score: number | null; away_score: number | null;
  home_penalties: number | null; away_penalties: number | null; result_kind: string;
};
export type ResolvedStage = {
  id: string | null; kind: 'league' | 'knockout'; name: string; sortOrder: number; advanceTopN: number | null;
  complete: boolean; table?: TableRow[]; slots?: ResolvedSlot[];
};
export type Conflict = { slotId: string; code: string; matchId: string; expected: { home: string | null; away: string | null }; actual: { home: string | null; away: string | null } };
export type Proposal = { slotId: string; code: string; matchId: string | null; home: string | null; away: string | null };
export type Competition = {
  implicit: boolean; format: string; stages: ResolvedStage[]; conflicts: Conflict[]; proposals: Proposal[]; championId: string | null;
};

const finished = (m: CompetitionMatch) => m.status === 'completed' || m.status === 'forfeited';
export const hasPlay = (m: CompetitionMatch) => m.status !== 'scheduled' || (m.result_kind ?? 'played') !== 'played' || Boolean(m.has_events);

// The winner of a finished match: by score, then by penalties. A level score without penalties has none.
export function matchWinner(m: CompetitionMatch): { winner: string; loser: string } | 'level' | null {
  if (!finished(m) || !m.home_team_id || !m.away_team_id) return null;
  const home = m.home_score ?? 0;
  const away = m.away_score ?? 0;
  let by = home - away;
  if (by === 0 && m.home_penalties != null && m.away_penalties != null) by = m.home_penalties - m.away_penalties;
  if (by === 0) return 'level';
  return by > 0 ? { winner: m.home_team_id, loser: m.away_team_id } : { winner: m.away_team_id, loser: m.home_team_id };
}

const ordinal = (n: number) => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${tail}`;
};

function implicitStages(format: string): StageRow[] {
  const league: StageRow = { id: '', kind: 'league', name: 'League', sort_order: 1, advance_top_n: null };
  const knockout: StageRow = { id: '', kind: 'knockout', name: 'Knockout', sort_order: 1, advance_top_n: null };
  if (format === 'knockout') return [knockout];
  if (format === 'league_knockout') return [league, { ...knockout, sort_order: 2 }];
  return [league];
}

export function resolveCompetition(input: {
  format: string; stages: StageRow[]; slots: SlotRow[]; matches: CompetitionMatch[]; teams: TableTeam[];
}): Competition {
  const implicit = input.stages.length === 0;
  const stages = implicit ? implicitStages(input.format) : [...input.stages].sort((a, b) => a.sort_order - b.sort_order);
  const teamName = new Map(input.teams.map((t) => [t.id, t.name]));
  const byId = new Map(input.matches.map((m) => [m.id, m]));
  const byDate = [...input.matches].sort((a, b) => String(a.date ?? '~').localeCompare(String(b.date ?? '~')) || a.id.localeCompare(b.id));
  const firstId = stages[0]?.id ?? '';
  const tables = new Map<string, { rows: TableRow[]; complete: boolean; name: string }>();
  const conflicts: Conflict[] = [];
  const proposals: Proposal[] = [];
  const out: ResolvedStage[] = [];
  let championId: string | null = null;

  for (const stage of stages) {
    const base: ResolvedStage = { id: implicit ? null : stage.id, kind: stage.kind, name: stage.name, sortOrder: stage.sort_order, advanceTopN: stage.advance_top_n, complete: false };
    if (stage.kind === 'league') {
      const own = byDate.filter((m) => (implicit ? true : m.stage_id === stage.id || (!m.stage_id && stage.id === firstId)));
      const rows = leagueTable(input.teams, own);
      const complete = own.length > 0 && own.every(finished);
      tables.set(stage.id, { rows, complete, name: stage.name });
      out.push({ ...base, complete, table: rows });
      continue;
    }

    const slots = input.slots.filter((s) => !implicit && s.stage_id === stage.id)
      .sort((a, b) => a.round_order - b.round_order || a.position - b.position);
    const done = new Map<string, ResolvedSlot>();
    const feeds = new Map<string, string>();
    for (const s of slots) {
      for (const src of [s.home_source, s.away_source]) if (src?.kind === 'winner') feeds.set(src.slot, s.code);
    }
    const side = (source: Source, actual: string | null): Side => {
      let expected: string | null = null;
      let label = 'To be decided';
      if (source?.kind === 'team') { expected = source.team_id; label = teamName.get(source.team_id) ?? 'A removed team'; }
      else if (source?.kind === 'seed') {
        const table = tables.get(source.stage);
        label = `${ordinal(source.rank)} in ${table?.name ?? 'the league'}`;
        if (table?.complete) expected = table.rows[source.rank - 1]?.teamId ?? null;
      } else if (source?.kind === 'winner' || source?.kind === 'loser') {
        const from = done.get(source.slot);
        label = `${source.kind === 'winner' ? 'Winner' : 'Loser'} of ${source.slot}`;
        expected = (source.kind === 'winner' ? from?.winnerId : from?.loserId) ?? null;
      }
      return { teamId: actual ?? expected, expected, source, label };
    };

    const resolved: ResolvedSlot[] = [];
    for (const s of slots) {
      const match = s.match_id ? byId.get(s.match_id) ?? null : null;
      const home = side(s.home_source, match?.home_team_id ?? null);
      const away = side(s.away_source, match?.away_team_id ?? null);
      const result = match ? matchWinner(match) : null;
      const state: ResolvedSlot['state'] = !match ? 'unscheduled' : result === 'level' ? 'level'
        : result ? 'decided' : match.status === 'live' ? 'live' : finished(match) ? 'level' : 'scheduled';
      const r: ResolvedSlot = {
        id: s.id, code: s.code, roundLabel: s.round_label, roundOrder: s.round_order, position: s.position, matchId: s.match_id,
        manual: s.manual, decision: s.decision, home, away, state,
        winnerId: result && result !== 'level' ? result.winner : null,
        loserId: result && result !== 'level' ? result.loser : null,
        winnerTo: feeds.get(s.code) ?? null,
        match: match ? {
          id: match.id, status: match.status, date: match.date ?? null, minute: match.minute ?? null,
          home_score: match.home_score, away_score: match.away_score, home_penalties: match.home_penalties ?? null,
          away_penalties: match.away_penalties ?? null, result_kind: match.result_kind ?? 'played',
        } : null,
      };
      done.set(s.code, r);
      resolved.push(r);

      // What advancement expects here, compared with the fixture as a pair (home and away may be either way round).
      if (s.manual || (home.expected === null && away.expected === null)) continue;
      if (!match && (home.expected === null || away.expected === null)) continue;
      const actual = [match?.home_team_id ?? null, match?.away_team_id ?? null];
      const wanted = [home.expected, away.expected].filter((t): t is string => t !== null);
      const fits = wanted.every((t) => actual.includes(t));
      if (fits) continue;
      if (match && hasPlay(match)) {
        conflicts.push({ slotId: s.id, code: s.code, matchId: match.id,
          expected: { home: home.expected, away: away.expected }, actual: { home: actual[0], away: actual[1] } });
      } else {
        proposals.push({ slotId: s.id, code: s.code, matchId: match?.id ?? null,
          home: home.expected ?? (match?.home_team_id ?? null), away: away.expected ?? (match?.away_team_id ?? null) });
      }
    }
    const complete = resolved.length > 0 && resolved.every((r) => r.state === 'decided');
    out.push({ ...base, complete, slots: resolved });

    // The champion: the last stage's final, the latest-round slot that feeds nothing and is not a play-off of losers.
    if (stage === stages[stages.length - 1] && resolved.length) {
      const last = Math.max(...resolved.map((r) => r.roundOrder));
      const ends = resolved.filter((r) => r.roundOrder === last && !feeds.has(r.code));
      const final = ends.find((r) => r.home.source?.kind !== 'loser' && r.away.source?.kind !== 'loser') ?? ends[0];
      championId = final?.winnerId ?? null;
    }
  }

  return { implicit, format: input.format, stages: out, conflicts, proposals, championId };
}

// The table the season's pages show: its first league stage's; null when the season has no league stage.
export function seasonTable(competition: Competition): TableRow[] | null {
  return competition.stages.find((s) => s.kind === 'league')?.table ?? null;
}
