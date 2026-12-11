-- Squad composition rules and the scouting pool.
--
-- A dictator sets a few rules for a season's squads (a minimum number of players whose roll number starts with a prefix,
-- for example first-years; a limit on players rated at or above a rating). They are checked on every signing path (an
-- invite, a request, a join link, a dictator's placement) in teaming_place, under the team entry's lock, and again when
-- an invite or request is made so the refusal comes early. A refusal names the rule, never a player's roll number or
-- answer. A "minimum" rule is enforced as: a signing must leave room to still reach the minimum.
--
-- Scouting: a free agent may leave a short "looking for" note and may choose to be placed by the organisers instead of
-- being listed in the pool captains see. Captains see public card data only (career line, positions, note).

CREATE TABLE public.season_squad_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  kind text NOT NULL CONSTRAINT season_squad_rules_kind CHECK (kind IN ('roll_prefix_min', 'rating_cap')),
  params jsonb NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT season_squad_rules_params CHECK (
    (kind = 'roll_prefix_min' AND params ?& ARRAY['prefix', 'min'] AND jsonb_typeof(params -> 'prefix') = 'string'
      AND (params ->> 'prefix') ~ '^[A-Za-z0-9]{1,12}$' AND jsonb_typeof(params -> 'min') = 'number' AND (params ->> 'min') ~ '^[0-9]{1,2}$'
      AND (params ->> 'min')::integer BETWEEN 1 AND 40)
    OR (kind = 'rating_cap' AND params ?& ARRAY['rating', 'max'] AND jsonb_typeof(params -> 'rating') = 'number'
      AND (params ->> 'rating') ~ '^[0-9]{1,2}$' AND (params ->> 'rating')::integer BETWEEN 1 AND 99
      AND jsonb_typeof(params -> 'max') = 'number' AND (params ->> 'max') ~ '^[0-9]{1,2}$' AND (params ->> 'max')::integer BETWEEN 0 AND 40))
);
CREATE INDEX season_squad_rules_season_idx ON public.season_squad_rules (season_id, sort_order);
ALTER TABLE public.season_squad_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads squad rules" ON public.season_squad_rules FOR SELECT TO anon, authenticated USING (true);
REVOKE ALL ON public.season_squad_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.season_squad_rules TO anon, authenticated;
CREATE TRIGGER audit_season_squad_rules AFTER INSERT OR UPDATE OR DELETE ON public.season_squad_rules
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('season_id,id');

CREATE TABLE public.player_scouting (
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  season_id uuid NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  looking_for text CONSTRAINT player_scouting_note CHECK (looking_for IS NULL OR char_length(looking_for) BETWEEN 1 AND 140),
  -- false: the player asked the organisers to place them and is not shown to captains.
  listed boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, season_id)
);
ALTER TABLE public.player_scouting ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_scouting FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER audit_player_scouting AFTER INSERT OR UPDATE OR DELETE ON public.player_scouting
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('player_id,season_id');

