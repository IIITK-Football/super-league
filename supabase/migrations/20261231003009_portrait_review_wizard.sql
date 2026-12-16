ALTER TABLE public.player_portrait_reviews ADD COLUMN published_url text;

-- Use explicit provenance for new cutouts. Recover older dashboard saves only when the
-- audit entry and the earlier review agree and the photo was changed by someone other than its owner.
CREATE FUNCTION public.portrait_review_source(p_player uuid, p_current text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_owner uuid;
  v_source text;
BEGIN
  IF NOT public.is_dictator() THEN RAISE EXCEPTION 'Dictator access required' USING ERRCODE = '42501'; END IF;
  SELECT user_id INTO v_owner FROM public.players WHERE id = p_player AND image_url = p_current;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_current !~ '/[0-9a-f-]{36}-cutout\.png$' THEN RETURN p_current; END IF;
  SELECT image_url INTO v_source FROM public.player_portrait_reviews
    WHERE player_id = p_player AND published_url = p_current
    ORDER BY reviewed_at DESC LIMIT 1;
  IF v_source IS NOT NULL THEN RETURN v_source; END IF;
  SELECT a.changes #>> '{image_url,from}' INTO v_source
  FROM public.audit_log a
  WHERE a.table_name = 'players' AND a.record_id = p_player::text AND a.action = 'update'
    AND a.changes #>> '{image_url,to}' = p_current
    AND a.actor_id IS NOT NULL AND a.actor_id IS DISTINCT FROM v_owner
    AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = a.actor_id AND role = 'dictator')
    AND EXISTS (SELECT 1 FROM public.player_portrait_reviews r
      WHERE r.player_id = p_player AND r.image_url = a.changes #>> '{image_url,from}'
        AND r.decision = 'original' AND r.reviewed_at <= a.occurred_at)
  ORDER BY a.occurred_at DESC, a.id DESC LIMIT 1;
  RETURN COALESCE(v_source, p_current);
END;
$$;

CREATE FUNCTION public.commit_portrait_review(
  p_player uuid, p_current text, p_source text, p_version text, p_action text, p_output text DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN RAISE EXCEPTION 'Dictator access required' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.players WHERE id = p_player AND image_url = p_current FOR UPDATE;
  IF NOT FOUND OR p_source IS DISTINCT FROM public.portrait_review_source(p_player, p_current) THEN RETURN false; END IF;
  IF p_action IN ('edited', 'keep', 'reopen') THEN
    INSERT INTO public.player_portrait_reviews (player_id, image_url, source_version, decision)
    VALUES (p_player, p_source, p_version, CASE WHEN p_action = 'reopen' THEN 'original' ELSE p_action END)
    ON CONFLICT (player_id, image_url, source_version) DO UPDATE
      SET decision = EXCLUDED.decision, reviewed_at = now();
    RETURN true;
  END IF;
  IF p_source ~ '/[0-9a-f-]{36}-cutout\.png$' THEN RETURN false; END IF;
  IF p_action = 'restore' AND p_source <> p_current THEN
    UPDATE public.players SET image_url = p_source WHERE id = p_player;
    RETURN true;
  END IF;
  IF p_action IS DISTINCT FROM 'save' OR p_output IS NULL
    OR p_output !~ ('^https?://[^/[:space:]]+/[^[:space:]]*players/' || p_player::text || '/[0-9a-f-]{36}-cutout\.png$')
    THEN RETURN false;
  END IF;
  INSERT INTO public.player_portrait_reviews (player_id, image_url, source_version, decision, published_url)
  VALUES (p_player, p_source, p_version, 'original', p_output)
  ON CONFLICT (player_id, image_url, source_version) DO UPDATE
    SET decision = 'original', reviewed_at = now(), published_url = EXCLUDED.published_url;
  UPDATE public.players SET image_url = p_output WHERE id = p_player;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.portrait_review_source(uuid,text),
  public.commit_portrait_review(uuid,text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portrait_review_source(uuid,text),
  public.commit_portrait_review(uuid,text,text,text,text,text) TO authenticated;
