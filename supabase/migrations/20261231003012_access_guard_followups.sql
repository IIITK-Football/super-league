-- A Dictator with a restriction cannot be the surviving administrator.
CREATE OR REPLACE FUNCTION public.keep_one_dictator()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF OLD.role = 'dictator' AND (TG_OP = 'DELETE' OR NEW.role <> 'dictator' OR NEW.user_id <> OLD.user_id) THEN
    PERFORM pg_advisory_xact_lock(221042, 19);
    IF NOT EXISTS (
      SELECT 1 FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
      WHERE ur.role = 'dictator' AND ur.user_id <> OLD.user_id AND u.email_confirmed_at IS NOT NULL
        AND NOT public.signin_email_restricted(u.email)
    ) THEN
      RAISE EXCEPTION 'The last Dictator able to sign in cannot be removed';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.keep_one_dictator() FROM PUBLIC, anon, authenticated;

-- Also apply season visibility to direct article reads.
CREATE OR REPLACE FUNCTION public.news_season_visible(p_season uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p_season IS NULL OR (
    public.season_section_readable(p_season, 'news') AND (
      public.is_dictator() OR public.has_role('editor') OR EXISTS (
        SELECT 1 FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
        WHERE s.id = p_season AND s.visibility = 'public' AND s.archived_at IS NULL
          AND d.visibility = 'public' AND d.archived_at IS NULL
      )
    )
  );
$$;
ALTER POLICY season_news_access ON public.newsletter USING (public.news_season_visible(season_id));
