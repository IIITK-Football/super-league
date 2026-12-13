-- Fixture share posters (SL-128, part 1). A poster is drawn in the browser of a dictator or the match's scorer and
-- uploaded once; the Worker stores the files and records them here through record_match_poster, the only writer
-- (the poster columns carry no UPDATE grant, so the Data API cannot set them directly).
--
-- * matches.share_image_url: the 1200×630 JPEG for link previews (also added by the link-preview work, SL-129; both
--   use ADD COLUMN IF NOT EXISTS so either may land first). poster_master_url is the 2400×1260 PNG.
-- * The previous version's files are kept for rollback; record_match_poster returns the files it releases (anything
--   older), and the Worker deletes them.
-- * poster_stale: set by the database when what the poster shows changes: the kick-off, venue, stage or teams; the
--   match's bracket slot; a team's name, short name or logo; a pictured player's portrait; a pictured player leaving
--   that season's roster. Only a stored poster can go stale; a missing one is simply needed.
-- * poster_needed: a scheduled fixture with both teams set and no poster, or a stale one. Knockout fixtures whose
--   teams are not known yet are never due.
-- Every change is recorded by the existing audit_matches trigger (who, when, which players and files).
-- Forward-only.

ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS share_image_url text;
ALTER TABLE public.matches
  ADD COLUMN poster_master_url text,
  ADD COLUMN poster_previous_url text,
  ADD COLUMN poster_previous_master_url text,
  ADD COLUMN poster_version integer NOT NULL DEFAULT 0,
  ADD COLUMN poster_layout text CONSTRAINT matches_poster_layout_check CHECK (poster_layout IN ('players', 'logos')),
  ADD COLUMN poster_home_player uuid REFERENCES public.players(id) ON DELETE SET NULL,
  ADD COLUMN poster_away_player uuid REFERENCES public.players(id) ON DELETE SET NULL,
  ADD COLUMN poster_drawn_at timestamptz,
  ADD COLUMN poster_stale boolean NOT NULL DEFAULT false;
ALTER TABLE public.matches
  ADD COLUMN poster_needed boolean GENERATED ALWAYS AS (
    status = 'scheduled' AND home_team_id IS NOT NULL AND away_team_id IS NOT NULL
    AND (share_image_url IS NULL OR poster_stale)) STORED;

COMMENT ON COLUMN public.matches.share_image_url IS 'The fixture''s link-preview image (1200×630 JPEG): the current generated poster. Written only by record_match_poster.';
COMMENT ON COLUMN public.matches.poster_stale IS 'Set by the database when something the stored poster shows has changed; cleared when a new poster is recorded.';
COMMENT ON COLUMN public.matches.poster_needed IS 'A scheduled fixture with both teams set and no poster, or a stale one.';

-- Staleness ----------------------------------------------------------------------------------------------------------
-- The match's own fields: a BEFORE trigger, so the flag is set in the same row write.
CREATE FUNCTION public.matches_poster_stale()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF NEW.share_image_url IS NOT NULL AND NEW.share_image_url IS NOT DISTINCT FROM OLD.share_image_url
     AND (NEW.date IS DISTINCT FROM OLD.date OR NEW.venue IS DISTINCT FROM OLD.venue OR NEW.stage_id IS DISTINCT FROM OLD.stage_id
          OR NEW.home_team_id IS DISTINCT FROM OLD.home_team_id OR NEW.away_team_id IS DISTINCT FROM OLD.away_team_id) THEN
    NEW.poster_stale := true;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER matches_poster_stale BEFORE UPDATE OF date, venue, stage_id, home_team_id, away_team_id ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.matches_poster_stale();

-- Changes elsewhere are made by people who may not write matches (a captain changing the logo), so these run as the
-- owner. They only ever set the flag on matches that have a poster.
CREATE FUNCTION public.posters_stale_for_slot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  UPDATE public.matches SET poster_stale = true
  WHERE share_image_url IS NOT NULL AND NOT poster_stale
    AND id IN ((CASE WHEN TG_OP <> 'INSERT' THEN OLD.match_id END), (CASE WHEN TG_OP <> 'DELETE' THEN NEW.match_id END));
  RETURN NULL;
END;
$$;
CREATE TRIGGER bracket_slots_poster_stale AFTER INSERT OR DELETE OR UPDATE OF match_id, code, round_label ON public.bracket_slots
  FOR EACH ROW EXECUTE FUNCTION public.posters_stale_for_slot();

CREATE FUNCTION public.posters_stale_for_team()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NEW.name IS DISTINCT FROM OLD.name OR NEW.short_name IS DISTINCT FROM OLD.short_name OR NEW.logo_url IS DISTINCT FROM OLD.logo_url THEN
    UPDATE public.matches SET poster_stale = true
    WHERE share_image_url IS NOT NULL AND NOT poster_stale AND (home_team_id = NEW.id OR away_team_id = NEW.id);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER teams_poster_stale AFTER UPDATE OF name, short_name, logo_url ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.posters_stale_for_team();

