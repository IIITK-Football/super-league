-- Captain applications (D-12 point 3): a confirmed applicant asks to captain a returning team (one they captained or
-- played for in an earlier season of the division) or a new one, and a dictator approves a short list in one action.
--
--   * A request changes nothing else: no team, team entry, assignment, player or roster place.
--   * Approval, per request and atomically: create or reuse the team, create the season's team entry under the season's
--     team limit (max_teams, enforced here under a season lock), assign the captain with the D-03 rules and place the
--     captain on the roster. A retry returns the same result and changes nothing.
--   * A team entry that already has another captain is never transferred silently: the request needs review.
--   * A rejection leaves the player's own registration untouched.
--   * Requests are readable by their owner and dictators, written only through these functions, and audited.
--   * roster_memberships.joined_via records how a place was made (used by the teaming functions that follow); places
--     made before this migration keep null.
-- Additive: one table, one column and new functions; no existing function or row changes.

-- How a roster place was made ---------------------------------------------------------------------------------------

ALTER TABLE public.roster_memberships ADD COLUMN joined_via text
  CONSTRAINT roster_memberships_joined_via CHECK (joined_via IS NULL OR joined_via IN ('offer', 'request', 'link', 'dictator', 'captain'));
-- Every existing insert path is a dictator's; the teaming and captain functions name their own.
ALTER TABLE public.roster_memberships ALTER COLUMN joined_via SET DEFAULT 'dictator';
COMMENT ON COLUMN public.roster_memberships.joined_via IS 'How the place was made: offer (the player accepted an invite), request (the captain accepted the player''s request), link (join link), dictator, or captain (an approved captain request). Null for places made before it was recorded.';

-- Requests --------------------------------------------------------------------------------------------------------

CREATE TABLE public.captain_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES public.seasons(id),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  application_id uuid NOT NULL REFERENCES public.player_applications(id),
  -- A returning team, or a new name and short name: exactly one.
  team_id uuid REFERENCES public.teams(id),
  new_name text,
  new_short_name text,
  statement text CONSTRAINT captain_requests_statement_length CHECK (statement IS NULL OR char_length(statement) BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'pending'
    CONSTRAINT captain_requests_status CHECK (status IN ('pending', 'approved', 'rejected', 'needs_review')),
  -- Why a request needs review, or the dictator's reason for a rejection.
  reason text CONSTRAINT captain_requests_reason_length CHECK (reason IS NULL OR char_length(reason) <= 500),
  decided_by uuid,
  decided_at timestamptz,
  team_entry_id uuid REFERENCES public.team_entries(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT captain_requests_one_per_account UNIQUE (season_id, user_id),
  CONSTRAINT captain_requests_team_or_name CHECK ((team_id IS NULL) <> (new_name IS NULL)),
  CONSTRAINT captain_requests_new_team CHECK (new_name IS NULL OR (char_length(btrim(new_name)) BETWEEN 2 AND 60 AND new_short_name ~ '^[A-Z0-9]{2,5}$')),
  CONSTRAINT captain_requests_approved_entry CHECK (status <> 'approved' OR team_entry_id IS NOT NULL)
);
CREATE INDEX captain_requests_season_status_idx ON public.captain_requests (season_id, status);
COMMENT ON TABLE public.captain_requests IS 'An applicant''s request to captain a returning or new team in a season. Written only by request_captaincy, withdraw_captain_request and the dictator''s approve and reject functions.';

CREATE TRIGGER captain_requests_updated_at BEFORE UPDATE ON public.captain_requests FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER audit_captain_requests AFTER INSERT OR UPDATE OR DELETE ON public.captain_requests
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('id');

ALTER TABLE public.captain_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner and dictators read captain requests" ON public.captain_requests FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_dictator());
REVOKE ALL ON public.captain_requests FROM anon, public;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.captain_requests FROM authenticated, service_role;
GRANT SELECT ON public.captain_requests TO authenticated, service_role;

-- Helpers (never callable by a client) --------------------------------------------------------------------------------

-- The teams an account may ask to captain again: those it captained, or played for, in another season of the division.
CREATE FUNCTION public.captain_returning_teams(p_user uuid, p_season uuid)
RETURNS TABLE (team_id uuid, captained boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT e.team_id, bool_or(ca.id IS NOT NULL)
  FROM public.seasons cur
  JOIN public.seasons s ON s.division_id = cur.division_id AND s.id <> cur.id
  JOIN public.team_entries e ON e.season_id = s.id
  LEFT JOIN public.captain_assignments ca ON ca.team_entry_id = e.id AND ca.user_id = p_user
  LEFT JOIN public.roster_memberships m ON m.team_entry_id = e.id
    AND m.player_id = (SELECT p.id FROM public.players p WHERE p.user_id = p_user)
  WHERE cur.id = p_season AND (ca.id IS NOT NULL OR m.id IS NOT NULL)
  GROUP BY e.team_id;
$$;

-- A player's public career: every team entry of a public season they had a place on (and, when an account is given,
-- captained), newest first. Leaves out one season (the one being applied for).
CREATE FUNCTION public.public_career(p_player uuid, p_user uuid, p_exclude_season uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'season_id', s.id, 'season', s.name, 'division', d.name, 'team_id', t.id, 'team', t.name,
      'played', EXISTS (SELECT 1 FROM public.roster_memberships m WHERE m.team_entry_id = e.id AND m.player_id = p_player),
      'captain', p_user IS NOT NULL AND EXISTS (SELECT 1 FROM public.captain_assignments ca WHERE ca.team_entry_id = e.id AND ca.user_id = p_user))
    ORDER BY s.starts_on DESC NULLS LAST, s.sort_order DESC, s.created_at DESC), '[]'::jsonb)
  FROM public.team_entries e
  JOIN public.seasons s ON s.id = e.season_id AND s.visibility = 'public' AND s.archived_at IS NULL
  JOIN public.divisions d ON d.id = s.division_id AND d.visibility = 'public' AND d.archived_at IS NULL
  JOIN public.teams t ON t.id = e.team_id
  WHERE s.id IS DISTINCT FROM p_exclude_season
    AND (e.id IN (SELECT m.team_entry_id FROM public.roster_memberships m WHERE m.player_id = p_player)
         OR (p_user IS NOT NULL AND e.id IN (SELECT ca.team_entry_id FROM public.captain_assignments ca WHERE ca.user_id = p_user)));
