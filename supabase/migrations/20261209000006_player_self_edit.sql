-- A linked player edits their own card (owner, 2026-12-03): display name, portrait, overall rating, the six card stats,
-- preferred foot and play style. Team, season, roster place, jersey number, position, legal name, roll number, email and the
-- account link stay with captains and dictators. One write path, audited by the existing players trigger.

ALTER TABLE public.players ADD COLUMN display_name text
  CONSTRAINT players_display_name_length CHECK (display_name IS NULL OR char_length(btrim(display_name)) BETWEEN 2 AND 40);
GRANT SELECT (display_name) ON public.players TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_player()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object(
    'id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'display_name', p.display_name, 'image_url', p.image_url,
    'overall_rating', p.overall_rating, 'attributes', p.attributes,
    'email', (SELECT u.email::text FROM auth.users u WHERE u.id = p.user_id),
    'seasons', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('season', s.name, 'division', dv.name, 'team', t.name,
                                          'jersey_number', m.jersey_number, 'position', m.position, 'is_current', s.is_current)
                       ORDER BY s.starts_on DESC NULLS LAST, s.sort_order DESC)
      FROM public.roster_memberships m
      JOIN public.seasons s ON s.id = m.season_id
      JOIN public.divisions dv ON dv.id = s.division_id
      JOIN public.team_entries e ON e.id = m.team_entry_id
      JOIN public.teams t ON t.id = e.team_id
      WHERE m.player_id = p.id), '[]'::jsonb))
  FROM public.players p
  WHERE p.user_id = auth.uid();
$$;

DROP FUNCTION public.update_my_player(text, text);
-- The caller's own card in full: a NULL clears a field. p_stats holds the six card stats by name (1 to 99, or null).
CREATE FUNCTION public.update_my_player(
  p_image_url text, p_display_name text, p_overall_rating integer, p_stats jsonb, p_preferred_foot text, p_play_style text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  me public.players%ROWTYPE;
  v_name text := NULLIF(regexp_replace(btrim(COALESCE(p_display_name, '')), '\s+', ' ', 'g'), '');
  v_foot text := NULLIF(btrim(COALESCE(p_preferred_foot, '')), '');
  v_style text := NULLIF(btrim(COALESCE(p_play_style, '')), '');
  v_stats jsonb;
  v_bio jsonb;
  v_attributes jsonb;
  v_key text;
  v_value jsonb;
  v_entry jsonb;
BEGIN
  SELECT * INTO me FROM public.players WHERE user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'No player is linked to your account' USING ERRCODE = '42501'; END IF;
  IF p_image_url IS NOT NULL AND p_image_url IS DISTINCT FROM me.image_url
     AND p_image_url !~ ('^https?://[^[:space:]]+/players/' || me.id::text || '\.png$') THEN
    RAISE EXCEPTION 'Use a portrait uploaded for your own player' USING ERRCODE = '22023';
  END IF;
  IF v_name IS NOT NULL AND char_length(v_name) NOT BETWEEN 2 AND 40 THEN RAISE EXCEPTION 'Display name is 2 to 40 characters' USING ERRCODE = '22023'; END IF;
  IF p_overall_rating IS NOT NULL AND p_overall_rating NOT BETWEEN 1 AND 99 THEN RAISE EXCEPTION 'Overall rating is 1 to 99' USING ERRCODE = '22023'; END IF;
  IF v_foot IS NOT NULL AND v_foot NOT IN ('Right', 'Left', 'Both') THEN RAISE EXCEPTION 'Preferred foot must be Right, Left or Both' USING ERRCODE = '22023'; END IF;
  IF p_stats IS NOT NULL AND jsonb_typeof(p_stats) <> 'object' THEN RAISE EXCEPTION 'Stats must be an object' USING ERRCODE = '22023'; END IF;

  v_stats := COALESCE(me.attributes -> 'stats', '{}'::jsonb);
  FOR v_key, v_value IN SELECT * FROM jsonb_each(COALESCE(p_stats, '{}'::jsonb)) LOOP
    IF v_key NOT IN ('Pace', 'Shooting', 'Passing', 'Dribbling', 'Defending', 'Physicality') THEN
      RAISE EXCEPTION '% is not a card stat', v_key USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_value) = 'null' THEN
      v_entry := COALESCE(v_stats -> v_key, '{}'::jsonb) - 'total';
      IF v_entry = '{}'::jsonb THEN v_stats := v_stats - v_key; ELSE v_stats := v_stats || jsonb_build_object(v_key, v_entry); END IF;
    ELSE
      IF jsonb_typeof(v_value) <> 'number' OR (v_value #>> '{}') !~ '^[0-9]{1,2}$' OR (v_value #>> '{}')::integer NOT BETWEEN 1 AND 99 THEN
        RAISE EXCEPTION '% must be a whole number from 1 to 99', v_key USING ERRCODE = '22023';
      END IF;
      v_stats := v_stats || jsonb_build_object(v_key, COALESCE(v_stats -> v_key, '{}'::jsonb) || jsonb_build_object('total', v_value));
    END IF;
  END LOOP;

  v_bio := COALESCE(me.attributes -> 'bio', '{}'::jsonb) - 'preferredFoot';
  IF v_foot IS NOT NULL THEN v_bio := v_bio || jsonb_build_object('preferredFoot', v_foot); END IF;
  v_attributes := COALESCE(me.attributes, '{}'::jsonb) - 'stats' - 'bio' - 'playStyle';
  IF v_stats <> '{}'::jsonb THEN v_attributes := v_attributes || jsonb_build_object('stats', v_stats); END IF;
  IF v_bio <> '{}'::jsonb THEN v_attributes := v_attributes || jsonb_build_object('bio', v_bio); END IF;
  IF v_style IS NOT NULL THEN v_attributes := v_attributes || jsonb_build_object('playStyle', v_style); END IF;

  -- The table's own checks apply unchanged (canonical attributes, the play-style catalog, rating range).
  UPDATE public.players SET image_url = p_image_url, display_name = v_name, overall_rating = p_overall_rating, attributes = v_attributes
  WHERE id = me.id;
END;
$$;
REVOKE ALL ON FUNCTION public.update_my_player(text, text, integer, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_player(text, text, integer, jsonb, text, text) TO authenticated;
