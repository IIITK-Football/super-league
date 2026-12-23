-- An editor's preference can survive a poster that temporarily pictures only crests.
CREATE TABLE public.match_poster_preferences (
  match_id uuid PRIMARY KEY REFERENCES public.matches(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('auto', 'manual', 'crests')),
  home_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  away_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL,
  CHECK (mode = 'manual' OR (home_player_id IS NULL AND away_player_id IS NULL))
);
ALTER TABLE public.match_poster_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.match_poster_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.match_poster_preferences TO authenticated;
CREATE POLICY "Poster editors read fixture preferences" ON public.match_poster_preferences
  FOR SELECT TO authenticated USING (public.can_score(match_id));

CREATE FUNCTION public.record_match_poster_with_preference(
  p_match uuid, p_url text, p_master_url text, p_layout text, p_home_player uuid, p_away_player uuid,
  p_expected_version integer, p_mode text, p_chosen_home uuid, p_chosen_away uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  m public.matches%ROWTYPE;
  result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_score(p_match) THEN
    RAISE EXCEPTION 'Only a dictator or the assigned scorer can record this poster' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO m FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002'; END IF;
  IF p_expected_version IS DISTINCT FROM m.poster_version THEN
    RAISE EXCEPTION 'The current poster changed. Reload and preview it again.' USING ERRCODE = 'PT409';
  END IF;

  IF p_mode IS NOT NULL THEN
    IF p_mode NOT IN ('auto', 'manual', 'crests')
       OR (p_mode <> 'manual' AND (p_chosen_home IS NOT NULL OR p_chosen_away IS NOT NULL))
       OR (p_mode = 'crests' AND p_layout <> 'logos') THEN
      RAISE EXCEPTION 'Choose a valid poster preference' USING ERRCODE = '22023';
    END IF;
    IF p_mode = 'manual' AND (
      NOT EXISTS (SELECT 1 FROM public.roster_memberships r JOIN public.team_entries e ON e.id = r.team_entry_id
                  WHERE r.player_id = p_chosen_home AND e.season_id = m.season_id AND e.team_id = m.home_team_id)
      OR NOT EXISTS (SELECT 1 FROM public.roster_memberships r JOIN public.team_entries e ON e.id = r.team_entry_id
                     WHERE r.player_id = p_chosen_away AND e.season_id = m.season_id AND e.team_id = m.away_team_id)
      OR (p_layout = 'players' AND (p_home_player IS DISTINCT FROM p_chosen_home OR p_away_player IS DISTINCT FROM p_chosen_away))
    ) THEN
      RAISE EXCEPTION 'Choose a current player from each team' USING ERRCODE = '22023';
    END IF;
  END IF;

  result := public.record_match_poster(p_match, p_url, p_master_url, p_layout, p_home_player, p_away_player);
  IF p_mode IS NOT NULL THEN
    INSERT INTO public.match_poster_preferences (match_id, mode, home_player_id, away_player_id)
    VALUES (p_match, p_mode, p_chosen_home, p_chosen_away)
    ON CONFLICT (match_id) DO UPDATE SET mode = EXCLUDED.mode, home_player_id = EXCLUDED.home_player_id,
      away_player_id = EXCLUDED.away_player_id;
  END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.record_match_poster_with_preference(uuid, text, text, text, uuid, uuid, integer, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_match_poster_with_preference(uuid, text, text, text, uuid, uuid, integer, text, uuid, uuid) TO authenticated;
