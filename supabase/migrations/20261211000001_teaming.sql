-- Teaming (D-12 points 4 to 7): during the teaming window confirmed, unplaced players and captains team up by mutual
-- consent (a captain's invite the player accepts, a player's request the captain accepts, or a team's join link), and
-- after it a dictator places the players left over by hand.
--
--   * Every roster place made here goes through one function, teaming_place: it locks the team entry, holds the squad
--     maximum (so concurrent accepts never exceed it), checks the teaming window on the server clock, needs a confirmed
--     registrant with no place that season, cancels the player's other pending offers, and records how the player joined.
--   * After the window only dictators change rosters. A captain may release only a player who joined through an offer,
--     a request or a join link; a player may leave. Both are audited (roster_memberships is).
--   * Captains see free agents' public card data only (name, portrait, position, rating, play style, career). Nothing
--     here reads registration_applicants or any private answer.
--   * Join-link tokens are random, returned once, and stored only as a SHA-256 hash. The public preview never echoes one
--     and is neutral for a revoked, expired or unknown link.
-- Additive: two tables and new functions; registration_applicants gains a trailing column and the funnel gains counts
-- in the next migration.

-- Tables ----------------------------------------------------------------------------------------------------------

CREATE TABLE public.team_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL,
  team_entry_id uuid NOT NULL,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  -- invite: the team asks the player; request: the player asks the team.
  direction text NOT NULL CONSTRAINT team_offers_direction CHECK (direction IN ('invite', 'request')),
  status text NOT NULL DEFAULT 'pending' CONSTRAINT team_offers_status CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  created_by uuid,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_offers_entry_fkey FOREIGN KEY (team_entry_id, season_id) REFERENCES public.team_entries (id, season_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX team_offers_one_pending ON public.team_offers (team_entry_id, player_id) WHERE status = 'pending';
CREATE INDEX team_offers_player_season_idx ON public.team_offers (player_id, season_id);
COMMENT ON TABLE public.team_offers IS 'Invites (team to player) and requests (player to team) during teaming. One pending offer per team entry and player. Written only by the teaming functions.';

CREATE TABLE public.team_join_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL,
  team_entry_id uuid NOT NULL,
  -- hex SHA-256 of the token; the token itself is never stored.
  token_hash text NOT NULL CONSTRAINT team_join_links_hash UNIQUE CONSTRAINT team_join_links_hash_format CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_join_links_entry_fkey FOREIGN KEY (team_entry_id, season_id) REFERENCES public.team_entries (id, season_id) ON DELETE CASCADE
);
CREATE INDEX team_join_links_entry_idx ON public.team_join_links (team_entry_id);
COMMENT ON TABLE public.team_join_links IS 'A team''s join links. Only a hash of each token is kept; read and written only through the teaming functions.';

CREATE TRIGGER team_offers_updated_at BEFORE UPDATE ON public.team_offers FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER audit_team_offers AFTER INSERT OR UPDATE OR DELETE ON public.team_offers
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('id');
CREATE TRIGGER audit_team_join_links AFTER INSERT OR UPDATE OR DELETE ON public.team_join_links
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('id', 'token_hash');

-- The caller's player, for policies (players.user_id is not readable by clients).
CREATE FUNCTION public.my_player_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT id FROM public.players WHERE user_id = auth.uid();
$$;

ALTER TABLE public.team_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_join_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Player, captain and dictators read team offers" ON public.team_offers FOR SELECT TO authenticated
  USING (public.is_dictator() OR player_id = public.my_player_id() OR public.is_captain_of(team_entry_id));
REVOKE ALL ON public.team_offers, public.team_join_links FROM anon, public;
REVOKE ALL ON public.team_join_links FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.team_offers FROM authenticated, service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.team_join_links FROM service_role;
GRANT SELECT ON public.team_offers TO authenticated, service_role;
GRANT SELECT ON public.team_join_links TO service_role;

-- Helpers (never callable by a client) --------------------------------------------------------------------------------

-- Raises unless the season's teaming window is open on the server clock (from the registration close to the teaming
-- deadline, as season_registration_window reports it), and returns the settings.
CREATE FUNCTION public.teaming_require_open(p_season uuid)
RETURNS public.season_registration_settings LANGUAGE plpgsql STABLE SET search_path TO '' AS $$
DECLARE
  v_settings public.season_registration_settings;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_settings FROM public.season_registration_settings WHERE season_id = p_season;
  IF NOT FOUND OR v_settings.closes_at IS NULL OR v_now < v_settings.closes_at THEN
    RAISE EXCEPTION 'Teaming opens when registration closes' USING ERRCODE = '22023';
  END IF;
  IF v_settings.teaming_closes_at IS NOT NULL AND v_now >= v_settings.teaming_closes_at THEN
    RAISE EXCEPTION 'Teaming has closed; only a dictator can change rosters now' USING ERRCODE = '22023';
  END IF;
  RETURN v_settings;
