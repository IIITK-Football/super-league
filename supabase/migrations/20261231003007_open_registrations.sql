-- Discoverable registration windows for the signed-in profile. A link-only season can still be opened
-- from its existing link, but this list is limited to visible registration sections in public seasons.
CREATE FUNCTION public.open_registrations()
RETURNS TABLE (
  division_slug text,
  division_name text,
  season_slug text,
  season_name text,
  closes_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT d.slug, d.name, s.slug, s.name, r.closes_at
  FROM public.season_registration_settings r
  JOIN public.seasons s ON s.id = r.season_id
  JOIN public.divisions d ON d.id = s.division_id
  JOIN public.season_sections section ON section.season_id = s.id
    AND section.section_key = 'registration' AND section.enabled AND section.nav_visible
  WHERE d.visibility = 'public' AND d.archived_at IS NULL
    AND s.visibility = 'public' AND s.archived_at IS NULL
    AND r.opens_at <= now() AND r.closes_at > now()
  ORDER BY r.closes_at, d.sort_order, d.slug, s.slug;
$$;

REVOKE ALL ON FUNCTION public.open_registrations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_registrations() TO authenticated;
