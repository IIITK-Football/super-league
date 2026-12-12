-- The referee role (owner decision 2026-12-12): a sixth independent grant that runs a match's clock and books players,
-- and nothing else.
--
-- * user_roles accepts 'referee'. Like a scorer, a referee acts only through an assignment: referee_assignments holds
--   one match or one season, with an optional expiry, and only a dictator writes it (assign_referee, revoke_referee).
--   The grant goes with the last assignment that can still act.
-- * can_referee(match): a dictator, or a referee with a live assignment to the match or its season.
-- * match_clock (the clock's one writer) and claim_match_action (the offline replay claim) accept a referee too.
-- * match_events: two more policies let a referee insert and correct (or void) yellow and red cards only. The check keeps
--   the kind a card, so a referee can never turn a card into a goal or touch any other event. There is no matches
--   policy for a referee: the clock changes the match only through match_clock.
-- Nothing existing changes for scorers, dictators or anyone else.

-- The grant -----------------------------------------------------------------------------------------------------------
ALTER TABLE public.user_roles DROP CONSTRAINT user_roles_role_check;
ALTER TABLE public.user_roles ADD CONSTRAINT user_roles_role_check CHECK (role IN ('captain', 'scorer', 'referee', 'editor', 'dictator'));
COMMENT ON TABLE public.user_roles IS 'Independent role grants (captain, scorer, referee, editor, dictator). A normal user has none. Captain, scorer and referee powers also need an assignment.';

-- Assignments ---------------------------------------------------------------------------------------------------------
CREATE TABLE public.referee_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  season_id uuid REFERENCES public.seasons(id) ON DELETE CASCADE,
  match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE,
  expires_at timestamptz,
  assigned_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referee_assignments_one_scope CHECK (num_nonnulls(season_id, match_id) = 1)
);
CREATE UNIQUE INDEX referee_assignments_season_key ON public.referee_assignments (user_id, season_id) WHERE season_id IS NOT NULL;
CREATE UNIQUE INDEX referee_assignments_match_key ON public.referee_assignments (user_id, match_id) WHERE match_id IS NOT NULL;
CREATE INDEX referee_assignments_match_idx ON public.referee_assignments (match_id) WHERE match_id IS NOT NULL;
CREATE INDEX referee_assignments_season_idx ON public.referee_assignments (season_id) WHERE season_id IS NOT NULL;
COMMENT ON TABLE public.referee_assignments IS 'A referee''s scope: every match of one season, or one match, with an optional expiry. A referee runs the clock and books cards only.';

ALTER TABLE public.referee_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own or dictator referee assignments" ON public.referee_assignments FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_dictator());
CREATE POLICY "Dictators manage referee assignments" ON public.referee_assignments TO authenticated
  USING (public.is_dictator()) WITH CHECK (public.is_dictator());
REVOKE ALL ON public.referee_assignments FROM anon;
REVOKE TRUNCATE ON public.referee_assignments FROM authenticated;

CREATE TRIGGER audit_referee_assignments AFTER INSERT OR UPDATE OR DELETE ON public.referee_assignments
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

