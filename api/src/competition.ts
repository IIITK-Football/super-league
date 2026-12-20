// Stages and brackets of a season, for the dictator. Every route checks the caller is a dictator and works with the
// caller's own client, so the database functions check again and the audit records the person. Advancement is
// computed here on read (lib/competition); filling slots and deciding conflicts send the database what it computed.
import { handleError } from './lib/errorHandler';
import { requestClient } from './lib/supabase/clients';
import { loadCompetition, type SeasonCompetition } from './lib/competitionData';
import { buildBracket, poolQualifiers, type BracketStyle } from './lib/bracketTemplates';
import type { Source } from './lib/competition';

type Params = { id: string; stage?: string; slot?: string; match?: string };
type RouteContext = { params: Promise<Params> };
type Client = ReturnType<typeof requestClient>;
type Run = (ctx: { supabase: Client; season: { id: string; format: string; name: string }; body: Record<string, unknown>; params: Params }) => Promise<unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalid = (message: string) => ({ code: '22023', message });

function dictatorRoute(name: string, run: Run) {
  return async (request: Request, context: RouteContext) => {
    try {
      if (!request.headers.get('authorization')) throw { status: 401 };
      const supabase = requestClient(request);
      const params = await context.params;
      if ([params.id, params.stage, params.slot, params.match].some((value) => value !== undefined && !UUID.test(value))) throw { status: 400 };
      const [{ data: { user } }, { data: allowed, error: roleError }, season] = await Promise.all([
        supabase.auth.getUser(),
        supabase.rpc('is_dictator'),
        supabase.from('seasons').select('id, format, name').eq('id', params.id).maybeSingle(),
      ]);
      if (!user) throw { status: 401 };
      if (roleError) throw roleError;
      if (!allowed) throw { status: 403, message: 'Only a dictator can manage stages and brackets.' };
      if (season.error) throw season.error;
      if (!season.data) throw { status: 404, message: 'Season not found.' };
      const body = request.method === 'GET' ? {} : ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
      if (typeof body !== 'object' || Array.isArray(body)) throw { status: 400 };
      return Response.json({ success: true, data: await run({ supabase, season: season.data, body, params }) });
    } catch (error) {
      return handleError(error, name);
    }
  };
}

const load = (supabase: Client, season: { id: string; format: string }) => loadCompetition(supabase, season, {
  matchFields: 'id, home_team_id, away_team_id, home_score, away_score, home_penalties, away_penalties, status, minute, date, venue, stage_id, result_kind, period, half_minutes, extra_half_minutes, added_minutes, period_started_at, period_elapsed_seconds',
  events: true,
});

// Everything the page shows: the computed competition with conflicts and proposed fills, the stages and slots as
// stored, the season's matches (to map) and teams.
const view = ({ competition, teams, stages, slots, matches }: SeasonCompetition) => ({ competition, teams, stages, slots, matches });

const workspace = dictatorRoute('competition_workspace', async ({ supabase, season }) => view(await load(supabase, season)));

const saveStages = dictatorRoute('save_competition_stages', async ({ supabase, season, body }) => {
  if (!Array.isArray(body.stages)) throw invalid('Send the stages as a list.');
  const { error } = await supabase.rpc('save_competition_stages', { p_season: season.id, p_stages: body.stages });
  if (error) throw error;
  const { data } = await supabase.from('seasons').select('id, format, name').eq('id', season.id).single();
  return view(await load(supabase, data ?? season));
});

const saveSlots = dictatorRoute('save_bracket_slots', async ({ supabase, season, body, params }) => {
  if (!Array.isArray(body.slots)) throw invalid('Send the slots as a list.');
  const { data: stage, error: stageError } = await supabase.from('competition_stages').select('id')
    .eq('id', params.stage!).eq('season_id', season.id).maybeSingle();
  if (stageError) throw stageError;
  if (!stage) throw { status: 404, message: 'Stage not found in this season.' };
  const { error } = await supabase.rpc('save_bracket_slots', { p_stage: stage.id, p_slots: body.slots });
  if (error) throw error;
  return view(await load(supabase, season));
});

// The slot must be one of this season's.
async function seasonSlot(supabase: Client, season: { id: string; format: string }, slot: string) {
  const data = await load(supabase, season);
  if (!data.slots.some((s) => s.id === slot)) throw { status: 404, message: 'Slot not found in this season.' };
  return data;
}