END;
$$;

-- True while the season's teaming window is open.
CREATE FUNCTION public.teaming_is_open(p_season uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT COALESCE((SELECT r.closes_at IS NOT NULL AND clock_timestamp() >= r.closes_at
                     AND (r.teaming_closes_at IS NULL OR clock_timestamp() < r.teaming_closes_at)
                   FROM public.season_registration_settings r WHERE r.season_id = p_season), false);
$$;

-- An offer's status as shown: a pending offer whose window has closed has expired.
CREATE FUNCTION public.team_offer_status(p_status text, p_season uuid)
RETURNS text LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT CASE WHEN p_status = 'pending' AND NOT public.teaming_is_open(p_season) THEN 'expired' ELSE p_status END;
$$;

-- True when the player is a confirmed registrant of the season with no roster place in it: the free-agent pool.
CREATE FUNCTION public.is_free_agent(p_player uuid, p_season uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.player_applications a WHERE a.season_id = p_season AND a.player_id = p_player AND a.status = 'confirmed')
    AND NOT EXISTS (SELECT 1 FROM public.roster_memberships m WHERE m.season_id = p_season AND m.player_id = p_player);
$$;

-- A player's public card: what captains and other players may see. No application answer is read here except the
-- preferred position, which is a public card field (D-12 point 7).
CREATE FUNCTION public.public_player_card(p_player uuid, p_season uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object(
    'player_id', p.id, 'name', public.player_card_name(p), 'image_url', p.image_url, 'overall_rating', p.overall_rating,
    'play_style', p.attributes ->> 'playStyle', 'preferred_foot', p.attributes #>> '{bio,preferredFoot}',
    'position', (SELECT a.positions[1] FROM public.player_applications a WHERE a.season_id = p_season AND a.player_id = p.id),
    'career', (SELECT COALESCE(jsonb_agg(jsonb_build_object('season', c ->> 'season', 'division', c ->> 'division', 'team', c ->> 'team')), '[]'::jsonb)
               FROM jsonb_array_elements(public.public_career(p.id, NULL, p_season)) c),
    'goals', (SELECT COALESCE(sum(st.goals), 0) FROM public.season_player_stats st WHERE st.player_id = p.id),
    'assists', (SELECT COALESCE(sum(st.assists), 0) FROM public.season_player_stats st WHERE st.player_id = p.id))
  FROM public.players p WHERE p.id = p_player;
$$;

-- The one placement path. Locks the team entry, so concurrent placements on it are decided one at a time against the
-- squad maximum. A dictator's placement ignores the window and the maximum; every other path needs both.
CREATE FUNCTION public.teaming_place(p_entry uuid, p_player uuid, p_via text, p_jersey integer DEFAULT NULL, p_position text DEFAULT NULL)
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

-- Raises unless the caller may act for the team entry: its captain with a writable assignment, or a dictator.
CREATE FUNCTION public.teaming_require_captain(p_entry uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT season_id INTO v_season FROM public.team_entries WHERE id = p_entry;
  IF NOT FOUND OR NOT (public.is_dictator() OR public.is_captain_of(p_entry)) THEN
    RAISE EXCEPTION 'Only this team''s captain can do that' USING ERRCODE = '42501';
  END IF;
  RETURN v_season;
END;
$$;

-- Raises unless the caller has a player, and returns it.
CREATE FUNCTION public.teaming_require_player()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_player uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT id INTO v_player FROM public.players WHERE user_id = auth.uid();
  IF v_player IS NULL THEN RAISE EXCEPTION 'Register for the season first' USING ERRCODE = '22023'; END IF;
  RETURN v_player;
END;
$$;

CREATE FUNCTION public.join_token_hash(p_token text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- Captain functions -----------------------------------------------------------------------------------------------

-- The free-agent pool of a season: confirmed registrants with no place, as public cards. For the captains of the season
-- (a writable assignment) and dictators.
CREATE FUNCTION public.free_agent_pool(p_season uuid)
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
      AND NOT EXISTS (SELECT 1 FROM public.roster_memberships m WHERE m.season_id = p_season AND m.player_id = a.player_id)), '[]'::jsonb);
END;
$$;

-- The caller's team entries with a writable captain assignment.
CREATE FUNCTION public.my_captain_squads()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('team_entry_id', e.id, 'team_id', t.id, 'team', t.name, 'short_name', t.short_name,
      'logo_url', t.logo_url, 'season_id', s.id, 'season', s.name, 'season_slug', s.slug, 'division', d.name, 'division_slug', d.slug,
      'teaming_open', public.teaming_is_open(s.id))
    ORDER BY s.is_current DESC, s.starts_on DESC NULLS LAST, t.name), '[]'::jsonb)
  FROM public.captain_assignments ca
  JOIN public.team_entries e ON e.id = ca.team_entry_id
  JOIN public.teams t ON t.id = e.team_id
  JOIN public.seasons s ON s.id = e.season_id
  JOIN public.divisions d ON d.id = s.division_id
  WHERE ca.user_id = auth.uid() AND public.is_captain_of(e.id);
