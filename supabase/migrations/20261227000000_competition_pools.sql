-- Pools (groups) as a stage kind. A pools stage splits the season's teams into pools that each play a round robin, ranked by an
-- ordered tie-break list; a later knockout stage names where its sides come from: the Nth team of a pool, or the best Nth-placed
-- team across every pool (for example the two best runners-up). The dictator can order any pool, or the best-placed table, by
-- hand. Tables and advancement are computed on read in the Worker (api/src/lib/pools.ts); this migration holds the data, the
-- checks and the dictator's writers. Forward-only.

ALTER TABLE public.competition_stages DROP CONSTRAINT competition_stages_kind_check;
ALTER TABLE public.competition_stages ADD CONSTRAINT competition_stages_kind_check CHECK (kind IN ('league', 'knockout', 'groups'));
ALTER TABLE public.competition_stages ADD COLUMN rules jsonb;
ALTER TABLE public.competition_stages ADD COLUMN best_placed jsonb;
ALTER TABLE public.competition_stages ADD CONSTRAINT competition_stages_rules_for_pools CHECK ((rules IS NULL AND best_placed IS NULL) OR kind = 'groups');
COMMENT ON COLUMN public.competition_stages.rules IS 'A pools stage: tiebreakers (ordered), points, advance_per_group, uneven (see pool_rules_problem).';
COMMENT ON COLUMN public.competition_stages.best_placed IS 'A pools stage: {rank, count}, for example the 2nd-placed teams and how many of them go on.';

CREATE TABLE public.competition_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id uuid NOT NULL REFERENCES public.competition_stages(id) ON DELETE CASCADE,
  code text NOT NULL CONSTRAINT competition_groups_code_check CHECK (code ~ '^[A-Z][A-Z0-9]?$'),
  name text NOT NULL CONSTRAINT competition_groups_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  sort_order smallint NOT NULL CONSTRAINT competition_groups_sort_order_check CHECK (sort_order BETWEEN 1 AND 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT competition_groups_stage_code UNIQUE (stage_id, code),
  CONSTRAINT competition_groups_id_stage UNIQUE (id, stage_id)
);
CREATE TABLE public.group_entries (
  group_id uuid NOT NULL,
  stage_id uuid NOT NULL,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, team_id),
  CONSTRAINT group_entries_one_pool_per_stage UNIQUE (stage_id, team_id),
  CONSTRAINT group_entries_group_in_stage FOREIGN KEY (group_id, stage_id) REFERENCES public.competition_groups (id, stage_id) ON DELETE CASCADE
);
-- The dictator's hand order of one pool (scope = its code) or of the best-placed table (scope = 'best'): settles lots, or overrides.
CREATE TABLE public.stage_rank_overrides (
  stage_id uuid NOT NULL REFERENCES public.competition_stages(id) ON DELETE CASCADE,
  scope text NOT NULL CONSTRAINT stage_rank_overrides_scope_check CHECK (scope ~ '^([A-Z][A-Z0-9]?|best)$'),
  team_ids uuid[] NOT NULL CONSTRAINT stage_rank_overrides_team_ids_check CHECK (cardinality(team_ids) BETWEEN 1 AND 64),
  reason text CONSTRAINT stage_rank_overrides_reason_check CHECK (reason IS NULL OR char_length(reason) <= 200),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (stage_id, scope)
);

-- A match of a pools stage is between two teams of the same pool.
CREATE FUNCTION public.matches_pool_membership()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NEW.stage_id IS NULL OR NEW.home_team_id IS NULL OR NEW.away_team_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.competition_stages WHERE id = NEW.stage_id AND kind = 'groups') THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.group_entries h JOIN public.group_entries a ON a.group_id = h.group_id AND a.stage_id = h.stage_id
    WHERE h.stage_id = NEW.stage_id AND h.team_id = NEW.home_team_id AND a.team_id = NEW.away_team_id) THEN
    RAISE EXCEPTION 'A pool match is between two teams of the same pool' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER matches_pool_membership BEFORE INSERT OR UPDATE OF stage_id, home_team_id, away_team_id ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.matches_pool_membership();