CREATE FUNCTION public.player_is_listed(p_player uuid, p_season uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT COALESCE((SELECT s.listed FROM public.player_scouting s WHERE s.player_id = p_player AND s.season_id = p_season), true)
$$;
REVOKE ALL ON FUNCTION public.player_is_listed(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Rules ---------------------------------------------------------------------------------------------------------------
CREATE FUNCTION public.squad_rule_label(p_kind text, p_params jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE p_kind
    WHEN 'roll_prefix_min' THEN format('At least %s %s with a roll number starting %s', p_params ->> 'min',
      CASE WHEN (p_params ->> 'min') = '1' THEN 'player' ELSE 'players' END, p_params ->> 'prefix')
    ELSE format('At most %s %s rated %s or higher', p_params ->> 'max',
      CASE WHEN (p_params ->> 'max') = '1' THEN 'player' ELSE 'players' END, p_params ->> 'rating') END
$$;

-- Why a player cannot be signed to a team entry, or null. Reads private application data only inside, to count; the
-- answer is the rule's own wording.
CREATE FUNCTION public.squad_rule_problem(p_entry uuid, p_player uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season uuid;
  v_max integer;
  v_total integer;
  v_rule public.season_squad_rules;
  v_have integer;
  v_candidate_roll text;
  v_candidate_rating integer;
  v_matches boolean;
BEGIN
  SELECT season_id INTO v_season FROM public.team_entries WHERE id = p_entry;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_max := COALESCE((SELECT r.squad_max FROM public.season_registration_settings r WHERE r.season_id = v_season), 12);
  SELECT count(*) INTO v_total FROM public.roster_memberships WHERE team_entry_id = p_entry;
  SELECT a.roll_number INTO v_candidate_roll FROM public.player_applications a
    WHERE a.season_id = v_season AND a.player_id = p_player AND a.status = 'confirmed';
  SELECT overall_rating INTO v_candidate_rating FROM public.players WHERE id = p_player;
  FOR v_rule IN SELECT * FROM public.season_squad_rules WHERE season_id = v_season ORDER BY sort_order, created_at LOOP
    IF v_rule.kind = 'roll_prefix_min' THEN
      SELECT count(*) INTO v_have FROM public.roster_memberships m
        JOIN public.player_applications a ON a.player_id = m.player_id AND a.season_id = m.season_id AND a.status = 'confirmed'
        WHERE m.team_entry_id = p_entry AND lower(left(a.roll_number, length(v_rule.params ->> 'prefix'))) = lower(v_rule.params ->> 'prefix');
      v_matches := v_candidate_roll IS NOT NULL
        AND lower(left(v_candidate_roll, length(v_rule.params ->> 'prefix'))) = lower(v_rule.params ->> 'prefix');
      -- After this signing there must still be room for the players the rule needs.
      IF (v_rule.params ->> 'min')::integer - v_have - (CASE WHEN v_matches THEN 1 ELSE 0 END) > v_max - v_total - 1 THEN
        RETURN 'Squad rule: ' || public.squad_rule_label(v_rule.kind, v_rule.params) || '. This signing would leave no room to meet it.';
      END IF;
    ELSE
      IF v_candidate_rating IS NOT NULL AND v_candidate_rating >= (v_rule.params ->> 'rating')::integer THEN
        SELECT count(*) INTO v_have FROM public.roster_memberships m JOIN public.players p ON p.id = m.player_id
          WHERE m.team_entry_id = p_entry AND p.overall_rating >= (v_rule.params ->> 'rating')::integer;
        IF v_have >= (v_rule.params ->> 'max')::integer THEN
          RETURN 'Squad rule: ' || public.squad_rule_label(v_rule.kind, v_rule.params) || '.';
        END IF;
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.squad_rule_problem(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- The season's rules as people read them.
CREATE FUNCTION public.squad_rules(p_season uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'params', r.params,
    'label', public.squad_rule_label(r.kind, r.params)) ORDER BY r.sort_order, r.created_at), '[]'::jsonb)
  FROM public.season_squad_rules r WHERE r.season_id = p_season
$$;

-- A dictator replaces the season's rules. Returns the saved list.
CREATE FUNCTION public.save_squad_rules(p_season uuid, p_rules jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_rule jsonb;
  v_at integer := 0;
  v_max integer;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can set squad rules' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.seasons WHERE id = p_season FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Season not found' USING ERRCODE = 'P0002'; END IF;
  IF jsonb_typeof(p_rules) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rules) > 10 THEN
    RAISE EXCEPTION 'Give up to ten rules' USING ERRCODE = '22023';
  END IF;
  v_max := COALESCE((SELECT r.squad_max FROM public.season_registration_settings r WHERE r.season_id = p_season), 12);
  DELETE FROM public.season_squad_rules WHERE season_id = p_season;
  FOR v_rule IN SELECT value FROM jsonb_array_elements(p_rules) LOOP
    v_at := v_at + 1;
    BEGIN
      IF jsonb_typeof(v_rule) <> 'object' OR coalesce(v_rule ->> 'kind', '') NOT IN ('roll_prefix_min', 'rating_cap') THEN
        RAISE EXCEPTION 'Choose a rule type' USING ERRCODE = '22023';
      END IF;
      IF v_rule ->> 'kind' = 'roll_prefix_min' AND (v_rule ->> 'min') ~ '^[0-9]+$' AND (v_rule ->> 'min')::integer > v_max THEN
        RAISE EXCEPTION 'A squad can hold at most % players, so the minimum cannot be higher', v_max USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.season_squad_rules (season_id, kind, params, sort_order)
        VALUES (p_season, v_rule ->> 'kind', v_rule - 'kind', v_at);
    EXCEPTION WHEN check_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Rule % is not valid: use a short roll prefix and a number of players, or a rating from 1 to 99 and a limit', v_at USING ERRCODE = '22023';
    END;
  END LOOP;
  RETURN public.squad_rules(p_season);
END;
$$;

-- How a team entry stands against each rule, for its captain or a dictator.
CREATE FUNCTION public.squad_rule_status(p_entry uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season uuid;
BEGIN
  IF NOT (public.is_dictator() OR public.is_captain_of(p_entry)) THEN
    RAISE EXCEPTION 'Only this team''s captain can see its squad rules' USING ERRCODE = '42501';
  END IF;
  SELECT season_id INTO v_season FROM public.team_entries WHERE id = p_entry;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'label', public.squad_rule_label(r.kind, r.params), 'kind', r.kind,
      'have', c.have, 'target', CASE WHEN r.kind = 'roll_prefix_min' THEN (r.params ->> 'min')::integer ELSE (r.params ->> 'max')::integer END,
      'ok', CASE WHEN r.kind = 'roll_prefix_min' THEN c.have >= (r.params ->> 'min')::integer ELSE c.have <= (r.params ->> 'max')::integer END)
      ORDER BY r.sort_order, r.created_at)
    FROM public.season_squad_rules r
    CROSS JOIN LATERAL (SELECT CASE WHEN r.kind = 'roll_prefix_min' THEN (
        SELECT count(*) FROM public.roster_memberships m JOIN public.player_applications a ON a.player_id = m.player_id AND a.season_id = m.season_id AND a.status = 'confirmed'
        WHERE m.team_entry_id = p_entry AND lower(left(a.roll_number, length(r.params ->> 'prefix'))) = lower(r.params ->> 'prefix'))
      ELSE (SELECT count(*) FROM public.roster_memberships m JOIN public.players p ON p.id = m.player_id
        WHERE m.team_entry_id = p_entry AND p.overall_rating >= (r.params ->> 'rating')::integer) END AS have) c
    WHERE r.season_id = v_season), '[]'::jsonb);
