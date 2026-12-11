-- Team lineups and starting positions.
--
-- A captain picks a formation and fills its slots (the goalkeeper first) with players from the team's roster for the
-- match's season. The draft stays private. Submitting, or changing a submitted lineup, is allowed from 30 minutes
-- before the scheduled kickoff until kickoff; a dictator may override the lock at any time. Both lineups become public
-- together once both teams have submitted; at kickoff whichever was submitted becomes public and the other shows as
-- missing. Everything is read and written through the functions below; the tables are closed to every API role.

CREATE FUNCTION public.array_total(p_values integer[])
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT coalesce(sum(v), 0)::integer FROM unnest(p_values) v
$$;

-- The formations a team can field. `lines` are the outfield lines from defence to attack; the goalkeeper is slot 1.
CREATE TABLE public.lineup_formations (
  key text PRIMARY KEY CONSTRAINT lineup_formations_key_form CHECK (key ~ '^[0-9]+(-[0-9]+)+$'),
  label text NOT NULL,
  size integer NOT NULL CONSTRAINT lineup_formations_size CHECK (size BETWEEN 2 AND 15),
  lines integer[] NOT NULL CONSTRAINT lineup_formations_lines CHECK (cardinality(lines) >= 1 AND public.array_total(lines) = size - 1),
  sort_order integer NOT NULL DEFAULT 0
);
INSERT INTO public.lineup_formations (key, label, size, lines, sort_order) VALUES
  ('1-2-2', '5-a-side', 5, '{2,2}', 1),
  ('1-3-3-2', '9-a-side', 9, '{3,3,2}', 2),
  ('1-4-3-3', '11-a-side', 11, '{4,3,3}', 3);
ALTER TABLE public.lineup_formations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone reads the formations" ON public.lineup_formations FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Dictators manage the formations" ON public.lineup_formations TO authenticated
  USING (public.is_dictator()) WITH CHECK (public.is_dictator());
REVOKE ALL ON public.lineup_formations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.lineup_formations TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.lineup_formations TO authenticated;

CREATE TABLE public.match_lineups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  team_entry_id uuid NOT NULL REFERENCES public.team_entries(id) ON DELETE CASCADE,
  formation text NOT NULL REFERENCES public.lineup_formations(key) ON UPDATE CASCADE,
  status text NOT NULL DEFAULT 'draft' CONSTRAINT match_lineups_status CHECK (status IN ('draft', 'submitted')),
  submitted_at timestamptz,
  -- Set once a submitted lineup has been shown to visitors; a later reschedule never takes it back.
  published_at timestamptz,
  updated_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT match_lineups_one_per_team UNIQUE (match_id, team_entry_id),
  CONSTRAINT match_lineups_submitted_at CHECK ((status = 'submitted') = (submitted_at IS NOT NULL))
);
CREATE TRIGGER match_lineups_updated_at BEFORE UPDATE ON public.match_lineups FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TABLE public.match_lineup_slots (
  lineup_id uuid NOT NULL REFERENCES public.match_lineups(id) ON DELETE CASCADE,
  slot integer NOT NULL CONSTRAINT match_lineup_slots_slot CHECK (slot >= 1),
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  PRIMARY KEY (lineup_id, slot),
  CONSTRAINT match_lineup_slots_player_once UNIQUE (lineup_id, player_id)
);

ALTER TABLE public.match_lineups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_lineup_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.match_lineups, public.match_lineup_slots FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER audit_match_lineups AFTER INSERT OR UPDATE OR DELETE ON public.match_lineups
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_match_lineup_slots AFTER INSERT OR UPDATE OR DELETE ON public.match_lineup_slots
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('lineup_id,slot');

-- A rescheduled match keeps the lineups visitors already saw: stamp them before the date moves.
CREATE FUNCTION public.freeze_public_lineups()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.date IS DISTINCT FROM OLD.date AND OLD.date IS NOT NULL AND OLD.date <= now() THEN
    UPDATE public.match_lineups SET published_at = now()
      WHERE match_id = OLD.id AND status = 'submitted' AND published_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.freeze_public_lineups() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER matches_freeze_public_lineups BEFORE UPDATE OF date ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.freeze_public_lineups();