$$;

-- The name a card shows.
CREATE FUNCTION public.player_card_name(p public.players)
RETURNS text LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT COALESCE(NULLIF(btrim(p.display_name), ''), NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), ''));
$$;

-- Applicant functions ---------------------------------------------------------------------------------------------

-- Asks (or changes a pending ask) to captain a returning team or a new one. Needs a confirmed registration, captain
-- applications on and registration open on the server clock. Returns the request's id.
CREATE FUNCTION public.request_captaincy(p_season uuid, p_team uuid, p_new_name text, p_new_short_name text, p_statement text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_settings public.season_registration_settings;
  v_app public.player_applications;
  v_req public.captain_requests;
  v_division uuid;
  v_name text := NULLIF(regexp_replace(btrim(COALESCE(p_new_name, '')), '\s+', ' ', 'g'), '');
  v_short text := NULLIF(upper(btrim(COALESCE(p_new_short_name, ''))), '');
  v_statement text := NULLIF(btrim(COALESCE(p_statement, '')), '');
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  v_settings := public.registration_require_open(p_season);
  IF NOT v_settings.captain_applications THEN
    RAISE EXCEPTION 'Captain applications are not open for this season' USING ERRCODE = '22023';
  END IF;
  -- The registration lock: a withdrawal and a request by the same account never interleave.
  PERFORM pg_advisory_xact_lock(hashtextextended('registration:' || p_season || v_user, 0));
  SELECT * INTO v_app FROM public.player_applications WHERE season_id = p_season AND user_id = v_user;
  IF NOT FOUND OR v_app.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Only a confirmed registration can ask to captain' USING ERRCODE = '22023';
  END IF;
  IF (p_team IS NULL) = (v_name IS NULL) THEN
    RAISE EXCEPTION 'Choose a returning team or name a new one' USING ERRCODE = '22023';
  END IF;
  IF v_statement IS NOT NULL AND char_length(v_statement) > 1000 THEN
    RAISE EXCEPTION 'Keep the statement to 1000 characters' USING ERRCODE = '22023';
  END IF;
  SELECT division_id INTO v_division FROM public.seasons WHERE id = p_season;
  IF p_team IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.captain_returning_teams(v_user, p_season) r WHERE r.team_id = p_team) THEN
      RAISE EXCEPTION 'You can ask to captain only a team you captained or played for' USING ERRCODE = '42501';
    END IF;
    v_short := NULL;
  ELSE
    IF char_length(v_name) NOT BETWEEN 2 AND 60 THEN
      RAISE EXCEPTION 'A team name needs 2 to 60 characters' USING ERRCODE = '22023';
    END IF;
    IF v_short IS NULL OR v_short !~ '^[A-Z0-9]{2,5}$' THEN
      RAISE EXCEPTION 'The short name is 2 to 5 letters or numbers' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.teams t JOIN public.team_entries e ON e.team_id = t.id JOIN public.seasons s ON s.id = e.season_id
               WHERE s.division_id = v_division AND lower(btrim(t.name)) = lower(v_name)) THEN
      RAISE EXCEPTION 'A team with this name has played in this division. Choose it as your returning team, or pick another name'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  SELECT * INTO v_req FROM public.captain_requests WHERE season_id = p_season AND user_id = v_user FOR UPDATE;
  IF FOUND AND v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Your captain request has already been decided' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.captain_requests AS r (season_id, user_id, application_id, team_id, new_name, new_short_name, statement)
  VALUES (p_season, v_user, v_app.id, p_team, v_name, v_short, v_statement)
  ON CONFLICT (season_id, user_id) DO UPDATE SET application_id = EXCLUDED.application_id, team_id = EXCLUDED.team_id,
    new_name = EXCLUDED.new_name, new_short_name = EXCLUDED.new_short_name, statement = EXCLUDED.statement
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Withdraws the caller's undecided request (pending or waiting for review).
CREATE FUNCTION public.withdraw_captain_request(p_season uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('registration:' || p_season || v_user, 0));
  DELETE FROM public.captain_requests WHERE season_id = p_season AND user_id = v_user AND status IN ('pending', 'needs_review');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You have no open captain request' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

