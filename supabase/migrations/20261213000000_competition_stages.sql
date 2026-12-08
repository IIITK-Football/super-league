-- Competition formats as data: stages, bracket slots and the penalty rule.
--
-- * competition_stages: a season's ordered stages, each a league or a knockout. A league stage may send its top N on
--   (advance_top_n); its table counts only its own matches. A season with no stages behaves as before: one implicit
--   stage read from seasons.format. When stages are saved, seasons.format is set from them (the one writer), and a
--   guard refuses any other change of the format while stages exist.
-- * matches.stage_id: the stage a match belongs to (optional). The composite key keeps a match and its stage in the
--   same season.
-- * bracket_slots: the ties of a knockout stage. A slot has a stable code (QF1), a round and a position, the match
--   mapped to it (editable, never derived from dates or insertion order) and where each side comes from:
--     {"kind":"seed","stage":<league stage id>,"rank":n}   the n-th of an earlier league stage
--     {"kind":"winner"|"loser","slot":"<code>"}          the winner or loser of an earlier slot of the same stage
--     {"kind":"team","team_id":<id>}                     a fixed team of the season
--     null                                                whoever the mapped fixture names
--   `manual` pins the slot to its fixture's teams: advancement never proposes a change for it.
-- * Advancement is computed when read (the Worker), never by a trigger inside match writes. Filling a slot's teams and
--   deciding a conflict (a played tie whose teams differ from the expected ones) are explicit dictator actions:
--   fill_bracket_slot and decide_bracket_conflict. A played match's result and history are never changed by them.
-- * Penalties: both empty, or both set, unequal and on a level score.
-- * Every write goes through the SECURITY DEFINER functions below, each checking is_dictator(); stages and slots are
--   audited. The legacy bracket layouts the site drew for two original divisions become slots (backfill below).
-- Forward-only.

-- Tables ---------------------------------------------------------------------------------------------------------
CREATE TABLE public.competition_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  kind text NOT NULL CONSTRAINT competition_stages_kind_check CHECK (kind IN ('league', 'knockout')),
  name text NOT NULL CONSTRAINT competition_stages_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  sort_order integer NOT NULL CONSTRAINT competition_stages_sort_order_check CHECK (sort_order BETWEEN 1 AND 8),
  advance_top_n smallint CONSTRAINT competition_stages_advance_range CHECK (advance_top_n BETWEEN 1 AND 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT competition_stages_advance_from_league CHECK (advance_top_n IS NULL OR kind = 'league'),
  CONSTRAINT competition_stages_season_order UNIQUE (season_id, sort_order) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT competition_stages_id_season UNIQUE (id, season_id)
);
COMMENT ON TABLE public.competition_stages IS 'The ordered stages of a season: league or knockout. Without rows the season has one implicit stage from seasons.format.';
COMMENT ON COLUMN public.competition_stages.advance_top_n IS 'A league stage: how many of its table go on to a later stage (seed sources may name ranks up to it).';
CREATE TRIGGER competition_stages_updated_at BEFORE UPDATE ON public.competition_stages
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.matches ADD COLUMN stage_id uuid;
ALTER TABLE public.matches ADD CONSTRAINT matches_stage_in_season FOREIGN KEY (stage_id, season_id)
  REFERENCES public.competition_stages (id, season_id) ON DELETE SET NULL (stage_id);
CREATE INDEX matches_stage_id_idx ON public.matches (stage_id) WHERE stage_id IS NOT NULL;
COMMENT ON COLUMN public.matches.stage_id IS 'The competition stage of the match (optional; same season). Unassigned matches belong to the season''s first stage when it is a league.';