-- Write ---------------------------------------------------------------------------------------------------------------
-- p_slots is a list as long as the formation, in slot order (the goalkeeper first): a player id, or null for a slot
-- not filled yet (a draft only). Returns the lineup id.
CREATE FUNCTION public.save_match_lineup(p_match uuid, p_entry uuid, p_formation text, p_slots jsonb, p_submit boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_dictator boolean := public.is_dictator();
  v_match public.matches;
  v_entry public.team_entries;
  v_form public.lineup_formations;
  v_lineup public.match_lineups;
  v_submit boolean;
  v_players uuid[] := '{}';
  v_player uuid;
  v_at integer := 0;
  v_item jsonb;
  v_other boolean;
BEGIN
  IF NOT (v_dictator OR public.is_captain_of(p_entry)) THEN
    RAISE EXCEPTION 'Only the captain of this team can set its lineup' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_match FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_entry FROM public.team_entries WHERE id = p_entry;
  IF NOT FOUND OR v_entry.season_id IS DISTINCT FROM v_match.season_id
     OR v_entry.team_id NOT IN (v_match.home_team_id, v_match.away_team_id) THEN
    RAISE EXCEPTION 'That team does not play in this match' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_form FROM public.lineup_formations WHERE key = p_formation;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose one of the formations' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(p_slots) IS DISTINCT FROM 'array' OR jsonb_array_length(p_slots) <> v_form.size THEN
    RAISE EXCEPTION 'A % lineup has % positions', v_form.label, v_form.size USING ERRCODE = '22023';
  END IF;

  IF NOT v_dictator AND (v_match.status <> 'scheduled' OR (v_match.date IS NOT NULL AND v_match.date <= now())) THEN
    RAISE EXCEPTION 'The lineup is locked: the match has started' USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_slots) LOOP
    v_at := v_at + 1;
    IF jsonb_typeof(v_item) = 'null' THEN
      v_players := v_players || NULL::uuid;
      CONTINUE;
    END IF;
    IF jsonb_typeof(v_item) <> 'string' OR (v_item #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Each position takes a player' USING ERRCODE = '22023';
    END IF;
    v_player := (v_item #>> '{}')::uuid;
    IF v_player = ANY (v_players) THEN
      RAISE EXCEPTION 'A player can fill only one position' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.roster_memberships WHERE team_entry_id = p_entry AND player_id = v_player) THEN
      RAISE EXCEPTION 'Choose players from this team''s squad' USING ERRCODE = '22023';
    END IF;
    v_players := v_players || v_player;
  END LOOP;

  SELECT * INTO v_lineup FROM public.match_lineups WHERE match_id = p_match AND team_entry_id = p_entry FOR UPDATE;
  v_submit := coalesce(p_submit, false) OR (FOUND AND v_lineup.status = 'submitted');

  IF v_submit THEN
    IF array_position(v_players, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'Choose a player for every position before submitting' USING ERRCODE = '22023';
    END IF;
    IF NOT v_dictator THEN
      IF v_match.date IS NULL THEN
        RAISE EXCEPTION 'The match has no kickoff time yet, so a lineup cannot be submitted' USING ERRCODE = '22023';
      END IF;
      IF now() < v_match.date - interval '30 minutes' THEN
        RAISE EXCEPTION 'Lineups can be submitted from 30 minutes before kickoff' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF v_lineup.id IS NULL THEN
    INSERT INTO public.match_lineups (match_id, team_entry_id, formation, status, submitted_at)
      VALUES (p_match, p_entry, p_formation, CASE WHEN v_submit THEN 'submitted' ELSE 'draft' END, CASE WHEN v_submit THEN now() END)
      RETURNING * INTO v_lineup;
  ELSE
    UPDATE public.match_lineups SET formation = p_formation, updated_by = auth.uid(),
      status = CASE WHEN v_submit THEN 'submitted' ELSE 'draft' END,
      submitted_at = CASE WHEN v_submit THEN coalesce(submitted_at, now()) END
      WHERE id = v_lineup.id RETURNING * INTO v_lineup;
  END IF;

  DELETE FROM public.match_lineup_slots WHERE lineup_id = v_lineup.id;
  INSERT INTO public.match_lineup_slots (lineup_id, slot, player_id)
    SELECT v_lineup.id, t.ord::integer, t.player FROM unnest(v_players) WITH ORDINALITY AS t(player, ord) WHERE t.player IS NOT NULL;

  -- Both teams in: publish together. Once the match has kicked off a submitted lineup is public anyway.
  IF v_submit THEN
    SELECT EXISTS (SELECT 1 FROM public.match_lineups WHERE match_id = p_match AND team_entry_id <> p_entry AND status = 'submitted')
      INTO v_other;
    IF v_other OR (v_match.date IS NOT NULL AND v_match.date <= now()) THEN
      UPDATE public.match_lineups SET published_at = coalesce(published_at, now())
        WHERE match_id = p_match AND status = 'submitted';
    END IF;
  END IF;
  RETURN v_lineup.id;
END;
$$;

-- Read ----------------------------------------------------------------------------------------------------------------
-- Everything the lineup screens show for one match. A visitor sees only public lineups; a captain also sees their own
-- draft or submission and their squad; a dictator sees every team's and may edit them all.
CREATE FUNCTION public.match_lineups_view(p_match uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_match public.matches;
  v_dictator boolean := public.is_dictator();
  v_started boolean;
  v_teams jsonb := '[]';
  v_side record;
  v_entry uuid;
  v_edit boolean;
  v_lineup public.match_lineups;
  v_public boolean;
  v_show boolean;
  v_slots jsonb;
  v_roster jsonb;
  v_visible boolean;
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = p_match;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT EXISTS (SELECT 1 FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
    WHERE s.id = v_match.season_id AND s.visibility = 'public' AND s.archived_at IS NULL
      AND d.visibility = 'public' AND d.archived_at IS NULL) INTO v_visible;
  v_started := v_match.status <> 'scheduled' OR (v_match.date IS NOT NULL AND v_match.date <= now());

  FOR v_side IN SELECT * FROM (VALUES ('home', v_match.home_team_id), ('away', v_match.away_team_id)) AS s(side, team_id) LOOP
    SELECT e.id INTO v_entry FROM public.team_entries e WHERE e.team_id = v_side.team_id AND e.season_id = v_match.season_id;
    v_edit := v_entry IS NOT NULL AND (v_dictator OR public.is_captain_of(v_entry));
    IF NOT v_visible AND NOT v_edit THEN CONTINUE; END IF;
    SELECT * INTO v_lineup FROM public.match_lineups WHERE match_id = p_match AND team_entry_id = v_entry;
    v_public := FOUND AND v_lineup.status = 'submitted' AND (v_lineup.published_at IS NOT NULL OR v_started);
    v_show := FOUND AND (v_public OR v_edit);
    v_slots := '[]';
    IF v_show THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'slot', s.slot, 'player_id', p.id,
          'name', coalesce(nullif(btrim(p.display_name), ''), btrim(p.first_name || ' ' || p.last_name)),
          'jersey_number', r.jersey_number, 'position', r.position, 'overall_rating', p.overall_rating,
          'image_url', p.image_url, 'attributes', p.attributes) ORDER BY s.slot), '[]')
        INTO v_slots
        FROM public.match_lineup_slots s JOIN public.players p ON p.id = s.player_id
        LEFT JOIN public.roster_memberships r ON r.player_id = p.id AND r.team_entry_id = v_entry
        WHERE s.lineup_id = v_lineup.id;
    END IF;
    v_roster := NULL;
    IF v_edit THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'player_id', p.id, 'name', coalesce(nullif(btrim(p.display_name), ''), btrim(p.first_name || ' ' || p.last_name)),
          'jersey_number', r.jersey_number, 'position', r.position, 'overall_rating', p.overall_rating)
          ORDER BY r.jersey_number NULLS LAST, p.first_name), '[]')
        INTO v_roster FROM public.roster_memberships r JOIN public.players p ON p.id = r.player_id
        WHERE r.team_entry_id = v_entry;
    END IF;
    v_teams := v_teams || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'side', v_side.side, 'team_id', v_side.team_id, 'team_entry_id', v_entry,
      'state', CASE WHEN v_public THEN 'published' WHEN v_started THEN 'missing' ELSE 'waiting' END,
      'can_edit', v_edit,
      'mine_status', CASE WHEN v_edit AND v_lineup.id IS NOT NULL THEN v_lineup.status END,
      'formation', CASE WHEN v_show THEN v_lineup.formation END,
      'slots', v_slots,
      'roster', v_roster)));
  END LOOP;

  RETURN jsonb_build_object(
    'match_id', p_match, 'status', v_match.status, 'server_now', now(), 'can_override', v_dictator,
    'kickoff', v_match.date, 'opens_at', v_match.date - interval '30 minutes',
    'teams', v_teams,
    'formations', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label, 'size', f.size, 'lines', f.lines) ORDER BY f.sort_order), '[]')
      FROM public.lineup_formations f));