END;
$$;

-- Scouting -------------------------------------------------------------------------------------------------------------
CREATE FUNCTION public.my_scouting(p_season uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_player uuid := public.teaming_require_player();
BEGIN
  RETURN COALESCE((SELECT jsonb_build_object('looking_for', s.looking_for, 'listed', s.listed)
    FROM public.player_scouting s WHERE s.player_id = v_player AND s.season_id = p_season),
    jsonb_build_object('looking_for', NULL, 'listed', true));
END;
$$;

CREATE FUNCTION public.set_my_scouting(p_season uuid, p_looking_for text, p_listed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_player uuid := public.teaming_require_player();
  v_note text := NULLIF(btrim(COALESCE(p_looking_for, '')), '');
BEGIN
  IF v_note IS NOT NULL AND char_length(v_note) > 140 THEN
    RAISE EXCEPTION 'Keep the note to 140 characters' USING ERRCODE = '22023';
  END IF;
  IF NOT public.is_free_agent(v_player, p_season) THEN
    RAISE EXCEPTION 'Only a confirmed registrant without a team can change how captains see them' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.player_scouting (player_id, season_id, looking_for, listed)
    VALUES (v_player, p_season, v_note, COALESCE(p_listed, true))
    ON CONFLICT (player_id, season_id) DO UPDATE SET looking_for = EXCLUDED.looking_for, listed = EXCLUDED.listed, updated_at = now();
  RETURN public.my_scouting(p_season);
END;
$$;

-- The signing paths, with the rules and the listing choice ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.teaming_place(p_entry uuid, p_player uuid, p_via text, p_jersey integer DEFAULT NULL, p_position text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_entry public.team_entries;
  v_settings public.season_registration_settings;
  v_app public.player_applications;
  v_count integer;
  v_jersey integer := p_jersey;
  v_position text := NULLIF(btrim(COALESCE(p_position, '')), '');
  v_place uuid;
  v_constraint text;
  v_problem text;
BEGIN
  IF p_via NOT IN ('offer', 'request', 'link', 'dictator') THEN
    RAISE EXCEPTION 'Unknown placement' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_entry FROM public.team_entries WHERE id = p_entry FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Team not found' USING ERRCODE = 'P0002'; END IF;
  IF p_via = 'dictator' THEN
    SELECT * INTO v_settings FROM public.season_registration_settings WHERE season_id = v_entry.season_id;
  ELSE
    v_settings := public.teaming_require_open(v_entry.season_id);
  END IF;
  SELECT * INTO v_app FROM public.player_applications
  WHERE season_id = v_entry.season_id AND player_id = p_player AND status = 'confirmed';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a confirmed registrant of this season can be placed on a team' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.roster_memberships WHERE player_id = p_player AND season_id = v_entry.season_id) THEN
    RAISE EXCEPTION 'This player already has a place on a team this season' USING ERRCODE = '23505';
  END IF;
  -- The season's squad rules hold on every path, a dictator's included.
  v_problem := public.squad_rule_problem(p_entry, p_player);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION '%', v_problem USING ERRCODE = '22023';
  END IF;
  IF p_via <> 'dictator' THEN
    SELECT count(*) INTO v_count FROM public.roster_memberships WHERE team_entry_id = p_entry;
    IF v_count >= COALESCE(v_settings.squad_max, 12) THEN
      RAISE EXCEPTION 'The squad is full (% players)', COALESCE(v_settings.squad_max, 12) USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p_jersey IS NULL AND v_app.jersey IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.roster_memberships WHERE team_entry_id = p_entry AND jersey_number = v_app.jersey) THEN
    v_jersey := v_app.jersey;
  END IF;
  v_position := COALESCE(v_position, v_app.positions[1]);
  BEGIN
    INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, jersey_number, position, joined_via)
    VALUES (p_player, p_entry, v_entry.season_id, v_jersey, v_position, p_via)
    RETURNING id INTO v_place;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'roster_memberships_entry_jersey_key' THEN
      RAISE EXCEPTION 'Jersey number % is already taken on this team', v_jersey USING ERRCODE = '23505';
    END IF;
    -- A concurrent placement of the same player on another team won.
    RAISE EXCEPTION 'This player already has a place on a team this season' USING ERRCODE = '23505';
  END;
  UPDATE public.team_offers SET status = 'cancelled', decided_by = auth.uid(), decided_at = now()
  WHERE player_id = p_player AND season_id = v_entry.season_id AND status = 'pending';
  RETURN v_place;
END;
$$;
CREATE OR REPLACE FUNCTION public.invite_player(p_entry uuid, p_player uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season uuid := public.teaming_require_captain(p_entry);
  v_settings public.season_registration_settings := public.teaming_require_open(v_season);
  v_id uuid;
  v_problem text;
BEGIN
  IF NOT public.is_free_agent(p_player, v_season) THEN
    RAISE EXCEPTION 'This player is not a free agent this season' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.roster_memberships WHERE team_entry_id = p_entry) >= v_settings.squad_max THEN
    RAISE EXCEPTION 'The squad is full (% players)', v_settings.squad_max USING ERRCODE = '22023';
  END IF;
  IF NOT public.player_is_listed(p_player, v_season) THEN
    RAISE EXCEPTION 'This player asked the organisers to place them, so they cannot be invited' USING ERRCODE = '22023';
  END IF;
  v_problem := public.squad_rule_problem(p_entry, p_player);
  IF v_problem IS NOT NULL THEN RAISE EXCEPTION '%', v_problem USING ERRCODE = '22023'; END IF;
  INSERT INTO public.team_offers (season_id, team_entry_id, player_id, direction, created_by)
  VALUES (v_season, p_entry, p_player, 'invite', auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This team and player already have a pending offer' USING ERRCODE = '23505';
END;
$$;
CREATE OR REPLACE FUNCTION public.request_team(p_entry uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_player uuid := public.teaming_require_player();
  v_season uuid;
  v_settings public.season_registration_settings;
  v_id uuid;
  v_problem text;
BEGIN
  SELECT season_id INTO v_season FROM public.team_entries WHERE id = p_entry;
  IF NOT FOUND THEN RAISE EXCEPTION 'Team not found' USING ERRCODE = 'P0002'; END IF;
  v_settings := public.teaming_require_open(v_season);
  IF NOT public.is_free_agent(v_player, v_season) THEN
    RAISE EXCEPTION 'Only a confirmed registrant without a team can ask to join one' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.roster_memberships WHERE team_entry_id = p_entry) >= v_settings.squad_max THEN
    RAISE EXCEPTION 'The squad is full (% players)', v_settings.squad_max USING ERRCODE = '22023';
  END IF;
  v_problem := public.squad_rule_problem(p_entry, v_player);
  IF v_problem IS NOT NULL THEN RAISE EXCEPTION '%', v_problem USING ERRCODE = '22023'; END IF;
  INSERT INTO public.team_offers (season_id, team_entry_id, player_id, direction, created_by)
  VALUES (v_season, p_entry, v_player, 'request', auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This team and player already have a pending offer' USING ERRCODE = '23505';
END;
$$;
CREATE OR REPLACE FUNCTION public.public_player_card(p_player uuid, p_season uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object(
    'player_id', p.id, 'name', public.player_card_name(p), 'image_url', p.image_url, 'overall_rating', p.overall_rating,
    'play_style', p.attributes ->> 'playStyle', 'preferred_foot', p.attributes #>> '{bio,preferredFoot}',
    'positions', (SELECT to_jsonb(a.positions) FROM public.player_applications a WHERE a.season_id = p_season AND a.player_id = p.id),
    'looking_for', (SELECT s.looking_for FROM public.player_scouting s WHERE s.season_id = p_season AND s.player_id = p.id),
    'position', (SELECT a.positions[1] FROM public.player_applications a WHERE a.season_id = p_season AND a.player_id = p.id),
    'career', (SELECT COALESCE(jsonb_agg(jsonb_build_object('season', c ->> 'season', 'division', c ->> 'division', 'team', c ->> 'team')), '[]'::jsonb)
               FROM jsonb_array_elements(public.public_career(p.id, NULL, p_season)) c),
    'goals', (SELECT COALESCE(sum(st.goals), 0) FROM public.season_player_stats st WHERE st.player_id = p.id),
    'assists', (SELECT COALESCE(sum(st.assists), 0) FROM public.season_player_stats st WHERE st.player_id = p.id))
  FROM public.players p WHERE p.id = p_player;
$$;
CREATE OR REPLACE FUNCTION public.free_agent_pool(p_season uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_dictator() OR EXISTS (
       SELECT 1 FROM public.captain_assignments ca JOIN public.team_entries e ON e.id = ca.team_entry_id
       WHERE e.season_id = p_season AND ca.user_id = auth.uid() AND public.is_captain_of(e.id))) THEN
    RAISE EXCEPTION 'Only a captain of this season can see its free agents' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(public.public_player_card(a.player_id, p_season) ORDER BY p.overall_rating DESC NULLS LAST, public.player_card_name(p))
    FROM public.player_applications a JOIN public.players p ON p.id = a.player_id
    WHERE a.season_id = p_season AND a.status = 'confirmed'
      AND public.player_is_listed(a.player_id, p_season)
      AND NOT EXISTS (SELECT 1 FROM public.roster_memberships m WHERE m.season_id = p_season AND m.player_id = a.player_id)), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.save_squad_rules(uuid, jsonb), public.squad_rule_status(uuid), public.my_scouting(uuid),
  public.set_my_scouting(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_squad_rules(uuid, jsonb), public.squad_rule_status(uuid), public.my_scouting(uuid),
  public.set_my_scouting(uuid, text, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.squad_rules(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.squad_rules(uuid) TO anon, authenticated;
