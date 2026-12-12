-- Offline scoring receipts and account-bound scorer invitations.
--
-- 1. match_action_receipts: a scorer's phone queues live-route actions while offline and replays them when it
--    reconnects. Each action carries a stable id chosen on the phone. The Worker claims the id before it applies the
--    action and stores the answer after, so a retry or a duplicate delivery returns the stored answer and changes
--    nothing. The same id with different content is refused. Read and written only through the functions below; the
--    caller and their scoring access are checked on every claim.
-- 2. scorer_invitations: a dictator makes an expiring link that grants one verified account a scorer assignment for one
--    season or one match. Only that account, signed in, can accept it, once. The raw token is returned once and only
--    its SHA-256 is kept. Creation, revocation and acceptance are in the audit history.

-- Receipts -----------------------------------------------------------------------------------------------------------
CREATE TABLE public.match_action_receipts (
  action_id uuid PRIMARY KEY,
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL CONSTRAINT match_action_receipts_action CHECK (action ~ '^[a-z_]{1,40}$'),
  request_hash text NOT NULL CONSTRAINT match_action_receipts_hash CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  response jsonb,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz
);
CREATE INDEX match_action_receipts_match_idx ON public.match_action_receipts (match_id);
COMMENT ON TABLE public.match_action_receipts IS 'One row per live-route action id: its claim and, once applied, the answer a replay returns. Written only by claim_match_action, finish_match_action and release_match_action.';
ALTER TABLE public.match_action_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.match_action_receipts FROM PUBLIC, anon, authenticated;

-- Claim an action id. The answer:
--   {"state": "new"}                       apply the action, then finish (or release on failure)
--   {"state": "replay", "response": {...}}  already applied: return this answer and apply nothing
--   {"state": "mismatch"}                   the id holds a different action, another match or another account
--   {"state": "busy"}                       another delivery of the same action is being applied right now
-- A claim left unfinished for two minutes (the Worker stopped part way) can be taken over by the same caller.
CREATE FUNCTION public.claim_match_action(p_action_id uuid, p_match uuid, p_action text, p_hash text)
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
  IF NOT public.can_score(p_match) THEN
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

