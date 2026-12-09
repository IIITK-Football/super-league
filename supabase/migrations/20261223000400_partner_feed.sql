BEGIN;

CREATE TABLE public.partner_feed_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 100),
  key_hash text NOT NULL UNIQUE CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  window_start timestamptz,
  request_count integer NOT NULL DEFAULT 0
);
ALTER TABLE public.partner_feed_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.partner_feed_keys FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.partner_feed_key_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can manage partner keys' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'label', label,
    'created_at', created_at, 'revoked_at', revoked_at) ORDER BY created_at DESC, id)
    FROM public.partner_feed_keys), '[]');
END;
$$;

CREATE FUNCTION public.partner_feed_key_issue(p_label text, p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_key public.partner_feed_keys;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can manage partner keys' USING ERRCODE = '42501';
  END IF;
  IF p_label IS NULL OR char_length(btrim(p_label)) NOT BETWEEN 1 AND 100
     OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Enter a partner name between 1 and 100 characters' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.partner_feed_keys (label, key_hash) VALUES (btrim(p_label), p_hash)
    RETURNING * INTO v_key;
  INSERT INTO public.audit_log (actor_id, actor_role, action, table_name, record_id, changes)
    VALUES (auth.uid(), 'authenticated', 'insert', 'partner_feed_keys', v_key.id::text, jsonb_build_object('label', v_key.label));
  RETURN jsonb_build_object('id', v_key.id, 'label', v_key.label,
    'created_at', v_key.created_at, 'revoked_at', v_key.revoked_at);
END;
$$;

CREATE FUNCTION public.partner_feed_key_revoke(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_key public.partner_feed_keys;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can manage partner keys' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_key FROM public.partner_feed_keys WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Partner key not found' USING ERRCODE = 'P0002'; END IF;
  IF v_key.revoked_at IS NULL THEN
    UPDATE public.partner_feed_keys SET revoked_at = clock_timestamp() WHERE id = p_id RETURNING * INTO v_key;
    INSERT INTO public.audit_log (actor_id, actor_role, action, table_name, record_id, changes)
      VALUES (auth.uid(), 'authenticated', 'update', 'partner_feed_keys', p_id::text,
        jsonb_build_object('label', v_key.label, 'revoked_at', v_key.revoked_at));
  END IF;
  RETURN jsonb_build_object('id', v_key.id, 'label', v_key.label,
    'created_at', v_key.created_at, 'revoked_at', v_key.revoked_at);
END;
$$;

-- This is a capability check on every call. Only a valid key can reach the projection, even through the Data API.
-- The cached scope marker controls refresh only. Quota and revocation never rely on a cached decision.
CREATE FUNCTION public.partner_feed_read(p_key text, p_scope text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_key public.partner_feed_keys;
  v_now timestamptz;
  v_window timestamptz;
  v_result jsonb;
BEGIN
  IF p_key IS NULL OR p_key !~ '^slp_[0-9a-f]{64}$' THEN RETURN jsonb_build_object('status', 401); END IF;
  SELECT * INTO v_key FROM public.partner_feed_keys
    WHERE key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND OR v_key.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('status', 401); END IF;

  v_now := clock_timestamp();
  v_window := date_trunc('minute', v_now);
  IF v_key.window_start = v_window AND v_key.request_count >= 60 THEN
    RETURN jsonb_build_object('status', 429, 'retry_after',
      GREATEST(1, ceil(extract(epoch FROM (v_window + interval '1 minute' - v_now)))::integer));
  END IF;
  UPDATE public.partner_feed_keys
    SET window_start = v_window, request_count = CASE WHEN v_key.window_start = v_window THEN v_key.request_count + 1 ELSE 1 END
    WHERE id = v_key.id;

  WITH divisions AS (
    SELECT id, slug, name FROM public.divisions WHERE visibility = 'public' AND archived_at IS NULL
  ), seasons AS (
    SELECT s.id, s.division_id, s.slug, s.name, s.status, s.format
    FROM public.seasons s JOIN divisions d ON d.id = s.division_id
    WHERE s.visibility = 'public' AND s.archived_at IS NULL
  ), scope AS (
    SELECT encode(sha256(convert_to(jsonb_build_array(
      (SELECT jsonb_agg(id ORDER BY id) FROM divisions),
      (SELECT jsonb_agg(id ORDER BY id) FROM seasons))::text, 'UTF8')), 'hex') AS marker
  )
  SELECT jsonb_build_object('status', 200, 'scope', marker) ||
    CASE WHEN marker = p_scope THEN '{}'::jsonb ELSE jsonb_build_object(
      'divisions', (SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.id), '[]') FROM divisions d),
      'seasons', (SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.id), '[]') FROM seasons s),
      'matches', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', m.id, 'season_id', m.season_id, 'stage_id', m.stage_id, 'date', m.date,
        'updated_at', m.updated_at, 'status', m.status, 'venue', m.venue,
        'home_team_id', m.home_team_id, 'away_team_id', m.away_team_id,
        'home_team_name', h.name, 'away_team_name', a.name,
        'home_score', m.home_score, 'away_score', m.away_score,
        'home_penalties', m.home_penalties, 'away_penalties', m.away_penalties
      ) ORDER BY m.date, m.id), '[]')
        FROM public.matches m JOIN seasons s ON s.id = m.season_id
        LEFT JOIN public.teams h ON h.id = m.home_team_id LEFT JOIN public.teams a ON a.id = m.away_team_id),
      'entries', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'season_id', e.season_id
      ) ORDER BY t.id, e.season_id), '[]')
        FROM public.team_entries e JOIN seasons s ON s.id = e.season_id JOIN public.teams t ON t.id = e.team_id),
      'stages', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', cs.id, 'season_id', cs.season_id, 'kind', cs.kind, 'name', cs.name,
        'sort_order', cs.sort_order, 'advance_top_n', cs.advance_top_n
      ) ORDER BY cs.sort_order, cs.id), '[]')
        FROM public.competition_stages cs JOIN seasons s ON s.id = cs.season_id)
    ) END
  INTO v_result FROM scope;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.partner_feed_key_list(), public.partner_feed_key_issue(text, text),
  public.partner_feed_key_revoke(uuid), public.partner_feed_read(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.partner_feed_key_list(), public.partner_feed_key_issue(text, text),
  public.partner_feed_key_revoke(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.partner_feed_read(text, text) TO anon;
NOTIFY pgrst, 'reload schema';
COMMIT;