$$;

-- A team's squad board: the squad against the limits, its offers and its join links (never a token).
CREATE FUNCTION public.team_squad_board(p_entry uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season uuid := public.teaming_require_captain(p_entry);
  v_settings public.season_registration_settings;
  v_captain uuid;
BEGIN
  SELECT * INTO v_settings FROM public.season_registration_settings WHERE season_id = v_season;
  SELECT user_id INTO v_captain FROM public.captain_assignments WHERE team_entry_id = p_entry;
  RETURN jsonb_build_object(
    'entry', (SELECT jsonb_build_object('id', e.id, 'season_id', e.season_id, 'team_id', t.id, 'name', t.name, 'short_name', t.short_name,
                'logo_url', t.logo_url, 'team_color', t.team_color)
              FROM public.team_entries e JOIN public.teams t ON t.id = e.team_id WHERE e.id = p_entry),
    'window', jsonb_build_object('teaming_open', public.teaming_is_open(v_season), 'closes_at', v_settings.closes_at,
                'teaming_closes_at', v_settings.teaming_closes_at),
    'squad_min', COALESCE(v_settings.squad_min, 7), 'squad_max', COALESCE(v_settings.squad_max, 12),
    'squad', COALESCE((
      SELECT jsonb_agg(public.public_player_card(m.player_id, v_season) || jsonb_build_object(
          'membership_id', m.id, 'jersey_number', m.jersey_number, 'position', m.position, 'joined_via', m.joined_via,
          'is_captain', p.user_id IS NOT DISTINCT FROM v_captain AND v_captain IS NOT NULL,
          'releasable', m.joined_via IN ('offer', 'request', 'link') AND p.user_id IS DISTINCT FROM v_captain)
        ORDER BY m.created_at)
      FROM public.roster_memberships m JOIN public.players p ON p.id = m.player_id WHERE m.team_entry_id = p_entry), '[]'::jsonb),
    'offers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', o.id, 'direction', o.direction, 'status', public.team_offer_status(o.status, o.season_id),
          'created_at', o.created_at, 'decided_at', o.decided_at, 'player', public.public_player_card(o.player_id, v_season))
        ORDER BY (o.status = 'pending') DESC, o.created_at DESC)
      FROM public.team_offers o WHERE o.team_entry_id = p_entry), '[]'::jsonb),
    'links', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', l.id, 'expires_at', l.expires_at, 'revoked_at', l.revoked_at, 'created_at', l.created_at,
          'active', l.revoked_at IS NULL AND l.expires_at > now()) ORDER BY l.created_at DESC)
      FROM public.team_join_links l WHERE l.team_entry_id = p_entry), '[]'::jsonb));