CREATE FUNCTION public.posters_stale_for_portrait()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NEW.image_url IS DISTINCT FROM OLD.image_url THEN
    UPDATE public.matches SET poster_stale = true
    WHERE share_image_url IS NOT NULL AND NOT poster_stale AND (poster_home_player = NEW.id OR poster_away_player = NEW.id);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER players_poster_stale AFTER UPDATE OF image_url ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.posters_stale_for_portrait();

-- A pictured player who leaves the season's roster (or moves to another team in it).
CREATE FUNCTION public.posters_stale_for_roster()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.team_entry_id IS DISTINCT FROM OLD.team_entry_id OR NEW.season_id IS DISTINCT FROM OLD.season_id
     OR NEW.player_id IS DISTINCT FROM OLD.player_id THEN
    UPDATE public.matches SET poster_stale = true
    WHERE share_image_url IS NOT NULL AND NOT poster_stale AND season_id = OLD.season_id
      AND (poster_home_player = OLD.player_id OR poster_away_player = OLD.player_id);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER roster_memberships_poster_stale AFTER DELETE OR UPDATE OF team_entry_id, season_id, player_id ON public.roster_memberships
  FOR EACH ROW EXECUTE FUNCTION public.posters_stale_for_roster();

REVOKE ALL ON FUNCTION public.matches_poster_stale(), public.posters_stale_for_slot(), public.posters_stale_for_team(),
  public.posters_stale_for_portrait(), public.posters_stale_for_roster() FROM PUBLIC, anon, authenticated;

-- Recording a poster -------------------------------------------------------------------------------------------------
-- A dictator, or a scorer assigned to the match (can_score). The files must be this match's own poster files, named by
-- their content hash: posters/<match>/<hash>.jpg and the PNG master with the same hash. A 'players' poster names one
-- player per side, each on that team's roster in the match's season; a 'logos' poster names none.
-- Returns { version, share_image_url, released: [files no longer kept] }.
CREATE FUNCTION public.record_match_poster(p_match uuid, p_url text, p_master_url text, p_layout text,
  p_home_player uuid DEFAULT NULL, p_away_player uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
SET row_security TO 'off'
AS $$
DECLARE
  v_match public.matches%ROWTYPE;
  v_hash text;
  v_released text[] := '{}';
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_score(p_match) THEN
    RAISE EXCEPTION 'Only a dictator, or a scorer assigned to this match, can record its poster' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_match FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_match.home_team_id IS NULL OR v_match.away_team_id IS NULL THEN
    RAISE EXCEPTION 'A fixture needs both teams before it has a poster' USING ERRCODE = '23514';
  END IF;

  v_hash := substring(coalesce(p_url, '') FROM '^https?://[^?#]+/posters/' || p_match::text || '/([0-9a-f]{16,64})\.jpg$');
  IF v_hash IS NULL OR coalesce(p_master_url, '') !~ ('^https?://[^?#]+/posters/' || p_match::text || '/' || v_hash || '\.png$') THEN
    RAISE EXCEPTION 'A poster must be this match''s own stored poster files' USING ERRCODE = '22023';
  END IF;

  IF p_layout = 'players' THEN
    IF p_home_player IS NULL OR p_away_player IS NULL
       OR NOT EXISTS (SELECT 1 FROM public.roster_memberships r JOIN public.team_entries e ON e.id = r.team_entry_id
                      WHERE r.player_id = p_home_player AND e.season_id = v_match.season_id AND e.team_id = v_match.home_team_id)
       OR NOT EXISTS (SELECT 1 FROM public.roster_memberships r JOIN public.team_entries e ON e.id = r.team_entry_id
                      WHERE r.player_id = p_away_player AND e.season_id = v_match.season_id AND e.team_id = v_match.away_team_id) THEN
      RAISE EXCEPTION 'A poster pictures one player from each team''s roster in this season' USING ERRCODE = '22023';
    END IF;
  ELSIF p_layout = 'logos' THEN
    IF p_home_player IS NOT NULL OR p_away_player IS NOT NULL THEN
      RAISE EXCEPTION 'A logos-only poster pictures no players' USING ERRCODE = '22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'The poster layout is players or logos' USING ERRCODE = '22023';
  END IF;

  IF p_url IS DISTINCT FROM v_match.share_image_url THEN
    -- The previous version is released; the current one becomes the previous.
    v_released := array_remove(array_remove(ARRAY[v_match.poster_previous_url, v_match.poster_previous_master_url], NULL), p_url);
    v_released := array_remove(v_released, p_master_url);
    UPDATE public.matches SET
      poster_previous_url = share_image_url, poster_previous_master_url = poster_master_url,
      share_image_url = p_url, poster_master_url = p_master_url
    WHERE id = p_match;
  END IF;
  UPDATE public.matches SET
    poster_version = poster_version + 1, poster_layout = p_layout,
    poster_home_player = p_home_player, poster_away_player = p_away_player,
    poster_drawn_at = now(), poster_stale = false
  WHERE id = p_match
  RETURNING poster_version INTO v_match.poster_version;

  RETURN jsonb_build_object('version', v_match.poster_version, 'share_image_url', p_url, 'released', to_jsonb(v_released));
END;
$$;
REVOKE ALL ON FUNCTION public.record_match_poster(uuid, text, text, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_match_poster(uuid, text, text, text, uuid, uuid) TO authenticated, service_role;