-- The caller's request for a season, the returning teams they may choose, and whether captain applications are on.
CREATE FUNCTION public.my_captain_request(p_season uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'captain_applications', COALESCE((SELECT r.captain_applications FROM public.season_registration_settings r WHERE r.season_id = p_season), false),
    'request', (
      SELECT jsonb_build_object('id', c.id, 'status', c.status, 'reason', c.reason, 'statement', c.statement,
        'team_id', c.team_id, 'new_name', c.new_name, 'new_short_name', c.new_short_name,
        'team', CASE WHEN t.id IS NULL THEN NULL ELSE jsonb_build_object('id', t.id, 'name', t.name, 'short_name', t.short_name, 'logo_url', t.logo_url) END,
        'team_entry_id', c.team_entry_id, 'created_at', c.created_at, 'decided_at', c.decided_at)
      FROM public.captain_requests c LEFT JOIN public.teams t ON t.id = c.team_id
      WHERE c.season_id = p_season AND c.user_id = v_user),
    'choices', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('team_id', t.id, 'name', t.name, 'short_name', t.short_name, 'logo_url', t.logo_url,
        'team_color', t.team_color, 'captained', r.captained) ORDER BY t.name)
      FROM public.captain_returning_teams(v_user, p_season) r JOIN public.teams t ON t.id = r.team_id), '[]'::jsonb));
END;
$$;

-- Dictator functions ----------------------------------------------------------------------------------------------