END;
$$;

-- A captain invites a free agent. Returns the offer's id.
CREATE FUNCTION public.invite_player(p_entry uuid, p_player uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season uuid := public.teaming_require_captain(p_entry);
  v_settings public.season_registration_settings := public.teaming_require_open(v_season);
  v_id uuid;
BEGIN
  IF NOT public.is_free_agent(p_player, v_season) THEN
    RAISE EXCEPTION 'This player is not a free agent this season' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.roster_memberships WHERE team_entry_id = p_entry) >= v_settings.squad_max THEN
    RAISE EXCEPTION 'The squad is full (% players)', v_settings.squad_max USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.team_offers (season_id, team_entry_id, player_id, direction, created_by)
  VALUES (v_season, p_entry, p_player, 'invite', auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This team and player already have a pending offer' USING ERRCODE = '23505';
END;
$$;

-- A player asks to join a team. Returns the offer's id.
CREATE FUNCTION public.request_team(p_entry uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_player uuid := public.teaming_require_player();
  v_season uuid;
  v_settings public.season_registration_settings;
  v_id uuid;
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
  INSERT INTO public.team_offers (season_id, team_entry_id, player_id, direction, created_by)
  VALUES (v_season, p_entry, v_player, 'request', auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This team and player already have a pending offer' USING ERRCODE = '23505';
END;
$$;

-- Answers an offer: accept or decline by the side that received it (the player for an invite, the team's captain for a
-- request), or cancel by the side that made it. Accepting places the player. Returns the offer's new status and, when
-- accepted, the roster place.
CREATE FUNCTION public.respond_offer(p_offer uuid, p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_offer public.team_offers;
  v_is_player boolean;
  v_is_team boolean;
  v_allowed boolean;
  v_place uuid;
  v_status text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF p_action NOT IN ('accept', 'decline', 'cancel') THEN
    RAISE EXCEPTION 'Choose accept, decline or cancel' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_offer FROM public.team_offers WHERE id = p_offer FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer not found' USING ERRCODE = 'P0002'; END IF;
  v_is_player := COALESCE(v_offer.player_id = public.my_player_id(), false);
  v_is_team := COALESCE(public.is_dictator() OR public.is_captain_of(v_offer.team_entry_id), false);
  -- Which side may do what: the receiving side answers, the sending side cancels.
  v_allowed := CASE
      WHEN p_action = 'cancel' THEN (v_offer.direction = 'invite' AND v_is_team) OR (v_offer.direction = 'request' AND v_is_player)
      ELSE (v_offer.direction = 'invite' AND v_is_player) OR (v_offer.direction = 'request' AND v_is_team) END;
  IF NOT v_allowed THEN
    -- Someone else's offer and a missing one read the same.
    IF NOT (v_is_player OR v_is_team) THEN RAISE EXCEPTION 'Offer not found' USING ERRCODE = 'P0002'; END IF;
    RAISE EXCEPTION 'Only the other side can answer this offer' USING ERRCODE = '42501';
  END IF;
  PERFORM public.teaming_require_open(v_offer.season_id);
  IF v_offer.status <> 'pending' THEN
    RAISE EXCEPTION 'This offer is no longer open' USING ERRCODE = '22023';
  END IF;
  v_status := CASE p_action WHEN 'accept' THEN 'accepted' WHEN 'decline' THEN 'declined' ELSE 'cancelled' END;
  UPDATE public.team_offers SET status = v_status, decided_by = auth.uid(), decided_at = now() WHERE id = p_offer;
  IF p_action = 'accept' THEN
    v_place := public.teaming_place(v_offer.team_entry_id, v_offer.player_id, CASE v_offer.direction WHEN 'invite' THEN 'offer' ELSE 'request' END);
  END IF;
  RETURN jsonb_build_object('id', p_offer, 'status', v_status, 'membership_id', v_place, 'team_entry_id', v_offer.team_entry_id);
END;
$$;

-- A new join link. The raw token is returned once and never stored. Expires by default at the teaming deadline, or in
-- seven days when the season has none; at most 90 days ahead.
CREATE FUNCTION public.create_join_link(p_entry uuid, p_expires_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season uuid := public.teaming_require_captain(p_entry);
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires timestamptz;
  v_id uuid;
BEGIN
  v_expires := COALESCE(p_expires_at,
    (SELECT r.teaming_closes_at FROM public.season_registration_settings r WHERE r.season_id = v_season AND r.teaming_closes_at > now()),
    now() + interval '7 days');
  IF v_expires <= now() OR v_expires > now() + interval '90 days' THEN
    RAISE EXCEPTION 'A join link expires within 90 days' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.team_join_links (season_id, team_entry_id, token_hash, expires_at, created_by)
  VALUES (v_season, p_entry, public.join_token_hash(v_token), v_expires, auth.uid()) RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
END;
$$;

CREATE FUNCTION public.revoke_join_link(p_link uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_entry uuid;
BEGIN
  SELECT team_entry_id INTO v_entry FROM public.team_join_links WHERE id = p_link;
  IF NOT FOUND THEN RAISE EXCEPTION 'Join link not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.teaming_require_captain(v_entry);
  UPDATE public.team_join_links SET revoked_at = now() WHERE id = p_link AND revoked_at IS NULL;
END;
$$;

-- A captain releases a player who joined through an offer, a request or a join link, while teaming is open. A dictator
-- may release anyone at any time.
CREATE FUNCTION public.release_player(p_membership uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_place public.roster_memberships;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_place FROM public.roster_memberships WHERE id = p_membership;
  IF NOT FOUND THEN RAISE EXCEPTION 'Roster place not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.teaming_require_captain(v_place.team_entry_id);
  PERFORM 1 FROM public.team_entries WHERE id = v_place.team_entry_id FOR UPDATE;
  IF NOT public.is_dictator() THEN
    PERFORM public.teaming_require_open(v_place.season_id);
    IF v_place.joined_via IS DISTINCT FROM 'offer' AND v_place.joined_via IS DISTINCT FROM 'request' AND v_place.joined_via IS DISTINCT FROM 'link' THEN
      RAISE EXCEPTION 'Only a player who joined through an offer or a join link can be released by the captain' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.players p WHERE p.id = v_place.player_id AND p.user_id = auth.uid()) THEN
      RAISE EXCEPTION 'A captain cannot release themselves' USING ERRCODE = '22023';
    END IF;
  END IF;
  DELETE FROM public.roster_memberships WHERE id = p_membership;
END;
$$;

-- Player functions ------------------------------------------------------------------------------------------------

-- The caller's teaming in a season: their place, their offers, the window, and the teams they could ask.
CREATE FUNCTION public.my_team_offers(p_season uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_player uuid := public.my_player_id();
  v_settings public.season_registration_settings;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_settings FROM public.season_registration_settings WHERE season_id = p_season;
  RETURN jsonb_build_object(
    'player_id', v_player,
    'confirmed', EXISTS (SELECT 1 FROM public.player_applications a WHERE a.season_id = p_season AND a.player_id = v_player AND a.status = 'confirmed'),
    'window', jsonb_build_object('teaming_open', public.teaming_is_open(p_season), 'closes_at', v_settings.closes_at,
                'teaming_closes_at', v_settings.teaming_closes_at),
    'squad_min', COALESCE(v_settings.squad_min, 7), 'squad_max', COALESCE(v_settings.squad_max, 12),
    'place', (SELECT jsonb_build_object('membership_id', m.id, 'team_entry_id', m.team_entry_id, 'joined_via', m.joined_via,
                'team', t.name, 'short_name', t.short_name, 'logo_url', t.logo_url, 'team_color', t.team_color,
                'is_captain', EXISTS (SELECT 1 FROM public.captain_assignments ca WHERE ca.team_entry_id = m.team_entry_id AND ca.user_id = auth.uid()))
              FROM public.roster_memberships m JOIN public.team_entries e ON e.id = m.team_entry_id JOIN public.teams t ON t.id = e.team_id
              WHERE m.player_id = v_player AND m.season_id = p_season),
    'offers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', o.id, 'direction', o.direction, 'status', public.team_offer_status(o.status, o.season_id),
          'created_at', o.created_at, 'decided_at', o.decided_at, 'team_entry_id', o.team_entry_id,
          'team', t.name, 'short_name', t.short_name, 'logo_url', t.logo_url, 'team_color', t.team_color)
        ORDER BY (o.status = 'pending') DESC, o.created_at DESC)
      FROM public.team_offers o JOIN public.team_entries e ON e.id = o.team_entry_id JOIN public.teams t ON t.id = e.team_id
      WHERE o.player_id = v_player AND o.season_id = p_season), '[]'::jsonb),
    'teams', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('team_entry_id', e.id, 'team', t.name, 'short_name', t.short_name, 'logo_url', t.logo_url,
          'team_color', t.team_color, 'squad_count', (SELECT count(*) FROM public.roster_memberships m WHERE m.team_entry_id = e.id),
          'has_captain', EXISTS (SELECT 1 FROM public.captain_assignments ca WHERE ca.team_entry_id = e.id)) ORDER BY t.name)
      FROM public.team_entries e JOIN public.teams t ON t.id = e.team_id WHERE e.season_id = p_season), '[]'::jsonb));
