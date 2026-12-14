-- Sequence applicant writes across devices and keep the original row when it is reopened.
ALTER TABLE public.player_applications ADD COLUMN revision bigint NOT NULL DEFAULT 0;

CREATE FUNCTION public.advance_application_revision()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END
$$;
CREATE TRIGGER application_revision BEFORE UPDATE ON public.player_applications
FOR EACH ROW EXECUTE FUNCTION public.advance_application_revision();

CREATE FUNCTION public.write_my_registration(p_season uuid, p_revision bigint, p_action text, p_body jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_app public.player_applications;
  v_result jsonb := '{}'::jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to register' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('registration:' || p_season || v_user, 0));
  SELECT * INTO v_app FROM public.player_applications WHERE season_id = p_season AND user_id = v_user FOR UPDATE;
  IF v_app.revision IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'Registration changed in another tab. Reload the saved answers before continuing.' USING ERRCODE = 'PT409';
  END IF;

  CASE p_action
  WHEN 'resume' THEN
    PERFORM public.registration_require_open(p_season);
    IF v_app.status IS NULL OR v_app.status NOT IN ('withdrawn', 'refused') THEN
      RAISE EXCEPTION 'This registration cannot be reopened' USING ERRCODE = 'PT409';
    END IF;
    UPDATE public.player_applications SET draft = coalesce(draft, '{}'::jsonb) || '{"resumed":true}', updated_at = now()
    WHERE id = v_app.id;
  WHEN 'draft' THEN
    IF v_app.status IN ('withdrawn', 'refused') AND NOT coalesce(v_app.draft @> '{"resumed":true}', false) THEN
      RAISE EXCEPTION 'Choose Register again before changing this application' USING ERRCODE = 'PT409';
    END IF;
    PERFORM public.save_application_draft(p_season, p_body -> 'identity', p_body -> 'answers');
    UPDATE public.player_applications SET draft = draft || jsonb_strip_nulls(jsonb_build_object(
      'resumed', v_app.draft -> 'resumed', 'formVersion', p_body -> 'formVersion'
    )) WHERE season_id = p_season AND user_id = v_user;
  WHEN 'submit' THEN
    IF v_app.status IN ('withdrawn', 'refused') AND NOT coalesce(v_app.draft @> '{"resumed":true}', false) THEN
      RAISE EXCEPTION 'Choose Register again before resubmitting' USING ERRCODE = 'PT409';
    END IF;
    v_result := public.submit_registration(p_season, coalesce(p_body -> 'identity', '{}'), p_body -> 'answers',
      (p_body ->> 'rulesVersion')::uuid, coalesce(p_body -> 'card', '{}'));
  WHEN 'edit' THEN
    PERFORM public.update_my_registration(p_season, p_body -> 'answers');
  WHEN 'withdraw' THEN
    UPDATE public.application_identity_requests SET status = 'resolved', decision = 'cancelled', decided_at = now(),
      application_id = CASE WHEN v_app.status = 'draft' THEN NULL ELSE application_id END
    WHERE application_id = v_app.id AND kind <> 'correction' AND (status = 'open' OR v_app.status = 'draft');
    PERFORM public.withdraw_registration(p_season);
    UPDATE public.player_applications SET draft = NULL WHERE id = v_app.id;
  ELSE
    RAISE EXCEPTION 'Unknown registration action' USING ERRCODE = '22023';
  END CASE;

  SELECT * INTO v_app FROM public.player_applications WHERE season_id = p_season AND user_id = v_user;
  RETURN v_result || jsonb_build_object('revision', v_app.revision);
END
$$;
REVOKE ALL ON FUNCTION public.write_my_registration(uuid,bigint,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.write_my_registration(uuid,bigint,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.registration_match_pending()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF (NEW.status = 'draft' AND NEW.draft IS NULL) OR NEW.status = 'withdrawn' THEN RETURN NEW; END IF;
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
  SELECT * INTO v_req FROM public.application_identity_requests WHERE id = p_request;
  IF FOUND AND v_req.application_id IS NOT NULL THEN
    SELECT * INTO v_app FROM public.player_applications WHERE id = v_req.application_id;
    PERFORM pg_advisory_xact_lock(hashtextextended('registration:' || v_app.season_id || v_req.user_id, 0));
  END IF;
  SELECT * INTO v_req FROM public.application_identity_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found' USING ERRCODE = 'P0002'; END IF;
  IF v_req.status <> 'open' THEN RAISE EXCEPTION 'This request has already been resolved' USING ERRCODE = '22023'; END IF;

  IF v_req.kind <> 'correction' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('player-for-account:' || v_req.user_id, 0));
  END IF;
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
      SELECT id INTO v_player FROM public.players WHERE user_id = v_req.user_id;
      IF v_player IS NOT NULL THEN
        UPDATE public.application_identity_requests SET status = 'resolved', decision = 'superseded',
          decided_by = auth.uid(), decided_at = now() WHERE id = p_request;
        RETURN;
      END IF;
      p_player := COALESCE(p_player, (v_req.details ->> 'player_id')::uuid);
      IF NOT public.link_player_account_locked(p_player, v_req.user_id) THEN
        RAISE EXCEPTION 'Choose an existing player that is not linked to an account' USING ERRCODE = '22023';
      END IF;
    END IF;
  ELSE
    IF p_decision NOT IN ('link', 'new', 'refuse') THEN RAISE EXCEPTION 'Choose link, new or refuse' USING ERRCODE = '22023'; END IF;
    SELECT * INTO v_app FROM public.player_applications WHERE id = v_req.application_id FOR UPDATE;
    IF v_app.status IS DISTINCT FROM 'review' THEN
      RAISE EXCEPTION 'This application is no longer in review' USING ERRCODE = 'PT409';
    END IF;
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
        IF NOT public.link_player_account_locked(p_player, v_req.user_id) THEN
          RAISE EXCEPTION 'This player was linked by another organiser' USING ERRCODE = 'PT409';
        END IF;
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

-- Only the published form previously answered by this account supplies comparison data.
CREATE FUNCTION public.my_previous_registration_questions(p_season uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT v.questions
  FROM public.player_applications a
  JOIN public.registration_form_versions v ON v.id = a.form_version_id
  WHERE a.user_id = auth.uid() AND a.season_id = p_season
$$;
REVOKE ALL ON FUNCTION public.my_previous_registration_questions(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_previous_registration_questions(uuid) TO authenticated;

-- Check the request before the submission can create a player, and retire stale claims for an already-linked account.
DO $$
DECLARE
  submission text := pg_get_functiondef('public.submit_registration(uuid,jsonb,jsonb,uuid,jsonb)'::regprocedure);
  marker text := '  SELECT * INTO v_form FROM public.registration_form_versions';
BEGIN
  IF position(marker IN submission) = 0 THEN RAISE EXCEPTION 'Registration submission changed'; END IF;
  EXECUTE replace(submission, marker, $guard$
  PERFORM pg_advisory_xact_lock(hashtextextended('registration-player-match:' || v_user, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('player-for-account:' || v_user, 0));
  IF EXISTS (SELECT 1 FROM public.players WHERE user_id = v_user) THEN
    UPDATE public.application_identity_requests SET status = 'resolved', decision = 'superseded', decided_at = now()
    WHERE user_id = v_user AND kind = 'played_before' AND status = 'open';
  ELSIF EXISTS (
    SELECT 1 FROM public.application_identity_requests
    WHERE user_id = v_user AND kind = 'played_before' AND details @> '{"pre_registration":true}'
      AND (status = 'open' OR decision = 'refuse')
  ) THEN
    RAISE EXCEPTION 'Wait for an organiser to confirm your player match before continuing' USING ERRCODE = '22023';
  END IF;

$guard$ || marker);
END
$$;

-- Account-level identity checks use the same lock before the existing email lock.
DO $$
DECLARE
  signature regprocedure;
  definition text;
  marker constant text := '  SELECT lower(btrim(email::text)) INTO v_email FROM auth.users';
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.link_player_account_locked(uuid,uuid)'::regprocedure,
    'public.auto_link_verified_account(uuid)'::regprocedure,
    'public.create_player_for_account(uuid,uuid,text,text,integer,text,integer,jsonb,text)'::regprocedure
  ] LOOP
    definition := pg_get_functiondef(signature);
    IF position(marker IN definition) = 0 THEN RAISE EXCEPTION 'Player linking function changed: %', signature; END IF;
    EXECUTE replace(definition, marker,
      '  PERFORM pg_advisory_xact_lock(hashtextextended(''player-for-account:'' || p_user, 0));' || chr(10) || marker);
  END LOOP;
END
$$;
