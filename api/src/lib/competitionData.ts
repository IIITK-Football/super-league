// Reads what a season's competition is computed from, in one round (D-04): its teams, stages, slots and matches.
// The caller's client decides what is visible (row level security), so a visitor sees only public seasons.
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveCompetition, type Competition, type CompetitionMatch, type SlotRow, type StageRow } from './competition';
import type { TableTeam } from './standings';

export const MATCH_FIELDS = 'id, home_team_id, away_team_id, home_score, away_score, home_penalties, away_penalties, status, minute, date, stage_id, result_kind';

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
  const [entries, stages, slots, matches] = await Promise.all([
    supabase.from('team_entries').select('team:teams(id, name, short_name, logo_url)').eq('season_id', season.id),
    supabase.from('competition_stages').select('id, kind, name, sort_order, advance_top_n').eq('season_id', season.id).order('sort_order'),
    supabase.from('bracket_slots')
      .select('id, stage_id, code, round_label, round_order, position, match_id, home_source, away_source, manual, decision, decided_at, stage:competition_stages!inner(season_id)')
      .eq('stage.season_id', season.id),
    // Date order: a league table's form follows it. Brackets never use it.
    supabase.from('matches').select(fields).eq('season_id', season.id).order('date', { ascending: true }).order('id'),
  ]);
  for (const res of [entries, stages, slots, matches]) if (res.error) throw res.error;
  const teams = ((entries.data ?? []) as { team: TableTeam | TableTeam[] }[]).map((e) => one(e.team)).filter(Boolean);
  const matchRows = ((matches.data ?? []) as unknown as (CompetitionMatch & { events?: { count: number }[] })[]).map((m) => {
    const { events, ...rest } = m;
    return options.events ? { ...rest, has_events: (events?.[0]?.count ?? 0) > 0 } : rest;
  });
  const slotRows = ((slots.data ?? []) as (SlotRow & { stage?: unknown })[]).map(({ stage: _stage, ...slot }) => slot as SlotRow);
  const stageRows = (stages.data ?? []) as StageRow[];
  const competition = resolveCompetition({ format: season.format, stages: stageRows, slots: slotRows, matches: matchRows, teams });
  return { competition, teams, stages: stageRows, slots: slotRows, matches: matchRows };
}