// Map a match to the slot (or clear it with null). Remapping keeps the slot's code and place.
const mapSlot = dictatorRoute('map_bracket_slot', async ({ supabase, season, body, params }) => {
  const match = body.match_id ?? null;
  if (match !== null && (typeof match !== 'string' || !UUID.test(match))) throw invalid('Choose a match, or none.');
  await seasonSlot(supabase, season, params.slot!);
  const { error } = await supabase.rpc('map_bracket_slot', { p_slot: params.slot, p_match: match });
  if (error) throw error;
  return view(await load(supabase, season));
});

const assignStage = dictatorRoute('assign_match_stage', async ({ supabase, season, body, params }) => {
  const stage = body.stage_id;
  if (stage !== null && (typeof stage !== 'string' || !UUID.test(stage))) throw invalid('Choose a stage, or the default.');
  const { data: match, error: matchError } = await supabase.from('matches').select('id')
    .eq('id', params.match!).eq('season_id', season.id).maybeSingle();
  if (matchError) throw matchError;
  if (!match) throw { status: 404, message: 'Match not found in this season.' };
  const { error } = await supabase.rpc('set_match_stage', { p_match: match.id, p_stage: stage });
  if (error) throw error;
  return view(await load(supabase, season));
});

// Fill every slot advancement can fill (or one, with slot_id): the teams are computed here from the stored results.
const fill = dictatorRoute('fill_bracket_slots', async ({ supabase, season, body }) => {
  const only = body.slot_id ?? null;
  if (only !== null && (typeof only !== 'string' || !UUID.test(only))) throw invalid('Choose a slot.');
  const { competition } = await load(supabase, season);
  const todo = competition.proposals.filter((p) => !only || p.slotId === only);
  if (only && !todo.length) throw { code: '23514', message: 'Nothing to fill in this slot: its teams are not known yet, or already set.' };
  // One at a time, in round order, so a later slot sees an earlier one's fixture.
  for (const p of todo) {
    const { error } = await supabase.rpc('fill_bracket_slot', { p_slot: p.slotId, p_home: p.home, p_away: p.away });
    if (error) throw error;
  }
  return { filled: todo.map((p) => p.code), ...view(await load(supabase, season)) };
});

// A played tie whose teams are not the expected ones: keep it (pinned), or replace it with a fixture for the expected
// teams (the played match keeps its result and history).
const decide = dictatorRoute('decide_bracket_conflict', async ({ supabase, season, body, params }) => {
  if (body.decision !== 'keep' && body.decision !== 'replace') throw invalid('Choose keep or replace.');
  const { competition } = await seasonSlot(supabase, season, params.slot!);
  const conflict = competition.conflicts.find((c) => c.slotId === params.slot);
  if (!conflict) throw { code: '23514', message: 'This slot has no conflict to decide.' };
  const { data, error } = await supabase.rpc('decide_bracket_conflict', {
    p_slot: conflict.slotId, p_decision: body.decision, p_home: conflict.expected.home, p_away: conflict.expected.away,
  });
  if (error) throw error;
  return { match_id: data, ...view(await load(supabase, season)) };
});

// A pools stage of this season.
async function poolsStage(supabase: Client, season: { id: string; format: string }, stage: string) {
  const data = await load(supabase, season);
  const found = data.stages.find((s) => s.id === stage && s.kind === 'groups');
  if (!found) throw { status: 404, message: 'Pools stage not found in this season.' };
  return { data, stage: found };
}

// The pools of a stage: [{code, name, team_ids}].
const saveGroups = dictatorRoute('save_stage_groups', async ({ supabase, season, body, params }) => {
  if (!Array.isArray(body.groups)) throw invalid('Send the pools as a list.');
  await poolsStage(supabase, season, params.stage!);
  const { error } = await supabase.rpc('save_stage_groups', { p_stage: params.stage, p_groups: body.groups });
  if (error) throw error;
  return view(await load(supabase, season));
});