END;
$$;

-- Pending invites waiting for the caller in open teaming windows: the account menu badge.
CREATE FUNCTION public.my_offer_count()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT count(*)::integer FROM public.team_offers o
  WHERE o.player_id = public.my_player_id() AND o.direction = 'invite' AND o.status = 'pending' AND public.teaming_is_open(o.season_id);
$$;

-- The caller leaves their team while teaming is open. The captain of the team entry cannot leave it.
CREATE FUNCTION public.leave_team(p_season uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_player uuid := public.teaming_require_player();
  v_place public.roster_memberships;
BEGIN
  SELECT * INTO v_place FROM public.roster_memberships WHERE player_id = v_player AND season_id = p_season;
  IF NOT FOUND THEN RAISE EXCEPTION 'You have no team this season' USING ERRCODE = 'P0002'; END IF;
  PERFORM 1 FROM public.team_entries WHERE id = v_place.team_entry_id FOR UPDATE;
  PERFORM public.teaming_require_open(p_season);
  IF EXISTS (SELECT 1 FROM public.captain_assignments ca WHERE ca.team_entry_id = v_place.team_entry_id AND ca.user_id = auth.uid()) THEN
    RAISE EXCEPTION 'A captain cannot leave their own team; ask a dictator' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.roster_memberships WHERE id = v_place.id;
END;
$$;

-- Join links ------------------------------------------------------------------------------------------------------

-- What a join link shows before signing in: the team, its crest, the division and the season. A revoked, expired or
-- unknown link, or one whose season is not public, gives only {"state": "unavailable"}. The token is never echoed.
CREATE FUNCTION public.join_link_preview(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object('state', 'active', 'team', t.name, 'short_name', t.short_name, 'logo_url', t.logo_url, 'team_color', t.team_color,
      'division', d.name, 'division_slug', d.slug, 'season', s.name, 'season_slug', s.slug, 'expires_at', l.expires_at,
      'teaming_open', public.teaming_is_open(s.id),
      'full', (SELECT count(*) FROM public.roster_memberships m WHERE m.team_entry_id = e.id)
              >= COALESCE((SELECT r.squad_max FROM public.season_registration_settings r WHERE r.season_id = s.id), 12))
    FROM public.team_join_links l
    JOIN public.team_entries e ON e.id = l.team_entry_id
    JOIN public.teams t ON t.id = e.team_id
    JOIN public.seasons s ON s.id = e.season_id AND s.visibility = 'public' AND s.archived_at IS NULL
    JOIN public.divisions d ON d.id = s.division_id AND d.visibility = 'public' AND d.archived_at IS NULL
    WHERE p_token ~ '^[0-9a-f]{64}$' AND l.token_hash = public.join_token_hash(p_token)
      AND l.revoked_at IS NULL AND l.expires_at > now()), jsonb_build_object('state', 'unavailable'));