CREATE TABLE public.bracket_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stage_id uuid NOT NULL REFERENCES public.competition_stages(id) ON DELETE CASCADE,
  code text NOT NULL CONSTRAINT bracket_slots_code_format CHECK (code ~ '^[A-Z][A-Z0-9]{0,7}$'),
  round_label text NOT NULL CONSTRAINT bracket_slots_round_label_check CHECK (char_length(btrim(round_label)) BETWEEN 1 AND 40),
  round_order smallint NOT NULL CONSTRAINT bracket_slots_round_order_check CHECK (round_order BETWEEN 1 AND 12),
  position smallint NOT NULL CONSTRAINT bracket_slots_position_check CHECK (position BETWEEN 1 AND 64),
  match_id uuid CONSTRAINT bracket_slots_one_slot_per_match UNIQUE REFERENCES public.matches(id) ON DELETE SET NULL,
  home_source jsonb,
  away_source jsonb,
  manual boolean NOT NULL DEFAULT false,
  decision text CONSTRAINT bracket_slots_decision_check CHECK (decision IN ('keep', 'replace')),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bracket_slots_stage_code UNIQUE (stage_id, code),
  CONSTRAINT bracket_slots_stage_place UNIQUE (stage_id, round_order, position) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT bracket_slots_decided_together CHECK ((decision IS NULL) = (decided_at IS NULL))
);
COMMENT ON TABLE public.bracket_slots IS 'The ties of a knockout stage: a stable code, its round and place, the mapped match and where each side comes from. Advancement is computed on read; filling and conflict decisions are explicit dictator actions.';
COMMENT ON COLUMN public.bracket_slots.manual IS 'Pinned by a dictator: the fixture''s teams stand and advancement proposes no change.';
COMMENT ON COLUMN public.bracket_slots.decision IS 'The dictator''s last decision on an advancement conflict: keep the played tie, or replace it with a new fixture for the expected teams.';
CREATE TRIGGER bracket_slots_updated_at BEFORE UPDATE ON public.bracket_slots
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Penalties ------------------------------------------------------------------------------------------------------
-- Existing rows are checked first: a violation is reported and the rule still holds for every new write (NOT VALID).
DO $$
DECLARE
  v_bad text;
BEGIN
  SELECT string_agg(id::text, ', ' ORDER BY id) INTO v_bad FROM public.matches
  WHERE NOT ((home_penalties IS NULL AND away_penalties IS NULL)
    OR (home_penalties IS NOT NULL AND away_penalties IS NOT NULL AND home_penalties >= 0 AND away_penalties >= 0
        AND home_penalties <> away_penalties AND home_score IS NOT DISTINCT FROM away_score));
  IF v_bad IS NULL THEN
    ALTER TABLE public.matches ADD CONSTRAINT matches_penalties_valid CHECK (
      (home_penalties IS NULL AND away_penalties IS NULL)
      OR (home_penalties IS NOT NULL AND away_penalties IS NOT NULL AND home_penalties >= 0 AND away_penalties >= 0
          AND home_penalties <> away_penalties AND home_score IS NOT DISTINCT FROM away_score));
  ELSE
    RAISE WARNING 'matches_penalties_valid added NOT VALID: existing matches break it: %', v_bad;
    ALTER TABLE public.matches ADD CONSTRAINT matches_penalties_valid CHECK (
      (home_penalties IS NULL AND away_penalties IS NULL)
      OR (home_penalties IS NOT NULL AND away_penalties IS NOT NULL AND home_penalties >= 0 AND away_penalties >= 0
          AND home_penalties <> away_penalties AND home_score IS NOT DISTINCT FROM away_score)) NOT VALID;
  END IF;
END;
$$;
COMMENT ON CONSTRAINT matches_penalties_valid ON public.matches IS 'Penalties: both empty, or both set, unequal and only on a level score. Clear them before a correction that breaks the tie.';

-- The format follows the stages ------------------------------------------------------------------------------------
CREATE FUNCTION public.seasons_format_follows_stages()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NEW.format IS DISTINCT FROM OLD.format
     AND coalesce(current_setting('sl.stage_writer', true), '') <> 'on'
     AND EXISTS (SELECT 1 FROM public.competition_stages WHERE season_id = NEW.id) THEN
    RAISE EXCEPTION 'This season''s format follows its stages; change them in Stages and brackets' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER seasons_format_follows_stages BEFORE UPDATE OF format ON public.seasons
  FOR EACH ROW EXECUTE FUNCTION public.seasons_format_follows_stages();