// A hand order for one pool (scope = its code) or the best-placed table (scope = best); an empty list clears it.
const saveOverrides = dictatorRoute('save_stage_overrides', async ({ supabase, season, body, params }) => {
  const scope = body.scope;
  if (typeof scope !== 'string') throw invalid('Name a pool, or best.');
  if (body.mode !== undefined && body.mode !== 'automatic' && body.mode !== 'manual') throw invalid('Choose Automatic or Hand order.');
  const teams = body.team_ids ?? [];
  if (!Array.isArray(teams) || teams.some((id) => typeof id !== 'string' || !UUID.test(id))) throw invalid('Send the teams in order.');
  if (body.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') throw invalid('The reason is text.');
  await poolsStage(supabase, season, params.stage!);
  if (body.mode === 'manual' && teams.length === 0) throw invalid('Send the teams in order.');
  const args = { p_stage: params.stage, p_scope: scope };
  const { error } = body.mode === 'automatic'
    ? await supabase.rpc('pause_stage_override', args)
    : await supabase.rpc('save_stage_overrides', { ...args, p_team_ids: teams, p_reason: body.reason ?? null });
  if (error) throw error;
  return view(await load(supabase, season));
});

const makeFixtures = dictatorRoute('generate_group_fixtures', async ({ supabase, season, body, params }) => {
  const legs = body.legs === undefined ? 1 : body.legs;
  if (legs !== 1 && legs !== 2) throw invalid('Play each pairing once or twice.');
  await poolsStage(supabase, season, params.stage!);
  const { data, error } = await supabase.rpc('generate_group_fixtures', { p_stage: params.stage, p_legs: legs });
  if (error) throw error;
  return { created: data as number, ...view(await load(supabase, season)) };
});

// Builds a knockout stage's slots from a style: fixed pairings, seeded entrants, or a draw. The entrants default to what the
// season's pools stage sends on. Existing slots are replaced only when asked.
const buildSlots = dictatorRoute('build_bracket', async ({ supabase, season, body, params }) => {
  const style = body.style;
  if (style !== 'fixed' && style !== 'seeded' && style !== 'draw') throw invalid('Choose fixed, seeded or draw.');
  const data = await load(supabase, season);
  const stage = data.stages.find((s) => s.id === params.stage && s.kind === 'knockout');
  if (!stage) throw { status: 404, message: 'Knockout stage not found in this season.' };
  if (data.slots.some((s) => s.stage_id === stage.id) && body.replace !== true) {
    throw { code: '23514', message: 'This stage already has slots. Replace them to build again.' };
  }
  const source = (value: unknown): Source => (typeof value === 'object' && value !== null ? value as Source : null);
  let entrants: Source[] | undefined;
  if (style !== 'fixed') {
    if (Array.isArray(body.entrants)) entrants = body.entrants.map(source);
    else {
      const pools = data.stages.filter((s) => s.kind === 'groups' && s.sort_order < stage.sort_order).at(-1);
      if (!pools) throw invalid('Give the entrants, or add a pools stage before this one.');
      entrants = poolQualifiers({ id: pools.id, groups: pools.groups, rules: pools.rules as { advance_per_group?: number } | null, best_placed: pools.best_placed });
    }
  }
  const pairs = style === 'fixed' && Array.isArray(body.pairs)
    ? body.pairs.map((pair) => (Array.isArray(pair) && pair.length === 2 ? [source(pair[0]), source(pair[1])] as [Source, Source] : null))
    : undefined;
  if (style === 'fixed' && (!pairs || pairs.some((p) => p === null))) throw invalid('Send the first-round pairings as pairs of sides.');
  let slots;
  try {
    slots = buildBracket({ style: style as BracketStyle, entrants, pairs: pairs as [Source, Source][] | undefined, thirdPlace: body.third_place === true });
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : 'The bracket could not be built.');
  }
  const { error } = await supabase.rpc('save_bracket_slots', { p_stage: stage.id, p_slots: slots });
  if (error) throw error;
  return view(await load(supabase, season));
});

export const competitionGroups = { PUT: saveGroups };
export const competitionOverrides = { PUT: saveOverrides };
export const competitionFixtures = { POST: makeFixtures };
export const competitionBuild = { POST: buildSlots };
export const competitionWorkspace = { GET: workspace };
export const competitionStages = { PUT: saveStages };
export const competitionSlots = { PUT: saveSlots };
export const competitionSlotMatch = { PUT: mapSlot };
export const competitionMatchStage = { PUT: assignStage };
export const competitionFill = { POST: fill };
export const competitionDecision = { POST: decide };