$$;

-- The caller joins the link's team. Returns the roster place and the team.
CREATE FUNCTION public.use_join_link(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_player uuid := public.teaming_require_player();
  v_link public.team_join_links;
  v_place uuid;
BEGIN
  IF p_token IS NOT NULL AND p_token ~ '^[0-9a-f]{64}$' THEN
    SELECT * INTO v_link FROM public.team_join_links WHERE token_hash = public.join_token_hash(p_token);
  END IF;
  IF v_link.id IS NULL OR v_link.revoked_at IS NOT NULL OR v_link.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'This join link is no longer valid' USING ERRCODE = '22023';
  END IF;
  v_place := public.teaming_place(v_link.team_entry_id, v_player, 'link');
  RETURN jsonb_build_object('membership_id', v_place, 'team_entry_id', v_link.team_entry_id,
    'team', (SELECT t.name FROM public.team_entries e JOIN public.teams t ON t.id = e.team_id WHERE e.id = v_link.team_entry_id));
END;
$$;

-- Dictator functions ----------------------------------------------------------------------------------------------

-- Places a confirmed registrant on a team, on the dictator's explicit confirmation, at any time.
CREATE FUNCTION public.place_unplaced_player(p_player uuid, p_entry uuid, p_jersey_number integer DEFAULT NULL, p_position text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can place players' USING ERRCODE = '42501';
  END IF;
  IF p_jersey_number IS NOT NULL AND p_jersey_number NOT BETWEEN 0 AND 99 THEN
    RAISE EXCEPTION 'Jersey number must be between 0 and 99' USING ERRCODE = '22023';
  END IF;
  RETURN public.teaming_place(p_entry, p_player, 'dictator', p_jersey_number, p_position);
END;
$$;

-- The dictator's FUT save keyed by player, for a player with no roster place (update_rostered_player needs one).
CREATE FUNCTION public.update_player_card(p_player uuid, p_first_name text, p_last_name text, p_overall_rating integer, p_attributes jsonb)
RETURNS void LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can edit players' USING ERRCODE = '42501';
  END IF;
  IF char_length(btrim(COALESCE(p_first_name, ''))) NOT BETWEEN 1 AND 100 OR char_length(btrim(COALESCE(p_last_name, ''))) > 100 THEN
    RAISE EXCEPTION 'A first name (up to 100 characters) is required' USING ERRCODE = '22023';
  END IF;
  IF p_overall_rating IS NOT NULL AND p_overall_rating NOT BETWEEN 1 AND 99 THEN
    RAISE EXCEPTION 'Overall rating must be between 1 and 99' USING ERRCODE = '22023';
  END IF;
  UPDATE public.players
  SET first_name = btrim(p_first_name), last_name = btrim(COALESCE(p_last_name, '')),
      overall_rating = p_overall_rating, attributes = COALESCE(p_attributes, '{}'::jsonb)
  WHERE id = p_player;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.my_player_id(), public.teaming_require_open(uuid), public.teaming_is_open(uuid),
  public.team_offer_status(text, uuid), public.is_free_agent(uuid, uuid), public.public_player_card(uuid, uuid),
  public.teaming_place(uuid, uuid, text, integer, text), public.teaming_require_captain(uuid), public.teaming_require_player(),
  public.join_token_hash(text), public.free_agent_pool(uuid), public.my_captain_squads(), public.team_squad_board(uuid),
  public.invite_player(uuid, uuid), public.request_team(uuid), public.respond_offer(uuid, text), public.create_join_link(uuid, timestamptz),
  public.revoke_join_link(uuid), public.release_player(uuid), public.my_team_offers(uuid), public.my_offer_count(), public.leave_team(uuid),
  public.join_link_preview(text), public.use_join_link(text), public.place_unplaced_player(uuid, uuid, integer, text),
  public.update_player_card(uuid, text, text, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
-- The policy on team_offers calls these as the reader.
GRANT EXECUTE ON FUNCTION public.my_player_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.free_agent_pool(uuid), public.my_captain_squads(), public.team_squad_board(uuid),
  public.invite_player(uuid, uuid), public.request_team(uuid), public.respond_offer(uuid, text), public.create_join_link(uuid, timestamptz),
  public.revoke_join_link(uuid), public.release_player(uuid), public.my_team_offers(uuid), public.my_offer_count(), public.leave_team(uuid),
  public.use_join_link(text), public.place_unplaced_player(uuid, uuid, integer, text), public.update_player_card(uuid, text, text, integer, jsonb)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_link_preview(text) TO anon, authenticated;
