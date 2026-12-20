// A season's competition, computed on read from its stages, bracket slots and matches. Nothing here writes: filling a
// slot or deciding a conflict is an explicit dictator action that calls the database with what this computes.
//
// * A league stage's table counts only its own matches (and, for the season's first stage, matches with no stage).
//   Its top N seed a later knockout stage once every one of its matches is finished.
// * A knockout slot's sides come from their sources: a seed, the winner or loser of an earlier slot, a fixed team, or
//   (no source) whoever the mapped fixture names. A tie is decided by the score, then by penalties; a level score
//   without penalties, an unplayed match or a missing one is pending.
// * Slots are read by their round and place, never by dates or insertion order, so reordering fixtures changes nothing.
import { leagueTable, resultMargin, type TableMatch, type TableRow, type TableTeam } from './standings';
import { bestPlaced, normalizeRules, poolTable, type BestConfig, type BestRow, type PoolRow, type PoolRules } from './pools';

export type Source =
  | null
  | { kind: 'seed'; stage: string; rank: number }
  | { kind: 'group'; stage: string; group: string; rank: number }
  | { kind: 'best'; stage: string; rank: number; place: number }
  | { kind: 'winner' | 'loser'; slot: string }
  | { kind: 'team'; team_id: string };

export type GroupRow = { id: string; code: string; name: string; sort_order: number; team_ids: string[] };
// A pools stage carries its pools, its rules, the best-placed setting and the dictator's hand orders (by pool code, and 'best').
export type StageRow = {
  id: string; kind: 'league' | 'knockout' | 'groups'; name: string; sort_order: number; advance_top_n: number | null;
  rules?: unknown; groups?: GroupRow[]; best_placed?: BestConfig | null; overrides?: Record<string, string[]>;
  overrideSettings?: Record<string, { enabled: boolean; teamIds: string[]; reason: string | null }>;
};
export type SlotRow = {
  id: string; stage_id: string; code: string; round_label: string; round_order: number; position: number;
  match_id: string | null; home_source: Source; away_source: Source; manual: boolean; decision: string | null; decided_at: string | null;
};
export type CompetitionMatch = TableMatch & {
  id: string; stage_id?: string | null; date?: string | null;
  result_kind?: string; has_events?: boolean; minute?: string | null;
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
export type ResolvedGroup = { id: string; code: string; name: string; complete: boolean; table: PoolRow[] };
export type ResolvedBest = { rank: number; count: number; complete: boolean; needsLots: boolean; rows: BestRow[] };
export type ResolvedStage = {
  id: string | null; kind: 'league' | 'knockout' | 'groups'; name: string; sortOrder: number; advanceTopN: number | null;
  complete: boolean; table?: TableRow[]; slots?: ResolvedSlot[];
  groups?: ResolvedGroup[]; best?: ResolvedBest | null; rules?: PoolRules;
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
  const by = resultMargin(m);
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
  const pools = new Map<string, { groups: Map<string, ResolvedGroup>; complete: boolean; best: (rank: number) => ResolvedBest | null }>();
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

    if (stage.kind === 'groups') {
      const rules = normalizeRules(stage.rules);
      const own = byDate.filter((m) => m.stage_id === stage.id || (!m.stage_id && stage.id === firstId));
      const inputs = [...(stage.groups ?? [])].sort((a, b) => a.sort_order - b.sort_order).map((g) => {
        const members = new Set(g.team_ids);
        return { group: g, teams: input.teams.filter((t) => members.has(t.id)),
          matches: own.filter((m) => members.has(m.home_team_id ?? '') && members.has(m.away_team_id ?? '')) };
      });
      const resolvedGroups = inputs.map(({ group, teams, matches }): ResolvedGroup => ({
        id: group.id, code: group.code, name: group.name, table: poolTable(teams, matches, rules, stage.overrides?.[group.code]),
        complete: matches.length > 0 && matches.every(finished),
      }));
      const allComplete = resolvedGroups.length > 0 && resolvedGroups.every((g) => g.complete);
      const asked = new Map<number, number>(); // best-placed rank -> the most places asked of it by any slot
      for (const s of input.slots) for (const src of [s.home_source, s.away_source]) {
        if (src?.kind === 'best' && src.stage === stage.id) asked.set(src.rank, Math.max(asked.get(src.rank) ?? 0, src.place));
      }
      if (stage.best_placed) asked.set(stage.best_placed.rank, Math.max(asked.get(stage.best_placed.rank) ?? 0, stage.best_placed.count));
      const bestCache = new Map<number, ResolvedBest | null>();
      const bestFor = (rank: number): ResolvedBest | null => {
        if (!bestCache.has(rank)) {
          const count = stage.best_placed?.rank === rank ? stage.best_placed.count : asked.get(rank) ?? 0;
          const result = count > 0 ? bestPlaced(inputs.map(({ group, teams, matches }) => ({ code: group.code, teams, matches, override: stage.overrides?.[group.code] })),
            rules, { rank, count }, stage.overrides?.best) : null;
          const eligible = resolvedGroups.filter((group) => group.table.length >= rank);
          const complete = eligible.length > 0 && eligible.every((group) => group.complete);
          bestCache.set(rank, result ? { rank, count, complete, needsLots: result.needsLots, rows: result.rows } : null);
        }
        return bestCache.get(rank) ?? null;
      };
      pools.set(stage.id, { groups: new Map(resolvedGroups.map((g) => [g.code, g])), complete: allComplete, best: bestFor });
      const shown = stage.best_placed?.rank ?? [...asked.keys()].sort((a, b) => a - b)[0];
      out.push({ ...base, complete: allComplete, groups: resolvedGroups, best: shown ? bestFor(shown) : null, rules });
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
      } else if (source?.kind === 'group') {
        const group = pools.get(source.stage)?.groups.get(source.group);
        label = `${ordinal(source.rank)} in ${group?.name ?? `Pool ${source.group}`}`;
        const row = group?.complete ? group.table[source.rank - 1] : null;
        if (row && !row.needsLots) expected = row.teamId;
      } else if (source?.kind === 'best') {
        const info = pools.get(source.stage);
        label = `${source.place === 1 ? 'Best' : `${ordinal(source.place)} best`} ${ordinal(source.rank)}-placed team`;
        const best = info?.best(source.rank);
        const row = best?.complete ? best.rows[source.place - 1] : null;
        if (row && !row.seedPending) expected = row.teamId;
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
