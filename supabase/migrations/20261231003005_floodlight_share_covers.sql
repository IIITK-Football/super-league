-- Rebuild generated Stadium posters through the ordinary redraw workflow.
UPDATE public.matches m SET poster_stale = true
FROM public.seasons s
WHERE s.id = m.season_id AND s.poster_plate = 'stadium' AND m.share_image_url IS NOT NULL;

UPDATE public.seasons SET poster_plate = 'fog' WHERE poster_plate = 'stadium';
ALTER TABLE public.seasons DROP CONSTRAINT seasons_poster_plate;
ALTER TABLE public.seasons ADD CONSTRAINT seasons_poster_plate CHECK (poster_plate = 'fog');

-- An older open admin tab can still send its previous setting during rollout.
CREATE OR REPLACE FUNCTION public.set_season_poster_plate(p_season uuid, p_plate text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN RAISE EXCEPTION 'Only a dictator can change the poster background' USING ERRCODE = '42501'; END IF;
  IF p_plate IS DISTINCT FROM 'fog' AND p_plate IS DISTINCT FROM 'stadium' THEN
    RAISE EXCEPTION 'Choose Floodlight' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.seasons WHERE id = p_season) THEN
    RAISE EXCEPTION 'Season not found.' USING ERRCODE = 'P0002';
  END IF;
END
$$;

UPDATE public.share_site
SET cover_url = '/share/floodlight-1200x630.jpg', cover_alt = 'Super League under floodlights', updated_at = now()
WHERE cover_url = '/share/cover.jpg';

-- Keep the established resolver and public signatures while excluding elapsed clocks from share teasers.
DO $$
DECLARE
  resolver text := pg_get_functiondef('public.share_meta(text,jsonb)'::regprocedure);
  target text := pg_get_functiondef('public.share_target(text,text)'::regprocedure);
BEGIN
  resolver := replace(resolver, '''site_name'', v_site.site_name,',
    '''site_name'', v_site.site_name, ''fallback_image'', jsonb_build_object(''url'', v_site.cover_url, ''width'', 1200, ''height'', 630, ''type'', public.share_image_type(v_site.cover_url), ''alt'', v_site.cover_alt),');
  EXECUTE replace(resolver, 'WHEN v_match.status = ''live'' THEN ''Live now''',
    'WHEN v_match.status = ''live'' AND (v_match.live_deadline_at IS NULL OR v_match.live_deadline_at > statement_timestamp()) THEN ''Live now''');
  EXECUTE replace(target, 'AND m.status = ''live''',
    'AND m.status = ''live'' AND (m.live_deadline_at IS NULL OR m.live_deadline_at > statement_timestamp())');
END
$$;