END;
$$;

-- A team's matches that still need a lineup (not completed), for its captain or a dictator.
CREATE FUNCTION public.lineup_fixtures(p_entry uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT (public.is_dictator() OR public.is_captain_of(p_entry)) THEN
    RAISE EXCEPTION 'Only the captain of this team can see its fixtures' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'match_id', m.id, 'date', m.date, 'status', m.status,
      'opponent', o.name, 'home', m.home_team_id = e.team_id,
      'lineup_status', l.status, 'published', l.published_at IS NOT NULL OR (l.status = 'submitted' AND m.date <= now()))
      ORDER BY m.date NULLS LAST), '[]')
    FROM public.team_entries e
    JOIN public.matches m ON m.season_id = e.season_id AND e.team_id IN (m.home_team_id, m.away_team_id)
    JOIN public.teams o ON o.id = CASE WHEN m.home_team_id = e.team_id THEN m.away_team_id ELSE m.home_team_id END
    LEFT JOIN public.match_lineups l ON l.match_id = m.id AND l.team_entry_id = e.id
    WHERE e.id = p_entry AND m.status <> 'completed');
END;
$$;

REVOKE ALL ON FUNCTION public.save_match_lineup(uuid, uuid, text, jsonb, boolean), public.match_lineups_view(uuid),
  public.lineup_fixtures(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_match_lineup(uuid, uuid, text, jsonb, boolean), public.lineup_fixtures(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.match_lineups_view(uuid) TO anon, authenticated;