-- What a pools stage's rules may hold.
CREATE FUNCTION public.pool_rules_problem(p_rules jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE
  v_item jsonb;
BEGIN
  IF p_rules IS NULL OR jsonb_typeof(p_rules) = 'null' THEN RETURN NULL; END IF;
  IF jsonb_typeof(p_rules) <> 'object' OR p_rules - ARRAY['tiebreakers', 'points', 'advance_per_group', 'uneven'] <> '{}'::jsonb THEN
    RETURN 'Pool rules are tiebreakers, points, advance_per_group and uneven';
  END IF;
  IF p_rules ? 'tiebreakers' THEN
    IF jsonb_typeof(p_rules->'tiebreakers') <> 'array' OR jsonb_array_length(p_rules->'tiebreakers') NOT BETWEEN 1 AND 8 THEN
      RETURN 'Tie-breakers are a list of up to eight';
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_rules->'tiebreakers') LOOP
      IF jsonb_typeof(v_item) <> 'string' OR (v_item #>> '{}') NOT IN ('points', 'goal_diff', 'goals_for', 'wins', 'h2h_points', 'h2h_goal_diff', 'h2h_goals_for', 'lots') THEN
        RETURN 'Unknown tie-breaker';
      END IF;
    END LOOP;
    IF (SELECT count(DISTINCT v) FROM jsonb_array_elements_text(p_rules->'tiebreakers') v) <> jsonb_array_length(p_rules->'tiebreakers') THEN
      RETURN 'A tie-breaker appears once';
    END IF;
  END IF;
  IF p_rules ? 'points' AND (jsonb_typeof(p_rules->'points') <> 'object' OR (p_rules->'points') - ARRAY['win', 'draw', 'loss'] <> '{}'::jsonb
     OR EXISTS (SELECT 1 FROM jsonb_each(p_rules->'points') e WHERE jsonb_typeof(e.value) <> 'number' OR (e.value #>> '{}')::numeric NOT BETWEEN -10 AND 10)) THEN
    RETURN 'Points are win, draw and loss, each from -10 to 10';
  END IF;
  IF p_rules ? 'advance_per_group' AND (jsonb_typeof(p_rules->'advance_per_group') <> 'number'
     OR (p_rules->>'advance_per_group')::numeric NOT BETWEEN 1 AND 16) THEN
    RETURN 'advance_per_group is from 1 to 16';
  END IF;
  IF p_rules ? 'uneven' AND coalesce(p_rules->>'uneven', '') NOT IN ('discard_vs_last', 'per_game') THEN
    RETURN 'uneven is discard_vs_last or per_game';
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.bracket_source_problem(p_source jsonb, p_stage uuid, p_round integer, p_codes jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_stage record;
  v_from record;
  v_rank numeric;
BEGIN
  IF p_source IS NULL OR jsonb_typeof(p_source) = 'null' THEN RETURN NULL; END IF;
  IF jsonb_typeof(p_source) <> 'object' THEN RETURN 'A source is an object'; END IF;
  SELECT id, season_id, sort_order INTO v_stage FROM public.competition_stages WHERE id = p_stage;
  CASE p_source->>'kind'
    WHEN 'seed' THEN
      IF p_source - ARRAY['kind', 'stage', 'rank'] <> '{}'::jsonb OR jsonb_typeof(p_source->'rank') <> 'number'
         OR (p_source->>'stage') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN 'A seed names a stage and a rank';
      END IF;
      v_rank := (p_source->>'rank')::numeric;
      SELECT id, kind, sort_order, advance_top_n INTO v_from FROM public.competition_stages
        WHERE id = (p_source->>'stage')::uuid AND season_id = v_stage.season_id;
      IF NOT FOUND OR v_from.kind <> 'league' OR v_from.sort_order >= v_stage.sort_order THEN
        RETURN 'A seed comes from an earlier league stage of the same season';
      END IF;
      IF v_rank < 1 OR v_rank <> trunc(v_rank) OR v_rank > coalesce(v_from.advance_top_n, 64) THEN
        RETURN format('A seed rank is from 1 to %s', coalesce(v_from.advance_top_n, 64));
      END IF;
    WHEN 'group' THEN
      IF p_source - ARRAY['kind', 'stage', 'group', 'rank'] <> '{}'::jsonb OR jsonb_typeof(p_source->'rank') <> 'number'
         OR jsonb_typeof(p_source->'group') <> 'string'
         OR (p_source->>'stage') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN 'A pool place names a pools stage, a pool and a rank';
      END IF;
      SELECT id, kind, sort_order INTO v_from FROM public.competition_stages
        WHERE id = (p_source->>'stage')::uuid AND season_id = v_stage.season_id;
      IF NOT FOUND OR v_from.kind <> 'groups' OR v_from.sort_order >= v_stage.sort_order THEN
        RETURN 'A pool place comes from an earlier pools stage of the same season';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.competition_groups WHERE stage_id = v_from.id AND code = p_source->>'group') THEN
        RETURN format('There is no pool %s in that stage', p_source->>'group');
      END IF;
      v_rank := (p_source->>'rank')::numeric;
      IF v_rank < 1 OR v_rank <> trunc(v_rank) OR v_rank > 64 THEN RETURN 'A pool rank is from 1 to 64'; END IF;
    WHEN 'best' THEN
      IF p_source - ARRAY['kind', 'stage', 'rank', 'place'] <> '{}'::jsonb OR jsonb_typeof(p_source->'rank') <> 'number'
         OR jsonb_typeof(p_source->'place') <> 'number'
         OR (p_source->>'stage') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN 'A best-placed side names a pools stage, a rank and a place';
      END IF;
      SELECT id, kind, sort_order INTO v_from FROM public.competition_stages
        WHERE id = (p_source->>'stage')::uuid AND season_id = v_stage.season_id;
      IF NOT FOUND OR v_from.kind <> 'groups' OR v_from.sort_order >= v_stage.sort_order THEN
        RETURN 'A best-placed side comes from an earlier pools stage of the same season';
      END IF;
      v_rank := (p_source->>'rank')::numeric;
      IF v_rank < 1 OR v_rank <> trunc(v_rank) OR v_rank > 64 THEN RETURN 'A rank is from 1 to 64'; END IF;
      v_rank := (p_source->>'place')::numeric;
      IF v_rank < 1 OR v_rank <> trunc(v_rank) OR v_rank > greatest(1, (SELECT count(*) FROM public.competition_groups WHERE stage_id = v_from.id)) THEN
        RETURN 'A best-placed place is from 1 to the number of pools';
      END IF;
    WHEN 'winner', 'loser' THEN
      IF p_source - ARRAY['kind', 'slot'] <> '{}'::jsonb OR jsonb_typeof(p_source->'slot') <> 'string' THEN
        RETURN 'A winner or loser names a slot';
      END IF;
      IF NOT (p_codes ? (p_source->>'slot')) THEN
        RETURN format('There is no slot %s in this stage', p_source->>'slot');
      END IF;
      IF (p_codes->>(p_source->>'slot'))::integer >= p_round THEN
        RETURN format('Slot %s is not in an earlier round', p_source->>'slot');
      END IF;
    WHEN 'team' THEN
      IF p_source - ARRAY['kind', 'team_id'] <> '{}'::jsonb
         OR (p_source->>'team_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         OR NOT EXISTS (SELECT 1 FROM public.team_entries WHERE season_id = v_stage.season_id AND team_id = (p_source->>'team_id')::uuid) THEN
        RETURN 'A fixed team must be one of the season''s teams';
      END IF;
    ELSE
      RETURN 'A source is a seed, a pool place, a best-placed side, a winner, a loser or a team';
  END CASE;
  RETURN NULL;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.format_of_stages(p_season uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN bool_and(kind IN ('league', 'groups')) THEN 'league' WHEN bool_and(kind = 'knockout') THEN 'knockout' ELSE 'league_knockout' END
  FROM public.competition_stages WHERE season_id = p_season;
$function$
;

CREATE OR REPLACE FUNCTION public.save_competition_stages(p_season uuid, p_stages jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_stage jsonb;
  v_at integer := 0;
  v_ids uuid[] := '{}';
  v_id uuid;
  v_problem text;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change a season''s stages' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.seasons WHERE id = p_season FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Season not found' USING ERRCODE = 'P0002';
  END IF;
  IF jsonb_typeof(p_stages) IS DISTINCT FROM 'array' OR jsonb_array_length(p_stages) > 8 THEN
    RAISE EXCEPTION 'Give up to eight stages, in order' USING ERRCODE = '22023';
  END IF;
  FOR v_stage IN SELECT value FROM jsonb_array_elements(p_stages) LOOP
    IF jsonb_typeof(v_stage) <> 'object' OR v_stage - ARRAY['id', 'kind', 'name', 'advance_top_n', 'rules', 'best_placed'] <> '{}'::jsonb
       OR coalesce(v_stage->>'kind', '') NOT IN ('league', 'knockout', 'groups')
       OR jsonb_typeof(v_stage->'name') IS DISTINCT FROM 'string'
       OR (v_stage ? 'id' AND jsonb_typeof(v_stage->'id') <> 'null'
           AND coalesce(v_stage->>'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
       OR (v_stage ? 'advance_top_n' AND jsonb_typeof(v_stage->'advance_top_n') NOT IN ('null', 'number')) THEN
      RAISE EXCEPTION 'Each stage has a kind (league or knockout) and a name' USING ERRCODE = '22023';
    END IF;
    IF (v_stage ? 'rules' AND jsonb_typeof(v_stage->'rules') <> 'null' AND (v_stage->>'kind' <> 'groups' OR public.pool_rules_problem(v_stage->'rules') IS NOT NULL))
       OR (v_stage ? 'best_placed' AND jsonb_typeof(v_stage->'best_placed') <> 'null' AND (v_stage->>'kind' <> 'groups'
           OR jsonb_typeof(v_stage->'best_placed') <> 'object' OR (v_stage->'best_placed') - ARRAY['rank', 'count'] <> '{}'::jsonb
           OR jsonb_typeof(v_stage->'best_placed'->'rank') IS DISTINCT FROM 'number' OR jsonb_typeof(v_stage->'best_placed'->'count') IS DISTINCT FROM 'number'
           OR (v_stage->'best_placed'->>'rank')::numeric NOT BETWEEN 1 AND 16 OR (v_stage->'best_placed'->>'count')::numeric NOT BETWEEN 1 AND 64)) THEN
      RAISE EXCEPTION 'Rules and a best-placed setting belong to a pools stage and must be valid' USING ERRCODE = '22023';
    END IF;
    IF v_stage->>'kind' <> 'league' AND v_stage->>'advance_top_n' IS NOT NULL THEN
      RAISE EXCEPTION 'Only a league stage sends teams on' USING ERRCODE = '22023';
    END IF;
    IF v_stage->>'id' IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.competition_stages WHERE id = (v_stage->>'id')::uuid AND season_id = p_season) THEN
        RAISE EXCEPTION 'A stage belongs to another season' USING ERRCODE = '22023';
      END IF;
      v_ids := v_ids || (v_stage->>'id')::uuid;
    END IF;
  END LOOP;

  -- Removed stages: refused while a match of theirs has been played.
  IF EXISTS (SELECT 1 FROM public.matches m JOIN public.competition_stages st ON st.id = m.stage_id
             WHERE st.season_id = p_season AND st.id <> ALL (v_ids) AND public.match_has_play(m.id)) THEN
    RAISE EXCEPTION 'A stage with played matches cannot be removed' USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.competition_stages WHERE season_id = p_season AND id <> ALL (v_ids);

  FOR v_stage IN SELECT value FROM jsonb_array_elements(p_stages) LOOP
    v_at := v_at + 1;
    v_id := (v_stage->>'id')::uuid;
    IF v_id IS NULL THEN
      INSERT INTO public.competition_stages (season_id, kind, name, sort_order, advance_top_n, rules, best_placed)
      VALUES (p_season, v_stage->>'kind', btrim(v_stage->>'name'), v_at,
              (v_stage->>'advance_top_n')::smallint, nullif(v_stage->'rules', 'null'::jsonb), nullif(v_stage->'best_placed', 'null'::jsonb));
    ELSE
      IF EXISTS (SELECT 1 FROM public.competition_stages WHERE id = v_id AND kind <> v_stage->>'kind')
         AND (EXISTS (SELECT 1 FROM public.bracket_slots WHERE stage_id = v_id)
              OR EXISTS (SELECT 1 FROM public.matches WHERE stage_id = v_id)) THEN
        RAISE EXCEPTION 'A stage with slots or matches keeps its kind' USING ERRCODE = '23514';
      END IF;
      UPDATE public.competition_stages SET kind = v_stage->>'kind', name = btrim(v_stage->>'name'), sort_order = v_at,
        advance_top_n = (v_stage->>'advance_top_n')::smallint,
        rules = CASE WHEN v_stage ? 'rules' THEN nullif(v_stage->'rules', 'null'::jsonb) ELSE rules END,
        best_placed = CASE WHEN v_stage ? 'best_placed' THEN nullif(v_stage->'best_placed', 'null'::jsonb) ELSE best_placed END
      WHERE id = v_id;
    END IF;
  END LOOP;

  v_problem := public.season_bracket_problem(p_season);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION 'The brackets would no longer hold: %', v_problem USING ERRCODE = '22023';
  END IF;
  IF v_at > 0 THEN
    PERFORM set_config('sl.stage_writer', 'on', true);
    UPDATE public.seasons SET format = public.format_of_stages(p_season) WHERE id = p_season;
    PERFORM set_config('sl.stage_writer', 'off', true);
  END IF;
END;
$function$
;


-- Writers ---------------------------------------------------------------------------------------------------------
-- A pools stage's pools: [{code, name, team_ids}]. A team is in at most one pool of the stage and must be entered in the
-- season. Unlisted pools are removed. Refused while a match of the stage would no longer be between two teams of one pool.
CREATE FUNCTION public.save_stage_groups(p_stage uuid, p_groups jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_stage record;
  v_group jsonb;
  v_team text;
  v_codes text[] := '{}';
  v_teams uuid[] := '{}';
  v_at integer := 0;
  v_id uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change a stage''s pools' USING ERRCODE = '42501';
  END IF;
  SELECT id, season_id INTO v_stage FROM public.competition_stages WHERE id = p_stage AND kind = 'groups' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pools stage not found' USING ERRCODE = 'P0002';
  END IF;
  IF jsonb_typeof(p_groups) IS DISTINCT FROM 'array' OR jsonb_array_length(p_groups) > 26 THEN
    RAISE EXCEPTION 'Give up to 26 pools' USING ERRCODE = '22023';
  END IF;
  FOR v_group IN SELECT value FROM jsonb_array_elements(p_groups) LOOP
    IF jsonb_typeof(v_group) <> 'object' OR v_group - ARRAY['code', 'name', 'team_ids'] <> '{}'::jsonb
       OR jsonb_typeof(v_group->'code') IS DISTINCT FROM 'string' OR (v_group->>'code') !~ '^[A-Z][A-Z0-9]?$'
       OR jsonb_typeof(v_group->'name') IS DISTINCT FROM 'string' OR char_length(btrim(v_group->>'name')) NOT BETWEEN 1 AND 40
       OR jsonb_typeof(v_group->'team_ids') IS DISTINCT FROM 'array' OR jsonb_array_length(v_group->'team_ids') > 64 THEN
      RAISE EXCEPTION 'Each pool has a code (A), a name and its teams' USING ERRCODE = '22023';
    END IF;
    IF (v_group->>'code') = ANY (v_codes) THEN
      RAISE EXCEPTION 'Pool % appears twice', v_group->>'code' USING ERRCODE = '22023';
    END IF;
    v_codes := v_codes || (v_group->>'code');
    FOR v_team IN SELECT value #>> '{}' FROM jsonb_array_elements(v_group->'team_ids') LOOP
      IF v_team IS NULL OR v_team !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         OR NOT EXISTS (SELECT 1 FROM public.team_entries WHERE season_id = v_stage.season_id AND team_id = v_team::uuid) THEN
        RAISE EXCEPTION 'A pool holds only teams entered in the season' USING ERRCODE = '22023';
      END IF;
      IF v_team::uuid = ANY (v_teams) THEN
        RAISE EXCEPTION 'A team is in one pool of a stage' USING ERRCODE = '22023';
      END IF;
      v_teams := v_teams || v_team::uuid;
    END LOOP;
  END LOOP;

  DELETE FROM public.competition_groups WHERE stage_id = p_stage AND code <> ALL (v_codes);
  DELETE FROM public.group_entries WHERE stage_id = p_stage;
  FOR v_group IN SELECT value FROM jsonb_array_elements(p_groups) LOOP
    v_at := v_at + 1;
    INSERT INTO public.competition_groups (stage_id, code, name, sort_order)
    VALUES (p_stage, v_group->>'code', btrim(v_group->>'name'), v_at)
    ON CONFLICT (stage_id, code) DO UPDATE SET name = EXCLUDED.name, sort_order = EXCLUDED.sort_order
    RETURNING id INTO v_id;
    INSERT INTO public.group_entries (group_id, stage_id, team_id)
    SELECT v_id, p_stage, (t #>> '{}')::uuid FROM jsonb_array_elements(v_group->'team_ids') t;
  END LOOP;
  DELETE FROM public.stage_rank_overrides WHERE stage_id = p_stage AND scope <> 'best' AND scope <> ALL (v_codes);

  IF EXISTS (SELECT 1 FROM public.matches m WHERE m.stage_id = p_stage AND m.home_team_id IS NOT NULL AND m.away_team_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM public.group_entries h JOIN public.group_entries a ON a.group_id = h.group_id
                             WHERE h.stage_id = p_stage AND h.team_id = m.home_team_id AND a.team_id = m.away_team_id)) THEN
    RAISE EXCEPTION 'Matches of this stage would no longer be inside one pool; move or remove them first' USING ERRCODE = '23514';
  END IF;
END;
$$;

-- The dictator's order of one pool (scope = its code) or of the best-placed table (scope = 'best'); an empty list clears it.
CREATE FUNCTION public.save_stage_overrides(p_stage uuid, p_scope text, p_team_ids uuid[], p_reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_group uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can order a table by hand' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.competition_stages WHERE id = p_stage AND kind = 'groups' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pools stage not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_scope IS NULL OR p_scope !~ '^([A-Z][A-Z0-9]?|best)$' THEN
    RAISE EXCEPTION 'Name a pool or best' USING ERRCODE = '22023';
  END IF;
  IF p_team_ids IS NULL OR cardinality(p_team_ids) = 0 THEN
    DELETE FROM public.stage_rank_overrides WHERE stage_id = p_stage AND scope = p_scope;
    RETURN;
  END IF;
  IF (SELECT count(DISTINCT t) FROM unnest(p_team_ids) t) <> cardinality(p_team_ids) THEN
    RAISE EXCEPTION 'A team appears once in an order' USING ERRCODE = '22023';
  END IF;
  IF p_scope = 'best' THEN
    IF EXISTS (SELECT 1 FROM unnest(p_team_ids) t WHERE NOT EXISTS (SELECT 1 FROM public.group_entries WHERE stage_id = p_stage AND team_id = t)) THEN
      RAISE EXCEPTION 'Only teams of this stage can be ordered' USING ERRCODE = '22023';
    END IF;
  ELSE
    SELECT id INTO v_group FROM public.competition_groups WHERE stage_id = p_stage AND code = p_scope;
    IF v_group IS NULL THEN
      RAISE EXCEPTION 'There is no pool %', p_scope USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(p_team_ids) t WHERE NOT EXISTS (SELECT 1 FROM public.group_entries WHERE group_id = v_group AND team_id = t)) THEN
      RAISE EXCEPTION 'Only teams of pool % can be ordered here', p_scope USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO public.stage_rank_overrides (stage_id, scope, team_ids, reason)
  VALUES (p_stage, p_scope, p_team_ids, nullif(btrim(p_reason), ''))
  ON CONFLICT (stage_id, scope) DO UPDATE SET team_ids = EXCLUDED.team_ids, reason = EXCLUDED.reason, updated_at = now();
END;
$$;

-- Scheduled matches for every pair in every pool (twice, home and away, with p_legs = 2). Refused when the stage already
-- has matches, so it never doubles up. Returns how many were made.
CREATE FUNCTION public.generate_group_fixtures(p_stage uuid, p_legs integer DEFAULT 1)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_stage record;
  v_count integer;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can create fixtures' USING ERRCODE = '42501';
  END IF;
  IF p_legs IS NULL OR p_legs NOT IN (1, 2) THEN
    RAISE EXCEPTION 'Play each pairing once or twice' USING ERRCODE = '22023';
  END IF;
  SELECT id, season_id INTO v_stage FROM public.competition_stages WHERE id = p_stage AND kind = 'groups' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pools stage not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.matches WHERE stage_id = p_stage) THEN
    RAISE EXCEPTION 'This stage already has matches' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.matches (season_id, stage_id, home_team_id, away_team_id, status, home_score, away_score)
  SELECT v_stage.season_id, p_stage, CASE WHEN leg = 1 THEN h.team_id ELSE a.team_id END, CASE WHEN leg = 1 THEN a.team_id ELSE h.team_id END,
         'scheduled', 0, 0
  FROM public.group_entries h
  JOIN public.group_entries a ON a.group_id = h.group_id AND a.team_id > h.team_id
  CROSS JOIN generate_series(1, p_legs) leg
  WHERE h.stage_id = p_stage;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Access ---------------------------------------------------------------------------------------------------------
ALTER TABLE public.competition_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stage_rank_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read pools of visible stages" ON public.competition_groups FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.competition_stages st WHERE st.id = stage_id));
CREATE POLICY "Read pool entries of visible stages" ON public.group_entries FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.competition_stages st WHERE st.id = stage_id));
CREATE POLICY "Read hand orders of visible stages" ON public.stage_rank_overrides FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.competition_stages st WHERE st.id = stage_id));
REVOKE ALL ON public.competition_groups, public.group_entries, public.stage_rank_overrides FROM anon, authenticated;
GRANT SELECT ON public.competition_groups, public.group_entries, public.stage_rank_overrides TO anon, authenticated;

REVOKE ALL ON FUNCTION public.save_stage_groups(uuid, jsonb), public.save_stage_overrides(uuid, text, uuid[], text),
  public.generate_group_fixtures(uuid, integer), public.pool_rules_problem(jsonb), public.matches_pool_membership() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pool_rules_problem(jsonb), public.matches_pool_membership() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.save_stage_groups(uuid, jsonb), public.save_stage_overrides(uuid, text, uuid[], text),
  public.generate_group_fixtures(uuid, integer) TO authenticated, service_role;

CREATE TRIGGER audit_competition_groups AFTER INSERT OR UPDATE OR DELETE ON public.competition_groups
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_group_entries AFTER INSERT OR UPDATE OR DELETE ON public.group_entries
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('stage_id,team_id');
CREATE TRIGGER audit_stage_rank_overrides AFTER INSERT OR UPDATE OR DELETE ON public.stage_rank_overrides
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('stage_id,scope');
