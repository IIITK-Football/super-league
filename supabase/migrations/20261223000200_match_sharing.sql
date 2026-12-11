-- Match sharing: which match a division's share link opens, and the title, description, message and picture its preview
-- shows. One content table keeps the division's default, a stage's variant (quarter-final, final) and a single match's
-- own text. A public function resolves the target and the content for a link; the Pages Function reads it for the
-- preview, the app follows it for the visitor, so they always agree. Changes are audited.

CREATE TABLE public.share_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id uuid NOT NULL REFERENCES public.seasons(id) ON DELETE CASCADE,
  kind text NOT NULL CONSTRAINT share_content_kind CHECK (kind IN ('division', 'stage', 'match')),
  stage_id uuid REFERENCES public.competition_stages(id) ON DELETE CASCADE,
  match_id uuid REFERENCES public.matches(id) ON DELETE CASCADE,
  pinned_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  destination text NOT NULL DEFAULT 'match' CONSTRAINT share_content_destination CHECK (destination IN ('match', 'fixtures')),
  title text CONSTRAINT share_content_title CHECK (char_length(title) BETWEEN 1 AND 90),
  description text CONSTRAINT share_content_description CHECK (char_length(description) BETWEEN 1 AND 300),
  message text CONSTRAINT share_content_message CHECK (char_length(message) BETWEEN 1 AND 500),
  image_url text CONSTRAINT share_content_image CHECK (image_url ~ '^(https?://|/api/media/)[^[:space:]]{1,255}$'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT share_content_shape CHECK (
    (kind = 'division' AND stage_id IS NULL AND match_id IS NULL)
    OR (kind = 'stage' AND stage_id IS NOT NULL AND match_id IS NULL AND pinned_match_id IS NULL)
    OR (kind = 'match' AND match_id IS NOT NULL AND stage_id IS NULL AND pinned_match_id IS NULL))
);
CREATE UNIQUE INDEX share_content_division ON public.share_content (season_id) WHERE kind = 'division';
CREATE UNIQUE INDEX share_content_stage ON public.share_content (season_id, stage_id) WHERE kind = 'stage';
CREATE UNIQUE INDEX share_content_match ON public.share_content (match_id) WHERE kind = 'match';
CREATE TRIGGER share_content_updated_at BEFORE UPDATE ON public.share_content FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER audit_share_content AFTER INSERT OR UPDATE OR DELETE ON public.share_content
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
ALTER TABLE public.share_content ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.share_content FROM anon, authenticated;
GRANT SELECT ON public.share_content TO authenticated;
CREATE POLICY "Dictators read share content" ON public.share_content FOR SELECT TO authenticated USING (public.is_dictator());

-- The target and the content of a division's share link. The target is the pinned match when it belongs to the season,
-- otherwise the earliest-started live match, otherwise the next scheduled match (equal times broken by match id),
-- otherwise none (the link opens the fixtures). Only a public, unarchived season of a public, unarchived division is
-- answered; nothing private is returned. Content: the match's own, else its stage's, else the division's.
CREATE FUNCTION public.share_target(p_division text, p_season text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_season public.seasons;
  v_division public.divisions;
  v_base public.share_content;
  v_match public.matches;
  v_content public.share_content;
  v_home text;
  v_away text;
BEGIN
  SELECT d.* INTO v_division FROM public.divisions d WHERE d.slug = p_division AND d.visibility = 'public' AND d.archived_at IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT s.* INTO v_season FROM public.seasons s
  WHERE s.division_id = v_division.id AND s.visibility = 'public' AND s.archived_at IS NULL
    AND ((p_season IS NULL AND s.is_current) OR (p_season IS NOT NULL AND (s.slug = p_season)));
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT c.* INTO v_base FROM public.share_content c WHERE c.season_id = v_season.id AND c.kind = 'division';

  IF v_base.pinned_match_id IS NOT NULL THEN
    SELECT m.* INTO v_match FROM public.matches m WHERE m.id = v_base.pinned_match_id AND m.season_id = v_season.id;
  END IF;
  IF v_match.id IS NULL THEN
    SELECT m.* INTO v_match FROM public.matches m WHERE m.season_id = v_season.id AND m.status = 'live'
    ORDER BY COALESCE(m.timer_start_time, m.date), m.id LIMIT 1;
  END IF;
  IF v_match.id IS NULL THEN
    SELECT m.* INTO v_match FROM public.matches m WHERE m.season_id = v_season.id AND m.status = 'scheduled' AND m.date >= now()
    ORDER BY m.date, m.id LIMIT 1;
  END IF;

  IF v_match.id IS NOT NULL THEN
    SELECT t.name INTO v_home FROM public.teams t WHERE t.id = v_match.home_team_id;
    SELECT t.name INTO v_away FROM public.teams t WHERE t.id = v_match.away_team_id;
    SELECT c.* INTO v_content FROM public.share_content c WHERE c.kind = 'match' AND c.match_id = v_match.id;
    IF v_content.id IS NULL AND v_match.stage_id IS NOT NULL THEN
      SELECT c.* INTO v_content FROM public.share_content c WHERE c.kind = 'stage' AND c.season_id = v_season.id AND c.stage_id = v_match.stage_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'division', v_division.slug, 'division_name', v_division.name, 'season', v_season.slug, 'season_name', v_season.name,
    'match', CASE WHEN v_match.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_match.id, 'status', v_match.status, 'date', v_match.date, 'home', v_home, 'away', v_away) END,
    'destination', CASE WHEN v_match.id IS NOT NULL AND COALESCE(v_base.destination, 'match') = 'match' THEN '/matches/' || v_match.id
                        ELSE '/' || v_division.slug || '/' || v_season.slug || '/fixtures' END,
    'title', COALESCE(v_content.title, v_base.title),
    'description', COALESCE(v_content.description, v_base.description),
    'message', COALESCE(v_content.message, v_base.message),
    'image_url', COALESCE(v_content.image_url, v_base.image_url));
