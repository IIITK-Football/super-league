// Reads what a season's competition is computed from, in one round (D-04): its teams, stages, slots and matches.
// The caller's client decides what is visible (row level security), so a visitor sees only public seasons.
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveCompetition, type Competition, type CompetitionMatch, type SlotRow, type StageRow } from './competition';
import type { TableTeam } from './standings';

// The match clock's fields (20261231000003): every screen computes the ticking time from these and the server's time.
export const CLOCK_FIELDS = 'period, half_minutes, extra_half_minutes, added_minutes, period_started_at, period_elapsed_seconds';
export const MATCH_FIELDS = `id, home_team_id, away_team_id, home_score, away_score, home_penalties, away_penalties, status, minute, date, stage_id, result_kind, ${CLOCK_FIELDS}`;

export type SeasonCompetition = {
  competition: Competition;
  teams: TableTeam[];
  stages: StageRow[];
  slots: SlotRow[];
  matches: (CompetitionMatch & Record<string, unknown>)[];
};

const one = <T>(value: T | T[]): T => (Array.isArray(value) ? value[0] : value);

export async function loadCompetition(
  supabase: SupabaseClient,
  season: { id: string; format: string },
  options: { matchFields?: string; events?: boolean } = {},
): Promise<SeasonCompetition> {
  const fields = `${options.matchFields ?? MATCH_FIELDS}${options.events ? ', events:match_events(count)' : ''}`;
  const [entries, stages, slots, matches, groups, overrides] = await Promise.all([
    supabase.from('team_entries').select('team:teams(id, name, short_name, logo_url)').eq('season_id', season.id),
    supabase.from('competition_stages').select('id, kind, name, sort_order, advance_top_n, rules, best_placed').eq('season_id', season.id).order('sort_order'),
    supabase.from('bracket_slots')
      .select('id, stage_id, code, round_label, round_order, position, match_id, home_source, away_source, manual, decision, decided_at, stage:competition_stages!inner(season_id)')
      .eq('stage.season_id', season.id),
    // Date order: a league table's form follows it. Brackets never use it.
    supabase.from('matches').select(fields).eq('season_id', season.id).order('date', { ascending: true }).order('id'),
    supabase.from('competition_groups').select('id, stage_id, code, name, sort_order, entries:group_entries(team_id), stage:competition_stages!inner(season_id)')
      .eq('stage.season_id', season.id).order('sort_order'),
    supabase.from('stage_rank_overrides').select('*, stage:competition_stages!inner(season_id)').eq('stage.season_id', season.id),
  ]);
  for (const res of [entries, stages, slots, matches, groups, overrides]) if (res.error) throw res.error;
  const teams = ((entries.data ?? []) as { team: TableTeam | TableTeam[] }[]).map((e) => one(e.team)).filter(Boolean);
  const matchRows = ((matches.data ?? []) as unknown as (CompetitionMatch & { events?: { count: number }[] })[]).map((m) => {
    const { events, ...rest } = m;
    return options.events ? { ...rest, has_events: (events?.[0]?.count ?? 0) > 0 } : rest;
  });
  const slotRows = ((slots.data ?? []) as (SlotRow & { stage?: unknown })[]).map(({ stage: _stage, ...slot }) => slot as SlotRow);
  const groupRows = (groups.data ?? []) as unknown as { id: string; stage_id: string; code: string; name: string; sort_order: number; entries: { team_id: string }[] }[];
  const overrideRows = (overrides.data ?? []) as unknown as { stage_id: string; scope: string; team_ids: string[]; enabled?: boolean; reason: string | null }[];
  const stageRows = ((stages.data ?? []) as StageRow[]).map((stage) => stage.kind !== 'groups' ? { ...stage, rules: undefined, best_placed: undefined } : {
    ...stage,
    groups: groupRows.filter((g) => g.stage_id === stage.id).map((g) => ({ id: g.id, code: g.code, name: g.name, sort_order: g.sort_order, team_ids: g.entries.map((e) => e.team_id) })),
    overrides: Object.fromEntries(overrideRows.filter((o) => o.stage_id === stage.id && o.enabled !== false).map((o) => [o.scope, o.team_ids])),
    overrideSettings: Object.fromEntries(overrideRows.filter((o) => o.stage_id === stage.id).map((o) =>
      [o.scope, { enabled: o.enabled !== false, teamIds: o.team_ids, reason: o.reason }])),
  });
  const competition = resolveCompetition({ format: season.format, stages: stageRows, slots: slotRows, matches: matchRows, teams });
  return { competition, teams, stages: stageRows, slots: slotRows, matches: matchRows };
}