-- Access --------------------------------------------------------------------------------------------------------------
-- A dictator, or a referee with the grant and an unexpired assignment to the match or its season.
CREATE FUNCTION public.can_referee(p_match uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
SET row_security TO 'off'
AS $$
  SELECT public.is_dictator() OR (
    public.has_role('referee') AND EXISTS (
      SELECT 1 FROM public.referee_assignments ra JOIN public.matches m ON m.id = p_match
      WHERE ra.user_id = auth.uid() AND (ra.expires_at IS NULL OR ra.expires_at > now())
        AND (ra.match_id = m.id OR ra.season_id = m.season_id)))
$$;

-- Every match the caller referees (their live assignments), as match rows so the API embeds teams and season.
CREATE FUNCTION public.my_refereed_matches()
RETURNS SETOF public.matches
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
SET row_security TO 'off'
AS $$
  SELECT m.* FROM public.matches m
  WHERE m.id IN (
    SELECT mm.id FROM public.referee_assignments ra
    JOIN public.matches mm ON mm.id = ra.match_id OR mm.season_id = ra.season_id
    WHERE public.has_role('referee') AND ra.user_id = auth.uid() AND (ra.expires_at IS NULL OR ra.expires_at > now()))
$$;

REVOKE ALL ON FUNCTION public.can_referee(uuid), public.my_refereed_matches() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_referee(uuid), public.my_refereed_matches() TO authenticated, service_role;

-- Dictator-only assignment, the same rules as assign_scorer / revoke_scorer.
CREATE FUNCTION public.assign_referee(p_user uuid, p_season uuid, p_match uuid, p_expires_at timestamptz DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can assign referees' USING ERRCODE = '42501';
  END IF;
  IF num_nonnulls(p_season, p_match) <> 1 THEN
    RAISE EXCEPTION 'Choose either a season or one match' USING ERRCODE = '22023';
  END IF;
  IF p_expires_at IS NOT NULL AND p_expires_at <= now() THEN
    RAISE EXCEPTION 'The expiry must be in the future' USING ERRCODE = '22023';
  END IF;
  BEGIN
    INSERT INTO public.referee_assignments (user_id, season_id, match_id, expires_at)
    VALUES (p_user, p_season, p_match, p_expires_at) RETURNING id INTO v_id;
    INSERT INTO public.user_roles (user_id, role, granted_by) VALUES (p_user, 'referee', auth.uid()) ON CONFLICT DO NOTHING;
  EXCEPTION
    WHEN unique_violation THEN
      RAISE EXCEPTION 'This referee already has that assignment' USING ERRCODE = '23505';
    WHEN foreign_key_violation THEN
      RAISE EXCEPTION 'Account, season or match not found' USING ERRCODE = 'P0002';
  END;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.revoke_referee(p_assignment uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  v_user uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can revoke referees' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.referee_assignments WHERE id = p_assignment RETURNING user_id INTO v_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment not found' USING ERRCODE = 'P0002';
  END IF;
  -- The grant goes with the last assignment that can still act.
  IF NOT EXISTS (SELECT 1 FROM public.referee_assignments WHERE user_id = v_user AND (expires_at IS NULL OR expires_at > now())) THEN
    DELETE FROM public.user_roles WHERE user_id = v_user AND role = 'referee';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_referee(uuid, uuid, uuid, timestamptz), public.revoke_referee(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_referee(uuid, uuid, uuid, timestamptz), public.revoke_referee(uuid) TO authenticated, service_role;

-- Cards: a referee inserts and corrects yellow and red cards only ------------------------------------------------------
CREATE POLICY "Referees book cards" ON public.match_events FOR INSERT TO authenticated
  WITH CHECK (kind IN ('yellow', 'red') AND public.can_referee(match_id));
CREATE POLICY "Referees correct cards" ON public.match_events FOR UPDATE TO authenticated
  USING (kind IN ('yellow', 'red') AND public.can_referee(match_id))
  WITH CHECK (kind IN ('yellow', 'red') AND public.can_referee(match_id));

-- The offline replay claim: a referee's phone queues its actions too ----------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_match_action(p_action_id uuid, p_match uuid, p_action text, p_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_row public.match_action_receipts;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.can_score(p_match) OR public.can_referee(p_match)) THEN
    RAISE EXCEPTION 'You are not assigned to score this match' USING ERRCODE = '42501';
  END IF;
  IF p_action_id IS NULL OR p_action IS NULL OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'An action id, action and request hash are required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.match_action_receipts (action_id, match_id, user_id, action, request_hash)
  VALUES (p_action_id, p_match, auth.uid(), p_action, p_hash)
  ON CONFLICT (action_id) DO NOTHING;
  IF FOUND THEN
    RETURN jsonb_build_object('state', 'new');
  END IF;

  SELECT * INTO v_row FROM public.match_action_receipts WHERE action_id = p_action_id FOR UPDATE;
  IF v_row.user_id <> auth.uid() OR v_row.match_id <> p_match OR v_row.action <> p_action OR v_row.request_hash <> p_hash THEN
    RETURN jsonb_build_object('state', 'mismatch');
  END IF;
  IF v_row.applied_at IS NOT NULL THEN
    RETURN jsonb_build_object('state', 'replay', 'response', v_row.response);
  END IF;
  IF v_row.claimed_at < now() - interval '2 minutes' THEN
    UPDATE public.match_action_receipts SET claimed_at = now() WHERE action_id = p_action_id;
    RETURN jsonb_build_object('state', 'new');
  END IF;
  RETURN jsonb_build_object('state', 'busy');
END;
$$;

-- The clock: a referee runs it as a scorer does (same steps, same rules) ------------------------------------------------
DO $$
DECLARE
  v_def text;
BEGIN
  v_def := pg_get_functiondef('public.match_clock(uuid, text, jsonb, timestamptz)'::regprocedure);
  IF position('IF NOT public.can_score(p_match) THEN' IN v_def) = 0 THEN
    RAISE EXCEPTION 'match_clock no longer starts with the can_score check; refusing to rewrite it';
  END IF;
  v_def := replace(v_def, 'IF NOT public.can_score(p_match) THEN',
    'IF NOT (public.can_score(p_match) OR public.can_referee(p_match)) THEN');
  v_def := replace(v_def, 'Only a dictator or this match''''s scorer runs its clock',
    'Only a dictator or this match''''s scorer or referee runs its clock');
  EXECUTE v_def;
END;
$$;