-- Approves one request. Runs inside the caller's per-row block, so a refusal raised here undoes everything it did.
CREATE FUNCTION public.approve_captain_request_one(p_id uuid, p_season uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_req public.captain_requests;
  v_app public.player_applications;
  v_division uuid;
  v_team uuid;
  v_team_name text;
  v_entry uuid;
  v_captain uuid;
  v_place public.roster_memberships;
  v_max integer;
  v_count integer;
  v_jersey integer;
  v_review text;
BEGIN
  SELECT * INTO v_req FROM public.captain_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR (p_season IS NOT NULL AND v_req.season_id <> p_season) THEN
    RAISE EXCEPTION 'Captain request not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_req.status = 'approved' THEN
    -- A retry: the same result, nothing changed.
    RETURN jsonb_build_object('id', p_id, 'status', 'approved', 'team_entry_id', v_req.team_entry_id,
      'team_id', (SELECT e.team_id FROM public.team_entries e WHERE e.id = v_req.team_entry_id), 'retry', true);
  END IF;
  IF v_req.status = 'rejected' THEN
    RAISE EXCEPTION 'This request was rejected' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_app FROM public.player_applications WHERE id = v_req.application_id;
  IF v_app.status IS DISTINCT FROM 'confirmed' OR v_app.player_id IS NULL OR v_app.user_id <> v_req.user_id THEN
    RAISE EXCEPTION 'The applicant''s registration is no longer confirmed' USING ERRCODE = '22023';
  END IF;
  IF NOT public.season_is_writable(v_req.season_id) THEN
    RAISE EXCEPTION 'A captain cannot be assigned in a completed or archived season' USING ERRCODE = '22023';
  END IF;
  -- One approval at a time per season: the team limit and new team names are decided under this lock.
  SELECT division_id INTO v_division FROM public.seasons WHERE id = v_req.season_id FOR NO KEY UPDATE;

  -- The team: the returning one, or the new name unless a team of that name has played in the division meanwhile.
  IF v_req.team_id IS NOT NULL THEN
    v_team := v_req.team_id;
    SELECT name INTO v_team_name FROM public.teams WHERE id = v_team;
  ELSE
    v_team_name := v_req.new_name;
    SELECT t.id INTO v_team FROM public.teams t JOIN public.team_entries e ON e.team_id = t.id JOIN public.seasons s ON s.id = e.season_id
    WHERE s.division_id = v_division AND lower(btrim(t.name)) = lower(btrim(v_req.new_name)) LIMIT 1;
    IF FOUND THEN
      v_review := 'A team with this name already plays in this division';
    END IF;
  END IF;

  IF v_review IS NULL AND v_team IS NOT NULL THEN
    SELECT id INTO v_entry FROM public.team_entries WHERE team_id = v_team AND season_id = v_req.season_id;
    IF v_entry IS NOT NULL THEN
      SELECT user_id INTO v_captain FROM public.captain_assignments WHERE team_entry_id = v_entry;
      IF v_captain IS NOT NULL AND v_captain <> v_req.user_id THEN
        v_review := 'This team already has a captain for the season';
      END IF;
    END IF;
  END IF;
  IF v_review IS NULL THEN
    SELECT * INTO v_place FROM public.roster_memberships WHERE player_id = v_app.player_id AND season_id = v_req.season_id;
    IF FOUND AND v_place.team_entry_id IS DISTINCT FROM v_entry THEN
      v_review := 'The applicant already has a place on another team this season';
    END IF;
  END IF;
  IF v_review IS NOT NULL THEN
    -- Never a silent transfer: the dictator looks at it.
    UPDATE public.captain_requests SET status = 'needs_review', reason = v_review WHERE id = p_id;
    RETURN jsonb_build_object('id', p_id, 'status', 'needs_review', 'reason', v_review);
  END IF;

  IF v_team IS NULL THEN
    INSERT INTO public.teams (name, short_name) VALUES (v_req.new_name, v_req.new_short_name) RETURNING id INTO v_team;
  END IF;
  IF v_entry IS NULL THEN
    SELECT max_teams INTO v_max FROM public.season_registration_settings WHERE season_id = v_req.season_id;
    SELECT count(*) INTO v_count FROM public.team_entries WHERE season_id = v_req.season_id;
    IF v_max IS NOT NULL AND v_count >= v_max THEN
      RAISE EXCEPTION 'The season already has its limit of % teams', v_max USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.team_entries (team_id, season_id) VALUES (v_team, v_req.season_id) RETURNING id INTO v_entry;
  END IF;
  -- D-03: one captain per entry, the captain grant added with the assignment, audited.
  PERFORM public.assign_captain(v_entry, v_req.user_id, false);
  IF v_place.id IS NULL THEN
    v_jersey := v_app.jersey;
    IF EXISTS (SELECT 1 FROM public.roster_memberships WHERE team_entry_id = v_entry AND jersey_number = v_jersey) THEN v_jersey := NULL; END IF;
    INSERT INTO public.roster_memberships (player_id, team_entry_id, season_id, jersey_number, position, joined_via)
    VALUES (v_app.player_id, v_entry, v_req.season_id, v_jersey, v_app.positions[1], 'captain');
  END IF;
  UPDATE public.captain_requests SET status = 'approved', reason = NULL, team_entry_id = v_entry, decided_by = auth.uid(), decided_at = now()
  WHERE id = p_id;
  RETURN jsonb_build_object('id', p_id, 'status', 'approved', 'team_entry_id', v_entry, 'team_id', v_team, 'team', v_team_name);
END;
$$;

-- The messages a per-row result may carry: our own refusals. Anything else is reported without its details.
CREATE FUNCTION public.captain_request_refusal(p_id uuid, p_state text, p_message text)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT jsonb_build_object('id', p_id, 'status', CASE WHEN p_state = 'P0002' THEN 'not_found' ELSE 'refused' END,
    'reason', CASE WHEN p_state IN ('22023', 'P0002', '23505', '23514', '42501') THEN p_message ELSE 'This request could not be approved' END);
$$;

-- Approves a short list. Each request is decided in its own block, so one refusal leaves the others; the result has a
-- row per request: approved (with the team entry), needs_review (with the reason), refused or not_found.
CREATE FUNCTION public.approve_captain_requests(p_ids uuid[], p_season uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_id uuid;
  v_result jsonb;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can approve captains' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(cardinality(p_ids), 0) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Choose 1 to 200 requests' USING ERRCODE = '22023';
  END IF;
  FOR v_id IN SELECT u.id FROM unnest(p_ids) WITH ORDINALITY AS u(id, n) WHERE u.id IS NOT NULL GROUP BY u.id ORDER BY min(u.n) LOOP
    BEGIN
      v_result := public.approve_captain_request_one(v_id, p_season);
    EXCEPTION WHEN OTHERS THEN
      v_result := public.captain_request_refusal(v_id, SQLSTATE, SQLERRM);
    END;
    v_results := v_results || jsonb_build_array(v_result);
  END LOOP;
  RETURN v_results;
END;
$$;

-- Rejects requests with an optional reason. The applicant's registration is not touched. An approved request is
-- refused (revoke the captain instead); a rejected one stays rejected.
CREATE FUNCTION public.reject_captain_requests(p_ids uuid[], p_reason text DEFAULT NULL, p_season uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_id uuid;
  v_req public.captain_requests;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can reject captain requests' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(cardinality(p_ids), 0) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Choose 1 to 200 requests' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NOT NULL AND char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Keep the reason to 500 characters' USING ERRCODE = '22023';
  END IF;
  FOR v_id IN SELECT u.id FROM unnest(p_ids) WITH ORDINALITY AS u(id, n) WHERE u.id IS NOT NULL GROUP BY u.id ORDER BY min(u.n) LOOP
    SELECT * INTO v_req FROM public.captain_requests WHERE id = v_id FOR UPDATE;
    IF NOT FOUND OR (p_season IS NOT NULL AND v_req.season_id <> p_season) THEN
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'not_found', 'reason', 'Captain request not found'));
    ELSIF v_req.status = 'approved' THEN
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'refused', 'reason', 'This request was approved; revoke the captain instead'));
    ELSE
      IF v_req.status <> 'rejected' THEN
        UPDATE public.captain_requests SET status = 'rejected', reason = v_reason, decided_by = auth.uid(), decided_at = now() WHERE id = v_id;
      END IF;
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'rejected'));
    END IF;
  END LOOP;
  RETURN v_results;
