-- The home page's settings, set by a dictator: the division the home page opens on, the showcase video and the
-- order of the news carousel.
--
-- * public.home_settings holds one row. The video is an HLS folder the owner uploads to the video bucket under a name
--   the app fixes: home-v<video_version>/. A null version means no video has been published and the site plays its
--   built-in clip. video_starts are the showcase start times in seconds; visits take them in turn.
-- * public.home_carousel_items lists the chosen articles in order. None chosen means the latest five.
-- * Everyone reads both. Only a dictator writes them (row level security), normally through save_home_settings, which
--   replaces the settings in one transaction. Every change is recorded in the audit history.
-- Forward-only and additive.

CREATE TABLE public.home_settings (
  id boolean PRIMARY KEY DEFAULT true CONSTRAINT home_settings_one_row CHECK (id),
  current_division_id uuid REFERENCES public.divisions (id) ON DELETE SET NULL,
  video_version integer CONSTRAINT home_settings_video_version CHECK (video_version BETWEEN 1 AND 9999),
  video_starts numeric[] NOT NULL DEFAULT '{}'
    CONSTRAINT home_settings_video_starts CHECK (
      cardinality(video_starts) <= 20 AND array_position(video_starts, NULL) IS NULL
      AND 0 <= ALL (video_starts) AND 86400 > ALL (video_starts))
);
COMMENT ON TABLE public.home_settings IS 'The home page settings: one row, written by a dictator.';
INSERT INTO public.home_settings (id) VALUES (true);

CREATE TABLE public.home_carousel_items (
  newsletter_id uuid PRIMARY KEY REFERENCES public.newsletter (id) ON DELETE CASCADE,
  position integer NOT NULL CONSTRAINT home_carousel_items_position CHECK (position BETWEEN 1 AND 10),
  CONSTRAINT home_carousel_items_position_once UNIQUE (position)
);
COMMENT ON TABLE public.home_carousel_items IS 'The articles of the home news carousel in order; none means the latest five.';

ALTER TABLE public.home_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.home_carousel_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Everyone reads the home settings" ON public.home_settings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Dictators change the home settings" ON public.home_settings FOR UPDATE TO authenticated
  USING (public.is_dictator()) WITH CHECK (public.is_dictator());
CREATE POLICY "Everyone reads the home carousel" ON public.home_carousel_items FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Dictators change the home carousel" ON public.home_carousel_items FOR ALL TO authenticated
  USING (public.is_dictator()) WITH CHECK (public.is_dictator());

REVOKE ALL ON public.home_settings, public.home_carousel_items FROM anon, authenticated, service_role;
GRANT SELECT ON public.home_settings, public.home_carousel_items TO anon, authenticated, service_role;
GRANT UPDATE ON public.home_settings TO authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.home_carousel_items TO authenticated, service_role;

CREATE TRIGGER audit_home_settings AFTER INSERT OR UPDATE OR DELETE ON public.home_settings
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_home_carousel_items AFTER INSERT OR UPDATE OR DELETE ON public.home_carousel_items
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('newsletter_id');

CREATE FUNCTION public.save_home_settings(p_current_division uuid, p_video_version integer, p_video_starts numeric[], p_news uuid[])
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE
  v_news uuid[] := COALESCE(p_news, '{}');
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change the home page' USING ERRCODE = '42501';
  END IF;
  IF p_current_division IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.divisions WHERE id = p_current_division AND visibility = 'public' AND archived_at IS NULL) THEN
    RAISE EXCEPTION 'The current division must be a public division' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_news) > 10 OR array_position(v_news, NULL) IS NOT NULL
    OR cardinality(v_news) <> (SELECT count(DISTINCT n) FROM unnest(v_news) AS n) THEN
    RAISE EXCEPTION 'Choose at most ten different articles' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.newsletter WHERE id = ANY (v_news)) <> cardinality(v_news) THEN
    RAISE EXCEPTION 'An article no longer exists; reload and choose again' USING ERRCODE = '22023';
  END IF;
  UPDATE public.home_settings SET current_division_id = p_current_division, video_version = p_video_version,
    video_starts = COALESCE(p_video_starts, '{}') WHERE id;
  DELETE FROM public.home_carousel_items WHERE newsletter_id IS NOT NULL;
  INSERT INTO public.home_carousel_items (newsletter_id, position)
    SELECT n, ord FROM unnest(v_news) WITH ORDINALITY AS u(n, ord);
END;
$$;
REVOKE ALL ON FUNCTION public.save_home_settings(uuid, integer, numeric[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_home_settings(uuid, integer, numeric[], uuid[]) TO authenticated;