END;
$$;
REVOKE ALL ON FUNCTION public.share_target(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.share_target(text, text) TO anon, authenticated;

-- A dictator saves or clears one piece of share content. p_fields holds only the fields to set; an empty string clears a
-- text field. A pinned match must belong to the season.
CREATE FUNCTION public.save_share_content(p_season uuid, p_kind text, p_ref uuid, p_fields jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_id uuid;
  v_row public.share_content;
  v_key text;
  v_value text;
  v_pinned uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change share settings.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_fields) IS DISTINCT FROM 'object'
     OR p_fields - ARRAY['title', 'description', 'message', 'image_url', 'destination', 'pinned_match_id'] <> '{}'::jsonb
     OR p_kind NOT IN ('division', 'stage', 'match') THEN
    RAISE EXCEPTION 'Invalid share settings.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.seasons WHERE id = p_season) THEN
    RAISE EXCEPTION 'Season not found.' USING ERRCODE = 'P0002';
  END IF;
  IF p_kind = 'stage' AND NOT EXISTS (SELECT 1 FROM public.competition_stages WHERE id = p_ref AND season_id = p_season) THEN
    RAISE EXCEPTION 'That stage is not part of this season.' USING ERRCODE = '22023';
  END IF;
  IF p_kind = 'match' AND NOT EXISTS (SELECT 1 FROM public.matches WHERE id = p_ref AND season_id = p_season) THEN
    RAISE EXCEPTION 'That match is not part of this season.' USING ERRCODE = '22023';
  END IF;
  IF p_fields ? 'pinned_match_id' AND p_kind <> 'division' THEN
    RAISE EXCEPTION 'Only the division can pin a match.' USING ERRCODE = '22023';
  END IF;
  IF p_fields ? 'pinned_match_id' AND NULLIF(p_fields->>'pinned_match_id', '') IS NOT NULL THEN
    v_pinned := (p_fields->>'pinned_match_id')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.matches WHERE id = v_pinned AND season_id = p_season) THEN
      RAISE EXCEPTION 'The pinned match is not part of this season.' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT c.* INTO v_row FROM public.share_content c WHERE c.season_id = p_season AND c.kind = p_kind
    AND ((p_kind = 'division') OR (p_kind = 'stage' AND c.stage_id = p_ref) OR (p_kind = 'match' AND c.match_id = p_ref));
  IF NOT FOUND THEN
    INSERT INTO public.share_content (season_id, kind, stage_id, match_id, updated_by)
    VALUES (p_season, p_kind, CASE WHEN p_kind = 'stage' THEN p_ref END, CASE WHEN p_kind = 'match' THEN p_ref END, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    v_id := v_row.id;
  END IF;
  FOREACH v_key IN ARRAY ARRAY['title', 'description', 'message', 'image_url'] LOOP
    IF p_fields ? v_key THEN
      v_value := NULLIF(btrim(p_fields->>v_key), '');
      EXECUTE format('UPDATE public.share_content SET %I = $1, updated_by = $2 WHERE id = $3', v_key) USING v_value, auth.uid(), v_id;
    END IF;
  END LOOP;
  IF p_fields ? 'destination' THEN
    UPDATE public.share_content SET destination = p_fields->>'destination', updated_by = auth.uid() WHERE id = v_id;
  END IF;
  IF p_fields ? 'pinned_match_id' THEN
    UPDATE public.share_content SET pinned_match_id = v_pinned, updated_by = auth.uid() WHERE id = v_id;
  END IF;
  RETURN v_id;
EXCEPTION WHEN check_violation THEN
  RAISE EXCEPTION 'Check the lengths: title up to 90, description up to 300, message up to 500; the picture is a web address.' USING ERRCODE = '22023';
END;
$$;
REVOKE ALL ON FUNCTION public.save_share_content(uuid, text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_share_content(uuid, text, uuid, jsonb) TO authenticated;

-- Removes a stage variant or a match's own content (the division's default is cleared field by field).
CREATE FUNCTION public.delete_share_content(p_season uuid, p_kind text, p_ref uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change share settings.' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('stage', 'match') THEN
    RAISE EXCEPTION 'Invalid share settings.' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.share_content WHERE season_id = p_season AND kind = p_kind
    AND ((p_kind = 'stage' AND stage_id = p_ref) OR (p_kind = 'match' AND match_id = p_ref));
END;
$$;
REVOKE ALL ON FUNCTION public.delete_share_content(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_share_content(uuid, text, uuid) TO authenticated;