END;
$$;

-- The season's captain requests for the dictator's short list: the team proposed, the applicant, and their public
-- history (past teams and past captaincies). Undecided first, then newest.
CREATE FUNCTION public.captain_request_list(p_season uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can see captain requests' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', c.id, 'status', c.status, 'reason', c.reason, 'statement', c.statement, 'created_at', c.created_at,
      'decided_at', c.decided_at, 'team_entry_id', c.team_entry_id,
      'team', CASE WHEN t.id IS NULL
        THEN jsonb_build_object('new', true, 'name', c.new_name, 'short_name', c.new_short_name)
        ELSE jsonb_build_object('new', false, 'id', t.id, 'name', t.name, 'short_name', t.short_name, 'logo_url', t.logo_url,
          -- The current captain of the team's entry this season, when it already has one.
          'captain_user_id', (SELECT ca.user_id FROM public.team_entries e JOIN public.captain_assignments ca ON ca.team_entry_id = e.id
                              WHERE e.team_id = t.id AND e.season_id = c.season_id)) END,
      'applicant', jsonb_build_object('user_id', c.user_id, 'player_id', a.player_id, 'name', public.player_card_name(p),
        'legal_name', a.legal_name, 'application_status', a.status, 'image_url', p.image_url, 'overall_rating', p.overall_rating),
      'history', public.public_career(a.player_id, c.user_id, c.season_id))
      ORDER BY (c.status IN ('pending', 'needs_review')) DESC, c.created_at DESC)
    FROM public.captain_requests c
    JOIN public.player_applications a ON a.id = c.application_id
    LEFT JOIN public.players p ON p.id = a.player_id
    LEFT JOIN public.teams t ON t.id = c.team_id
    WHERE c.season_id = p_season), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.captain_returning_teams(uuid, uuid), public.public_career(uuid, uuid, uuid),
  public.player_card_name(public.players), public.approve_captain_request_one(uuid, uuid), public.captain_request_refusal(uuid, text, text),
  public.request_captaincy(uuid, uuid, text, text, text), public.withdraw_captain_request(uuid), public.my_captain_request(uuid),
  public.approve_captain_requests(uuid[], uuid), public.reject_captain_requests(uuid[], text, uuid), public.captain_request_list(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_captaincy(uuid, uuid, text, text, text), public.withdraw_captain_request(uuid),
  public.my_captain_request(uuid), public.approve_captain_requests(uuid[], uuid), public.reject_captain_requests(uuid[], text, uuid),
  public.captain_request_list(uuid) TO authenticated;