-- Helpers ---------------------------------------------------------------------------------------------------------
-- Recorded play: anything beyond a scheduled fixture (a live or finished status, an awarded result, or any event,
-- voided ones included). Such a match keeps its teams and result.
CREATE FUNCTION public.match_has_play(p_match uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.matches m WHERE m.id = p_match
    AND (m.status IS DISTINCT FROM 'scheduled' OR m.result_kind <> 'played'
         OR EXISTS (SELECT 1 FROM public.match_events e WHERE e.match_id = m.id)));
$$;

-- One side's source, checked against its stage (p_codes: the stage's slot codes with their rounds, as saved).
CREATE FUNCTION public.bracket_source_problem(p_source jsonb, p_stage uuid, p_round integer, p_codes jsonb)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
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
      RETURN 'A source is a seed, a winner, a loser or a team';
  END CASE;
  RETURN NULL;
END;
$$;

-- Every slot of a season's knockout stages, rechecked (after stages change).
CREATE FUNCTION public.season_bracket_problem(p_season uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT s.code || ': ' || coalesce(public.bracket_source_problem(s.home_source, s.stage_id, s.round_order, c.codes),
                                    public.bracket_source_problem(s.away_source, s.stage_id, s.round_order, c.codes))
  FROM public.bracket_slots s
  JOIN public.competition_stages st ON st.id = s.stage_id AND st.season_id = p_season
  CROSS JOIN LATERAL (SELECT jsonb_object_agg(code, round_order) AS codes FROM public.bracket_slots WHERE stage_id = s.stage_id) c
  WHERE coalesce(public.bracket_source_problem(s.home_source, s.stage_id, s.round_order, c.codes),
                 public.bracket_source_problem(s.away_source, s.stage_id, s.round_order, c.codes)) IS NOT NULL
  ORDER BY st.sort_order, s.round_order, s.position
  LIMIT 1;
$$;

-- The format label a set of stages makes.
CREATE FUNCTION public.format_of_stages(p_season uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT CASE WHEN bool_and(kind = 'league') THEN 'league' WHEN bool_and(kind = 'knockout') THEN 'knockout' ELSE 'league_knockout' END
  FROM public.competition_stages WHERE season_id = p_season;
$$;

-- Writers ---------------------------------------------------------------------------------------------------------
-- The season's stages, in order: [{id?, kind, name, advance_top_n?}]. Listed ids are kept (their slots and matches
-- stay); unlisted stages are removed (their slots go, their matches stay in the season unassigned) unless a match of
-- theirs has been played. An empty list returns the season to its implicit stage.
CREATE FUNCTION public.save_competition_stages(p_season uuid, p_stages jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
    IF jsonb_typeof(v_stage) <> 'object' OR v_stage - ARRAY['id', 'kind', 'name', 'advance_top_n'] <> '{}'::jsonb
       OR coalesce(v_stage->>'kind', '') NOT IN ('league', 'knockout')
       OR jsonb_typeof(v_stage->'name') IS DISTINCT FROM 'string'
       OR (v_stage ? 'id' AND jsonb_typeof(v_stage->'id') <> 'null'
           AND coalesce(v_stage->>'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
       OR (v_stage ? 'advance_top_n' AND jsonb_typeof(v_stage->'advance_top_n') NOT IN ('null', 'number')) THEN
      RAISE EXCEPTION 'Each stage has a kind (league or knockout) and a name' USING ERRCODE = '22023';
    END IF;
    IF v_stage->>'kind' = 'knockout' AND v_stage->>'advance_top_n' IS NOT NULL THEN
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
      INSERT INTO public.competition_stages (season_id, kind, name, sort_order, advance_top_n)
      VALUES (p_season, v_stage->>'kind', btrim(v_stage->>'name'), v_at,
              (v_stage->>'advance_top_n')::smallint);
    ELSE
      IF EXISTS (SELECT 1 FROM public.competition_stages WHERE id = v_id AND kind <> v_stage->>'kind')
         AND (EXISTS (SELECT 1 FROM public.bracket_slots WHERE stage_id = v_id)
              OR EXISTS (SELECT 1 FROM public.matches WHERE stage_id = v_id)) THEN
        RAISE EXCEPTION 'A stage with slots or matches keeps its kind' USING ERRCODE = '23514';
      END IF;
      UPDATE public.competition_stages SET kind = v_stage->>'kind', name = btrim(v_stage->>'name'), sort_order = v_at,
        advance_top_n = (v_stage->>'advance_top_n')::smallint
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
$$;

-- A knockout stage's slots: [{code, round_label, round_order, position, home_source, away_source, manual?}]. A slot keeps
-- its identity (and mapped match) by code; changing its round or place never moves its match. Unlisted slots are
-- removed (their matches stay, unmapped).
CREATE FUNCTION public.save_bracket_slots(p_stage uuid, p_slots jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_slot jsonb;
  v_codes jsonb := '{}'::jsonb;
  v_problem text;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change a bracket' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.competition_stages WHERE id = p_stage AND kind = 'knockout' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Knockout stage not found' USING ERRCODE = 'P0002';
  END IF;
  IF jsonb_typeof(p_slots) IS DISTINCT FROM 'array' OR jsonb_array_length(p_slots) > 64 THEN
    RAISE EXCEPTION 'Give up to 64 slots' USING ERRCODE = '22023';
  END IF;
  FOR v_slot IN SELECT value FROM jsonb_array_elements(p_slots) LOOP
    IF jsonb_typeof(v_slot) <> 'object'
       OR v_slot - ARRAY['code', 'round_label', 'round_order', 'position', 'home_source', 'away_source', 'manual'] <> '{}'::jsonb
       OR jsonb_typeof(v_slot->'code') IS DISTINCT FROM 'string' OR (v_slot->>'code') !~ '^[A-Z][A-Z0-9]{0,7}$'
       OR jsonb_typeof(v_slot->'round_label') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_slot->'round_order') IS DISTINCT FROM 'number'
       OR jsonb_typeof(v_slot->'position') IS DISTINCT FROM 'number'
       OR (v_slot ? 'manual' AND jsonb_typeof(v_slot->'manual') <> 'boolean') THEN
      RAISE EXCEPTION 'Each slot has a code (QF1), a round, a round number and a place' USING ERRCODE = '22023';
    END IF;
    IF v_codes ? (v_slot->>'code') THEN
      RAISE EXCEPTION 'Slot % appears twice', v_slot->>'code' USING ERRCODE = '22023';
    END IF;
    v_codes := v_codes || jsonb_build_object(v_slot->>'code', (v_slot->>'round_order')::numeric::integer);
  END LOOP;
  FOR v_slot IN SELECT value FROM jsonb_array_elements(p_slots) LOOP
    v_problem := coalesce(
      public.bracket_source_problem(v_slot->'home_source', p_stage, (v_slot->>'round_order')::numeric::integer, v_codes),
      public.bracket_source_problem(v_slot->'away_source', p_stage, (v_slot->>'round_order')::numeric::integer, v_codes));
    IF v_problem IS NOT NULL THEN
      RAISE EXCEPTION '%: %', v_slot->>'code', v_problem USING ERRCODE = '22023';
    END IF;
  END LOOP;

  DELETE FROM public.bracket_slots WHERE stage_id = p_stage AND NOT (v_codes ? code);
  INSERT INTO public.bracket_slots (stage_id, code, round_label, round_order, position, home_source, away_source, manual)
  SELECT p_stage, s->>'code', btrim(s->>'round_label'), (s->>'round_order')::numeric::smallint, (s->>'position')::numeric::smallint,
         nullif(s->'home_source', 'null'::jsonb), nullif(s->'away_source', 'null'::jsonb), coalesce((s->>'manual')::boolean, false)
  FROM jsonb_array_elements(p_slots) s
  ON CONFLICT (stage_id, code) DO UPDATE SET
    round_label = EXCLUDED.round_label, round_order = EXCLUDED.round_order, position = EXCLUDED.position,
    home_source = EXCLUDED.home_source, away_source = EXCLUDED.away_source, manual = EXCLUDED.manual;
END;
$$;

-- Puts a match in a stage (or takes it out with NULL). A match mapped to a slot stays in that slot's stage.
CREATE FUNCTION public.set_match_stage(p_match uuid, p_stage uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change a match''s stage' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bracket_slots WHERE match_id = p_match AND stage_id IS DISTINCT FROM p_stage) THEN
    RAISE EXCEPTION 'This match is mapped to a bracket slot; remap the slot first' USING ERRCODE = '23514';
  END IF;
  IF p_stage IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.competition_stages st JOIN public.matches m ON m.season_id = st.season_id
                                         WHERE st.id = p_stage AND m.id = p_match) THEN
    RAISE EXCEPTION 'The stage is not in the match''s season' USING ERRCODE = '22023';
  END IF;
  UPDATE public.matches SET stage_id = p_stage WHERE id = p_match;
END;
$$;

-- Maps a match to a slot, or clears the slot with NULL. The match moves into the slot's stage; if it was mapped to
-- another slot, that slot is cleared. The slot keeps its code and place, and the match keeps its result.
CREATE FUNCTION public.map_bracket_slot(p_slot uuid, p_match uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_slot record;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can map a bracket slot' USING ERRCODE = '42501';
  END IF;
  SELECT s.id, s.stage_id, st.season_id INTO v_slot FROM public.bracket_slots s
    JOIN public.competition_stages st ON st.id = s.stage_id WHERE s.id = p_slot FOR UPDATE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Slot not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_match IS NOT NULL THEN
    PERFORM 1 FROM public.matches WHERE id = p_match AND season_id = v_slot.season_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The match is not in this season' USING ERRCODE = '22023';
    END IF;
    UPDATE public.bracket_slots SET match_id = NULL, decision = NULL, decided_at = NULL WHERE match_id = p_match AND id <> p_slot;
    UPDATE public.matches SET stage_id = v_slot.stage_id WHERE id = p_match AND stage_id IS DISTINCT FROM v_slot.stage_id;
  END IF;
  UPDATE public.bracket_slots SET match_id = p_match, decision = NULL, decided_at = NULL
  WHERE id = p_slot AND match_id IS DISTINCT FROM p_match;
END;
$$;

-- Creates a scheduled fixture for a slot (teams may be unknown yet) in the slot's stage and maps it.
CREATE FUNCTION public.slot_fixture(p_slot uuid, p_home uuid, p_away uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_slot record;
  v_match uuid;
BEGIN
  SELECT s.id, s.stage_id, st.season_id INTO v_slot FROM public.bracket_slots s
    JOIN public.competition_stages st ON st.id = s.stage_id WHERE s.id = p_slot;
  INSERT INTO public.matches (home_team_id, away_team_id, status, season_id, stage_id)
  VALUES (p_home, p_away, 'scheduled', v_slot.season_id, v_slot.stage_id) RETURNING id INTO v_match;
  UPDATE public.bracket_slots SET match_id = v_match WHERE id = p_slot;
  RETURN v_match;
END;
$$;
REVOKE ALL ON FUNCTION public.slot_fixture(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.check_slot_teams(p_slot uuid, p_home uuid, p_away uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF p_home IS NOT NULL AND p_home = p_away THEN
    RAISE EXCEPTION 'A team cannot play itself' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY[p_home, p_away]) t(id) WHERE t.id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.team_entries e JOIN public.competition_stages st ON st.season_id = e.season_id
      JOIN public.bracket_slots s ON s.stage_id = st.id WHERE s.id = p_slot AND e.team_id = t.id)) THEN
    RAISE EXCEPTION 'Both teams must be in the season' USING ERRCODE = '22023';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.check_slot_teams(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Fills a slot with the teams advancement expects (the Worker computes them from results on read). Only a slot that
-- is not pinned and whose fixture has no recorded play; a slot without a fixture gets a new scheduled one.
CREATE FUNCTION public.fill_bracket_slot(p_slot uuid, p_home uuid, p_away uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_slot record;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can fill a bracket slot' USING ERRCODE = '42501';
  END IF;
  SELECT id, match_id, manual INTO v_slot FROM public.bracket_slots WHERE id = p_slot FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Slot not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_slot.manual THEN
    RAISE EXCEPTION 'This slot is pinned to its fixture' USING ERRCODE = '23514';
  END IF;
  PERFORM public.check_slot_teams(p_slot, p_home, p_away);
  IF v_slot.match_id IS NULL THEN
    RETURN public.slot_fixture(p_slot, p_home, p_away);
  END IF;
  PERFORM 1 FROM public.matches WHERE id = v_slot.match_id FOR UPDATE;
  IF public.match_has_play(v_slot.match_id) THEN
    RAISE EXCEPTION 'This tie has been played; review the conflict instead' USING ERRCODE = '23514';
  END IF;
  UPDATE public.matches SET home_team_id = p_home, away_team_id = p_away WHERE id = v_slot.match_id;
  RETURN v_slot.match_id;
END;
$$;

-- A played tie whose teams are not the expected ones: 'keep' pins the slot to the played tie (its result stands and
-- feeds the next round); 'replace' takes the played match off the slot (it keeps its result, history and stage) and maps
-- a new scheduled fixture for the expected teams. Either way the decision is recorded on the slot and audited.
CREATE FUNCTION public.decide_bracket_conflict(p_slot uuid, p_decision text, p_home uuid, p_away uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_slot record;
  v_match uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can decide a bracket conflict' USING ERRCODE = '42501';
  END IF;
  SELECT id, match_id INTO v_slot FROM public.bracket_slots WHERE id = p_slot FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Slot not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_slot.match_id IS NULL OR NOT public.match_has_play(v_slot.match_id) THEN
    RAISE EXCEPTION 'Only a played tie can be in conflict' USING ERRCODE = '23514';
  END IF;
  IF p_decision = 'keep' THEN
    UPDATE public.bracket_slots SET manual = true, decision = 'keep', decided_at = now() WHERE id = p_slot;
    RETURN v_slot.match_id;
  ELSIF p_decision = 'replace' THEN
    PERFORM public.check_slot_teams(p_slot, p_home, p_away);
    UPDATE public.bracket_slots SET match_id = NULL WHERE id = p_slot;
    v_match := public.slot_fixture(p_slot, p_home, p_away);
    UPDATE public.bracket_slots SET manual = false, decision = 'replace', decided_at = now() WHERE id = p_slot;
    RETURN v_match;
  END IF;
  RAISE EXCEPTION 'Choose keep or replace' USING ERRCODE = '22023';
END;
$$;

-- Access ---------------------------------------------------------------------------------------------------------
ALTER TABLE public.competition_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bracket_slots ENABLE ROW LEVEL SECURITY;
-- The seasons subquery is itself filtered by the seasons policies: visitors see public seasons, dictators every season.
CREATE POLICY "Read stages of visible seasons" ON public.competition_stages FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.seasons s WHERE s.id = season_id));
CREATE POLICY "Read slots of visible stages" ON public.bracket_slots FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.competition_stages st WHERE st.id = stage_id));
REVOKE ALL ON public.competition_stages, public.bracket_slots FROM anon, authenticated;
GRANT SELECT ON public.competition_stages, public.bracket_slots TO anon, authenticated;

REVOKE ALL ON FUNCTION public.save_competition_stages(uuid, jsonb), public.save_bracket_slots(uuid, jsonb),
  public.set_match_stage(uuid, uuid), public.map_bracket_slot(uuid, uuid), public.fill_bracket_slot(uuid, uuid, uuid),
  public.decide_bracket_conflict(uuid, text, uuid, uuid), public.match_has_play(uuid),
  public.bracket_source_problem(jsonb, uuid, integer, jsonb), public.season_bracket_problem(uuid), public.format_of_stages(uuid),
  public.seasons_format_follows_stages() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.match_has_play(uuid), public.bracket_source_problem(jsonb, uuid, integer, jsonb),
  public.season_bracket_problem(uuid), public.format_of_stages(uuid), public.seasons_format_follows_stages() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.save_competition_stages(uuid, jsonb), public.save_bracket_slots(uuid, jsonb),
  public.set_match_stage(uuid, uuid), public.map_bracket_slot(uuid, uuid), public.fill_bracket_slot(uuid, uuid, uuid),
  public.decide_bracket_conflict(uuid, text, uuid, uuid) TO authenticated, service_role;

CREATE TRIGGER audit_competition_stages AFTER INSERT OR UPDATE OR DELETE ON public.competition_stages
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_bracket_slots AFTER INSERT OR UPDATE OR DELETE ON public.bracket_slots
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

-- Legacy brackets ---------------------------------------------------------------------------------------------------
-- The site drew two fixed layouts for the original divisions wsl and freshers, filling them with the season's matches
-- in date order. Each of their seasons without stages gets one knockout stage holding that layout as slots, mapped to
-- the matches the page showed in each place, so the bracket looks the same and from now on never depends on dates.
-- Repeatable: a season that has stages is never touched. Returns the number of seasons converted.
CREATE FUNCTION public.backfill_legacy_brackets()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $$
DECLARE
  v_season record;
  v_stage uuid;
  v_layout jsonb;
  v_count integer := 0;
  w constant jsonb := '[
    ["Q1","Qualifiers",1,1,null,null],
    ["Q2","Qualifiers",1,2,null,null],
    ["E1","Eliminator",2,1,{"kind":"loser","slot":"Q1"},{"kind":"loser","slot":"Q2"}],
    ["SF1","Semifinals",3,1,null,{"kind":"winner","slot":"Q1"}],
    ["SF2","Semifinals",3,2,{"kind":"winner","slot":"Q2"},{"kind":"winner","slot":"E1"}],
    ["LF","Finals",4,1,{"kind":"loser","slot":"SF1"},{"kind":"loser","slot":"SF2"}],
    ["F","Finals",4,2,{"kind":"winner","slot":"SF1"},{"kind":"winner","slot":"SF2"}]]';
  f constant jsonb := '[
    ["QF1","Quarter Finals",1,1,null,null],
    ["QF2","Quarter Finals",1,2,null,null],
    ["QF3","Quarter Finals",1,3,null,null],
    ["SF1","Semifinals",2,1,{"kind":"winner","slot":"QF1"},null],
    ["SF2","Semifinals",2,2,{"kind":"winner","slot":"QF2"},{"kind":"winner","slot":"QF3"}],
    ["P3","Finals",3,1,{"kind":"loser","slot":"SF1"},{"kind":"loser","slot":"SF2"}],
    ["F","Finals",3,2,{"kind":"winner","slot":"SF1"},{"kind":"winner","slot":"SF2"}]]';
BEGIN
  FOR v_season IN
    SELECT s.id, d.slug FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
    WHERE d.slug IN ('wsl', 'freshers')
      AND NOT EXISTS (SELECT 1 FROM public.competition_stages st WHERE st.season_id = s.id)
    ORDER BY s.id
  LOOP
    v_layout := CASE v_season.slug WHEN 'wsl' THEN w ELSE f END;
    INSERT INTO public.competition_stages (season_id, kind, name, sort_order)
    VALUES (v_season.id, 'knockout', 'Road to Final', 1) RETURNING id INTO v_stage;
    -- The n-th slot (in the order the page drew them) took the n-th match by date; undated matches came last.
    WITH slot AS (
      SELECT e.value AS v, e.ordinality AS n FROM jsonb_array_elements(v_layout) WITH ORDINALITY e
    ), match AS (
      SELECT m.id, row_number() OVER (ORDER BY m.date ASC NULLS LAST, m.id) AS n
      FROM public.matches m WHERE m.season_id = v_season.id
    )
    INSERT INTO public.bracket_slots (stage_id, code, round_label, round_order, position, home_source, away_source, match_id)
    SELECT v_stage, slot.v->>0, slot.v->>1, (slot.v->>2)::smallint, (slot.v->>3)::smallint,
           nullif(slot.v->4, 'null'::jsonb), nullif(slot.v->5, 'null'::jsonb), match.id
    FROM slot LEFT JOIN match ON match.n = slot.n;
    UPDATE public.matches m SET stage_id = v_stage
      FROM public.bracket_slots b WHERE b.stage_id = v_stage AND b.match_id = m.id;
    PERFORM set_config('sl.stage_writer', 'on', true);
    UPDATE public.seasons SET format = 'knockout' WHERE id = v_season.id;
    PERFORM set_config('sl.stage_writer', 'off', true);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.backfill_legacy_brackets() FROM PUBLIC, anon, authenticated;

SELECT public.backfill_legacy_brackets();
