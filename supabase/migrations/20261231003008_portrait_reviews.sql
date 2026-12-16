-- A review follows the player's saved image across teams and seasons.
CREATE TABLE public.player_portrait_reviews (
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  source_version text NOT NULL CHECK (length(source_version) BETWEEN 1 AND 128),
  decision text NOT NULL CHECK (decision IN ('original', 'edited', 'keep')),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, image_url, source_version)
);
ALTER TABLE public.player_portrait_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.player_portrait_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.player_portrait_reviews TO authenticated;
CREATE POLICY "Dictators read portrait reviews" ON public.player_portrait_reviews
FOR SELECT TO authenticated USING (public.is_dictator());

CREATE FUNCTION public.portrait_review_queue(p_season uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT public.is_dictator() THEN RAISE EXCEPTION 'Dictator access required' USING ERRCODE = '42501'; END IF;
  WITH entries AS (
    SELECT e.id, t.name
    FROM public.team_entries e JOIN public.teams t ON t.id = e.team_id
    WHERE e.season_id = p_season
  ), cards AS (
    SELECT p.id, COALESCE(NULLIF(p.display_name, ''), concat_ws(' ', p.first_name, p.last_name)) AS name,
      p.image_url, r.team_entry_id AS team_id
    FROM public.players p
    LEFT JOIN public.roster_memberships r ON r.player_id = p.id AND r.season_id = p_season
    WHERE NULLIF(btrim(p.image_url), '') IS NOT NULL
      AND (r.team_entry_id IS NOT NULL OR (p_season IS NULL AND NOT EXISTS (
        SELECT 1 FROM public.roster_memberships rm
        JOIN public.seasons s ON s.id = rm.season_id
        JOIN public.divisions d ON d.id = s.division_id
        WHERE rm.player_id = p.id AND s.archived_at IS NULL AND d.archived_at IS NULL
      )))
  )
  SELECT jsonb_build_object(
    'teams', COALESCE((SELECT jsonb_agg(to_jsonb(entries) ORDER BY lower(name), id) FROM entries), '[]'::jsonb),
    'players', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'teamId', c.team_id, 'imageUrl', c.image_url,
      'decision', CASE WHEN c.image_url ~ '/[0-9a-f-]{36}-cutout\.png$' THEN 'edited' ELSE review.decision END,
      'sourceVersion', review.source_version
    ) ORDER BY lower(c.name), c.id)
    FROM cards c LEFT JOIN LATERAL (
      SELECT pr.decision, pr.source_version FROM public.player_portrait_reviews pr
      WHERE pr.player_id = c.id AND pr.image_url = c.image_url
      ORDER BY pr.reviewed_at DESC, pr.source_version LIMIT 1
    ) review ON true), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE FUNCTION public.record_portrait_review(p_player uuid, p_image text, p_version text, p_decision text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN RAISE EXCEPTION 'Dictator access required' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.players WHERE id = p_player AND image_url = p_image FOR UPDATE;
  IF NOT FOUND OR p_image ~ '/[0-9a-f-]{36}-cutout\.png$' THEN RETURN false; END IF;
  INSERT INTO public.player_portrait_reviews (player_id, image_url, source_version, decision)
  VALUES (p_player, p_image, p_version, p_decision)
  ON CONFLICT (player_id, image_url, source_version) DO UPDATE
  SET decision = EXCLUDED.decision, reviewed_at = now()
  WHERE player_portrait_reviews.decision = 'original' OR player_portrait_reviews.decision = EXCLUDED.decision;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.save_reviewed_portrait(p_player uuid, p_image text, p_version text, p_cutout text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN RAISE EXCEPTION 'Dictator access required' USING ERRCODE = '42501'; END IF;
  IF p_cutout IS NULL OR p_cutout !~ ('^https?://[^/[:space:]]+/[^[:space:]]*players/' || p_player::text || '/[0-9a-f-]{36}-cutout\.png$')
     OR p_image ~ '/[0-9a-f-]{36}-cutout\.png$' THEN RETURN false; END IF;
  PERFORM 1 FROM public.players WHERE id = p_player AND image_url = p_image FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.players SET image_url = p_cutout
  WHERE id = p_player AND EXISTS (
    SELECT 1 FROM public.player_portrait_reviews WHERE player_id = p_player
      AND image_url = p_image AND source_version = p_version AND decision = 'original'
  );
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.portrait_review_queue(uuid),
  public.record_portrait_review(uuid, text, text, text), public.save_reviewed_portrait(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portrait_review_queue(uuid),
  public.record_portrait_review(uuid, text, text, text), public.save_reviewed_portrait(uuid, text, text, text) TO authenticated;

-- Both the older shared keys and the new per-upload keys remain valid for existing clients and drafts.
CREATE OR REPLACE FUNCTION public.registration_portrait_allowed(p_url text, p_user uuid, p_player uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p_url ~ ('^https?://[^[:space:]]+/players/pending/' || p_user::text || '(\.png|/[0-9a-f-]{36}(-cutout)?\.png)$')
    OR (p_player IS NOT NULL AND (p_url ~ ('^https?://[^[:space:]]+/players/' || p_player::text || '(\.png|/[0-9a-f-]{36}(-cutout)?\.png)$')
      OR p_url IS NOT DISTINCT FROM (SELECT image_url FROM public.players WHERE id = p_player)));
$$;

-- An empty portrait parameter means the editor saved card details only.
CREATE OR REPLACE FUNCTION public.update_my_player(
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
  SELECT * INTO me FROM public.players WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No player is linked to your account' USING ERRCODE = '42501'; END IF;
  IF p_image_url = '' THEN p_image_url := me.image_url; END IF;
  IF p_image_url IS NOT NULL AND p_image_url IS DISTINCT FROM me.image_url
     AND p_image_url !~ ('^https?://[^[:space:]]+/players/' || me.id::text || '(\.png|/[0-9a-f-]{36}(-cutout)?\.png)$') THEN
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
      IF NULLIF(v_stats #>> ARRAY[v_key, 'total'], '') IS NOT NULL THEN
        RAISE EXCEPTION 'Every part of your card is required; change % instead of clearing it', v_key USING ERRCODE = '22023';
      END IF;
    ELSE
      IF jsonb_typeof(v_value) <> 'number' OR (v_value #>> '{}') !~ '^[0-9]{1,2}$' OR (v_value #>> '{}')::integer NOT BETWEEN 1 AND 99 THEN
        RAISE EXCEPTION '% must be a whole number from 1 to 99', v_key USING ERRCODE = '22023';
      END IF;
      v_stats := v_stats || jsonb_build_object(v_key, COALESCE(v_stats -> v_key, '{}'::jsonb) || jsonb_build_object('total', v_value));
    END IF;
  END LOOP;

  IF (NULLIF(btrim(me.image_url), '') IS NOT NULL AND NULLIF(btrim(COALESCE(p_image_url, '')), '') IS NULL)
    OR (me.overall_rating IS NOT NULL AND p_overall_rating IS NULL)
    OR (NULLIF(me.attributes #>> '{bio,preferredFoot}', '') IS NOT NULL AND v_foot IS NULL)
    OR (NULLIF(me.attributes ->> 'playStyle', '') IS NOT NULL AND v_style IS NULL) THEN
    RAISE EXCEPTION 'Every part of your card is required; change it instead of clearing it' USING ERRCODE = '22023';
  END IF;

  v_bio := COALESCE(me.attributes -> 'bio', '{}'::jsonb) - 'preferredFoot';
  IF v_foot IS NOT NULL THEN v_bio := v_bio || jsonb_build_object('preferredFoot', v_foot); END IF;
  v_attributes := COALESCE(me.attributes, '{}'::jsonb) - 'stats' - 'bio' - 'playStyle';
  IF v_stats <> '{}'::jsonb THEN v_attributes := v_attributes || jsonb_build_object('stats', v_stats); END IF;
  IF v_bio <> '{}'::jsonb THEN v_attributes := v_attributes || jsonb_build_object('bio', v_bio); END IF;
  IF v_style IS NOT NULL THEN v_attributes := v_attributes || jsonb_build_object('playStyle', v_style); END IF;

  UPDATE public.players SET image_url = p_image_url, display_name = v_name, overall_rating = p_overall_rating, attributes = v_attributes
  WHERE id = me.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.captain_update_roster_player(
  p_membership_id uuid,
  p_position text,
  p_jersey_number integer,
  p_overall_rating integer,
  p_attributes jsonb,
  p_image_url text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
SET row_security TO 'off'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_dictator boolean;
  v_is_captain boolean;
  v_player uuid;
  v_entry uuid;
  v_season uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in';
  END IF;
  IF p_position IS NOT NULL AND p_position NOT IN
     ('GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'CF', 'ST') THEN
    RAISE EXCEPTION 'Choose a valid player position';
  END IF;
  IF p_jersey_number IS NOT NULL AND p_jersey_number NOT BETWEEN 0 AND 99 THEN
    RAISE EXCEPTION 'Jersey number must be between 0 and 99';
  END IF;
  -- Not set is allowed; a rating that is set must be 1..99. Nothing is filled in.
  IF p_overall_rating IS NOT NULL AND p_overall_rating NOT BETWEEN 1 AND 99 THEN
    RAISE EXCEPTION 'Overall rating must be between 1 and 99';
  END IF;
  IF jsonb_typeof(p_attributes) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Player attributes must be an object';
  END IF;

  v_is_dictator := public.is_dictator();
  v_is_captain := public.has_role('captain');

  SELECT rm.player_id, rm.team_entry_id, rm.season_id INTO v_player, v_entry, v_season
  FROM public.roster_memberships rm
  WHERE rm.id = p_membership_id;

  -- The roster place must be on the exact team entry the caller is assigned to. A missing place and someone else's
  -- place give the same error, so callers cannot discover which exist.
  IF NOT FOUND OR (NOT v_is_dictator AND NOT EXISTS (
       SELECT 1 FROM public.captain_assignments ca WHERE ca.team_entry_id = v_entry AND ca.user_id = v_uid)) THEN
    RAISE EXCEPTION 'Player is not part of your assigned roster';
  END IF;
  IF NOT v_is_dictator AND NOT v_is_captain THEN
    RAISE EXCEPTION 'Captain access is required to update players';
  END IF;
  -- The card is shared by every season; a captain edits it only through a current or upcoming season's roster.
  IF NOT v_is_dictator AND NOT public.season_is_writable(v_season) THEN
    RAISE EXCEPTION 'Only a current or upcoming season''s roster can be edited by its captain';
  END IF;

  BEGIN
    UPDATE public.roster_memberships SET position = p_position, jersey_number = p_jersey_number WHERE id = p_membership_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Jersey number % is already taken on this team', p_jersey_number;
  END;
  UPDATE public.players
  SET overall_rating = p_overall_rating, attributes = p_attributes, image_url = CASE WHEN p_image_url = '' THEN image_url ELSE p_image_url END
  WHERE id = v_player;
END;
$$;
