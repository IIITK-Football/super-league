-- Returning applicants send a player match before filling the registration form. The same Review
-- queue handles the match, while the application stays a draft until the linked player registers.
CREATE FUNCTION public.request_registration_match(
  p_season uuid, p_player uuid DEFAULT NULL, p_previous_season text DEFAULT NULL, p_team text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_application uuid;
  v_status text;
  v_request uuid;
  v_previous text := btrim(COALESCE(p_previous_season, ''));
  v_team text := btrim(COALESCE(p_team, ''));
  v_details jsonb := jsonb_build_object('pre_registration', true);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user AND email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Verify your email before requesting a player match' USING ERRCODE = '42501';
  END IF;
  PERFORM public.registration_require_open(p_season);
  PERFORM pg_advisory_xact_lock(hashtextextended('registration:' || p_season || v_user, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('registration-player-match:' || v_user, 0));

  IF EXISTS (SELECT 1 FROM public.players WHERE user_id = v_user) OR public.registration_legacy_hint() THEN
    RAISE EXCEPTION 'This account already has a player match' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO v_request FROM public.application_identity_requests
  WHERE user_id = v_user AND kind = 'played_before' AND status = 'open';
  IF FOUND THEN RETURN v_request; END IF;

  IF p_player IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.players WHERE id = p_player AND user_id IS NULL) THEN
      RAISE EXCEPTION 'That player is not available to claim' USING ERRCODE = '22023';
    END IF;
    v_details := v_details || jsonb_build_object('player_id', p_player);
  ELSE
    IF char_length(v_previous) NOT BETWEEN 1 AND 40 OR char_length(v_team) NOT BETWEEN 1 AND 80 THEN
      RAISE EXCEPTION 'Enter the season and team you played for' USING ERRCODE = '22023';
    END IF;
    v_details := v_details || jsonb_build_object('season', v_previous, 'team', v_team);
  END IF;

  SELECT id, status INTO v_application, v_status FROM public.player_applications
  WHERE season_id = p_season AND user_id = v_user;
  IF v_status IN ('review', 'confirmed') THEN
    RAISE EXCEPTION 'This account already has a registration for this season' USING ERRCODE = '22023';
  END IF;
  IF v_application IS NULL THEN
    INSERT INTO public.player_applications (season_id, user_id) VALUES (p_season, v_user) RETURNING id INTO v_application;
  END IF;
  INSERT INTO public.application_identity_requests (application_id, user_id, kind, details)
  VALUES (v_application, v_user, 'played_before', v_details)
  RETURNING id INTO v_request;
  RETURN v_request;
END;
$$;
REVOKE ALL ON FUNCTION public.request_registration_match(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_registration_match(uuid, uuid, text, text) TO authenticated;

-- Block requests from a stale form or a direct submission while the account's claim is open.
CREATE FUNCTION public.registration_match_pending()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.status = 'draft' AND NEW.draft IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('registration-player-match:' || NEW.user_id, 0));
  IF EXISTS (
    SELECT 1 FROM public.application_identity_requests
    WHERE user_id = NEW.user_id AND kind = 'played_before'
      AND details @> '{"pre_registration":true}'
      AND (status = 'open' OR (decision = 'refuse' AND NOT EXISTS (
        SELECT 1 FROM public.players WHERE user_id = NEW.user_id
      )))
  ) THEN
    RAISE EXCEPTION 'Wait for an organiser to confirm your player match before continuing' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.registration_match_pending() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER registration_match_pending BEFORE INSERT OR UPDATE OF status, draft ON public.player_applications
FOR EACH ROW EXECUTE FUNCTION public.registration_match_pending();

CREATE OR REPLACE FUNCTION public.resolve_identity_request(p_request uuid, p_decision text, p_player uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_req public.application_identity_requests;
  v_app public.player_applications;
  v_player uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can resolve identity requests' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_req FROM public.application_identity_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found' USING ERRCODE = 'P0002'; END IF;
  IF v_req.status <> 'open' THEN RAISE EXCEPTION 'This request has already been resolved' USING ERRCODE = '22023'; END IF;

  IF v_req.kind = 'correction' THEN
    IF p_decision NOT IN ('approve', 'refuse') THEN RAISE EXCEPTION 'Choose approve or refuse' USING ERRCODE = '22023'; END IF;
    IF p_decision = 'approve' THEN
      UPDATE public.account_private_profiles SET legal_name = v_req.details ->> 'legal_name', roll_number = v_req.details ->> 'roll_number', updated_at = now()
      WHERE user_id = v_req.user_id;
    END IF;
  ELSIF v_req.details @> '{"pre_registration":true}' THEN
    IF p_decision IS NULL OR p_decision NOT IN ('link', 'refuse') THEN
      RAISE EXCEPTION 'Link an existing player or refuse the match' USING ERRCODE = '22023';
    END IF;
    IF p_decision = 'link' THEN
      IF EXISTS (SELECT 1 FROM public.players WHERE user_id = v_req.user_id) THEN
        RAISE EXCEPTION 'That account already has a player' USING ERRCODE = '23505';
      END IF;
      p_player := COALESCE(p_player, (v_req.details ->> 'player_id')::uuid);
      UPDATE public.players SET user_id = v_req.user_id WHERE id = p_player AND user_id IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Choose an existing player that is not linked to an account' USING ERRCODE = '22023';
      END IF;
    END IF;
  ELSE
    IF p_decision NOT IN ('link', 'new', 'refuse') THEN RAISE EXCEPTION 'Choose link, new or refuse' USING ERRCODE = '22023'; END IF;
    SELECT * INTO v_app FROM public.player_applications WHERE id = v_req.application_id FOR UPDATE;
    IF p_decision = 'refuse' THEN
      UPDATE public.player_applications SET status = 'refused', refusal_reason = 'Your identity could not be confirmed. Contact the organisers.', updated_at = now()
      WHERE id = v_app.id;
    ELSE
      SELECT id INTO v_player FROM public.players WHERE user_id = v_req.user_id;
      IF p_decision = 'link' THEN
        IF v_player IS NOT NULL THEN RAISE EXCEPTION 'That account already has a player' USING ERRCODE = '23505'; END IF;
        IF p_player IS NULL AND (v_req.details ->> 'player_id') IS NOT NULL THEN p_player := (v_req.details ->> 'player_id')::uuid; END IF;
        IF p_player IS NULL OR NOT EXISTS (SELECT 1 FROM public.players WHERE id = p_player AND user_id IS NULL) THEN
          RAISE EXCEPTION 'Choose an existing player that is not linked to an account' USING ERRCODE = '22023';
        END IF;
        UPDATE public.players SET user_id = v_req.user_id WHERE id = p_player;
        v_player := p_player;
      ELSIF v_player IS NULL THEN
        v_player := public.create_registration_player(v_req.user_id, v_app.legal_name);
      END IF;
      PERFORM public.registration_apply_card(v_player, v_app.card);
      UPDATE public.player_applications SET player_id = v_player, status = 'confirmed', refusal_reason = NULL, updated_at = now() WHERE id = v_app.id;
    END IF;
  END IF;
  UPDATE public.application_identity_requests SET status = 'resolved', decision = p_decision, decided_by = auth.uid(), decided_at = now() WHERE id = p_request;
END;
$$;