-- Store the answer of an applied action, so a replay returns it.
CREATE FUNCTION public.finish_match_action(p_action_id uuid, p_response jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  UPDATE public.match_action_receipts SET response = p_response, applied_at = now()
  WHERE action_id = p_action_id AND user_id = auth.uid() AND applied_at IS NULL;
END;
$$;

-- Give up a claim whose action was refused or failed, so a later delivery is judged afresh.
CREATE FUNCTION public.release_match_action(p_action_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  DELETE FROM public.match_action_receipts WHERE action_id = p_action_id AND user_id = auth.uid() AND applied_at IS NULL;
END;
$$;

-- Invitations --------------------------------------------------------------------------------------------------------
CREATE TABLE public.scorer_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- hex SHA-256 of the token; the token itself is never stored.
  token_hash text NOT NULL CONSTRAINT scorer_invitations_hash UNIQUE CONSTRAINT scorer_invitations_hash_format CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  season_id uuid REFERENCES public.seasons(id) ON DELETE CASCADE,
  match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE,
  assignment_expires_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  assignment_id uuid REFERENCES public.scorer_assignments(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT scorer_invitations_one_scope CHECK (num_nonnulls(season_id, match_id) = 1),
  CONSTRAINT scorer_invitations_not_both CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX scorer_invitations_user_idx ON public.scorer_invitations (user_id);
CREATE INDEX scorer_invitations_season_idx ON public.scorer_invitations (season_id) WHERE season_id IS NOT NULL;
CREATE INDEX scorer_invitations_match_idx ON public.scorer_invitations (match_id) WHERE match_id IS NOT NULL;
COMMENT ON TABLE public.scorer_invitations IS 'Expiring scorer invitations bound to one verified account and one season or match. Only a hash of each token is kept; written only through the invitation functions.';

ALTER TABLE public.scorer_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scorer_invitations FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, user_id, season_id, match_id, assignment_expires_at, expires_at, created_by, created_at, consumed_at,
  assignment_id, revoked_at, revoked_by) ON public.scorer_invitations TO authenticated;
CREATE POLICY "Dictators and the invited account read scorer invitations" ON public.scorer_invitations FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_dictator());

CREATE TRIGGER audit_scorer_invitations AFTER INSERT OR UPDATE OR DELETE ON public.scorer_invitations
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('id', 'token_hash');

CREATE FUNCTION public.scorer_invite_hash(p_token text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path TO ''
AS $$
  SELECT encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

-- A new invitation. Dictators only; the account must have a confirmed email. The raw token is returned once.
CREATE FUNCTION public.create_scorer_invitation(p_user uuid, p_season uuid, p_match uuid,
  p_expires_at timestamptz DEFAULT NULL, p_assignment_expires_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires timestamptz := COALESCE(p_expires_at, now() + interval '7 days');
  v_id uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can invite scorers' USING ERRCODE = '42501';
  END IF;
  IF num_nonnulls(p_season, p_match) <> 1 THEN
    RAISE EXCEPTION 'Choose either a season or one match' USING ERRCODE = '22023';
  END IF;
  IF v_expires <= now() OR v_expires > now() + interval '30 days' THEN
    RAISE EXCEPTION 'An invitation expires within 30 days' USING ERRCODE = '22023';
  END IF;
  IF p_assignment_expires_at IS NOT NULL AND p_assignment_expires_at <= now() THEN
    RAISE EXCEPTION 'The scoring access must end in the future' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user AND u.email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Invite a verified account' USING ERRCODE = '22023';
  END IF;
  IF p_season IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.seasons s WHERE s.id = p_season) THEN
    RAISE EXCEPTION 'Season not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_match IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.matches m WHERE m.id = p_match) THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.scorer_invitations (token_hash, user_id, season_id, match_id, assignment_expires_at, expires_at)
  VALUES (public.scorer_invite_hash(v_token), p_user, p_season, p_match, p_assignment_expires_at, v_expires)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
END;
$$;

CREATE FUNCTION public.revoke_scorer_invitation(p_invitation uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can revoke invitations' USING ERRCODE = '42501';
  END IF;
  UPDATE public.scorer_invitations SET revoked_at = now(), revoked_by = auth.uid()
  WHERE id = p_invitation AND consumed_at IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.scorer_invitations WHERE id = p_invitation) THEN
      RAISE EXCEPTION 'This invitation was already used or revoked' USING ERRCODE = '55000';
    END IF;
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

-- The state of an invitation for its link, with what it grants. Signed out, or as another account, it says only that
-- an account is expected (a masked email), never whose. Unknown tokens give {"state": "unavailable"}.
CREATE FUNCTION public.scorer_invitation_preview(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v public.scorer_invitations;
  v_email text;
  v_scope jsonb;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('state', 'unavailable');
  END IF;
  SELECT * INTO v FROM public.scorer_invitations WHERE token_hash = public.scorer_invite_hash(p_token);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('state', 'unavailable');
  END IF;
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v.user_id;
  IF v.match_id IS NOT NULL THEN
    SELECT jsonb_build_object('kind', 'match', 'match_id', m.id, 'date', m.date,
      'home', h.name, 'away', a.name, 'season', s.name, 'division', d.name)
    INTO v_scope
    FROM public.matches m
    LEFT JOIN public.teams h ON h.id = m.home_team_id
    LEFT JOIN public.teams a ON a.id = m.away_team_id
    LEFT JOIN public.seasons s ON s.id = m.season_id
    LEFT JOIN public.divisions d ON d.id = s.division_id
    WHERE m.id = v.match_id;
  ELSE
    SELECT jsonb_build_object('kind', 'season', 'season_id', s.id, 'season', s.name, 'division', d.name)
    INTO v_scope
    FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
    WHERE s.id = v.season_id;
  END IF;
  RETURN jsonb_build_object(
    'state', CASE WHEN v.revoked_at IS NOT NULL THEN 'revoked' WHEN v.consumed_at IS NOT NULL THEN 'consumed'
                  WHEN v.expires_at <= now() THEN 'expired' ELSE 'open' END,
    'expires_at', v.expires_at,
    'scope', v_scope,
    'for_email', CASE WHEN v_email IS NULL THEN NULL
                      ELSE left(v_email, 1) || '•••' || substring(v_email FROM position('@' IN v_email)) END,
    'is_for_you', auth.uid() IS NOT NULL AND auth.uid() = v.user_id);
END;
$$;

-- Accept an invitation as the signed-in account. The answer's state is one of accepted, wrong_account, expired,
-- consumed, revoked or unavailable; only "accepted" changes anything: the scoped assignment (kept if it already
-- exists) and the scorer role, and the invitation is marked used. No other power is granted.
CREATE FUNCTION public.accept_scorer_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v public.scorer_invitations;
  v_assignment uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('state', 'unavailable');
  END IF;
  SELECT * INTO v FROM public.scorer_invitations WHERE token_hash = public.scorer_invite_hash(p_token) FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('state', 'unavailable');
  END IF;
  IF v.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('state', 'revoked'); END IF;
  IF v.consumed_at IS NOT NULL THEN RETURN jsonb_build_object('state', 'consumed'); END IF;
  IF v.expires_at <= now() THEN RETURN jsonb_build_object('state', 'expired'); END IF;
  IF v.user_id <> auth.uid() THEN RETURN jsonb_build_object('state', 'wrong_account'); END IF;

  SELECT sa.id INTO v_assignment FROM public.scorer_assignments sa
  WHERE sa.user_id = v.user_id
    AND ((v.season_id IS NOT NULL AND sa.season_id = v.season_id) OR (v.match_id IS NOT NULL AND sa.match_id = v.match_id));
  IF v_assignment IS NULL THEN
    INSERT INTO public.scorer_assignments (user_id, season_id, match_id, expires_at, assigned_by)
    VALUES (v.user_id, v.season_id, v.match_id, v.assignment_expires_at, v.created_by)
    RETURNING id INTO v_assignment;
  ELSE
    -- An earlier assignment to the same scope that has lapsed is renewed to what this invitation grants.
    UPDATE public.scorer_assignments SET expires_at = v.assignment_expires_at
    WHERE id = v_assignment AND expires_at IS NOT NULL AND expires_at <= now();
  END IF;
  INSERT INTO public.user_roles (user_id, role, granted_by) VALUES (v.user_id, 'scorer', v.created_by) ON CONFLICT DO NOTHING;
  UPDATE public.scorer_invitations SET consumed_at = now(), assignment_id = v_assignment WHERE id = v.id;
  RETURN jsonb_build_object('state', 'accepted', 'assignment_id', v_assignment, 'season_id', v.season_id, 'match_id', v.match_id);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_match_action(uuid, uuid, text, text), public.finish_match_action(uuid, jsonb),
  public.release_match_action(uuid), public.scorer_invite_hash(text),
  public.create_scorer_invitation(uuid, uuid, uuid, timestamptz, timestamptz), public.revoke_scorer_invitation(uuid),
  public.scorer_invitation_preview(text), public.accept_scorer_invitation(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_match_action(uuid, uuid, text, text), public.finish_match_action(uuid, jsonb),
  public.release_match_action(uuid), public.create_scorer_invitation(uuid, uuid, uuid, timestamptz, timestamptz),
  public.revoke_scorer_invitation(uuid), public.accept_scorer_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scorer_invitation_preview(text) TO anon, authenticated;
