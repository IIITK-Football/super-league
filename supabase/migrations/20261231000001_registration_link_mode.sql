-- "Registration link only" means the registration page is the one thing a season shows, so setting it turns the
-- season's Registration section on: for the season itself, or, when a whole division is set to it, for each of the
-- division's seasons that is not archived, hidden or completed. Turning it off again is left to the dictator.

CREATE OR REPLACE FUNCTION public.enable_registration_section(p_season uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  INSERT INTO public.season_sections (season_id, section_key, enabled, nav_visible, sort_order)
  SELECT p_season, t.key, true, true, t.default_sort_order FROM public.section_types t WHERE t.key = 'registration'
  ON CONFLICT (season_id, section_key) DO UPDATE SET enabled = true WHERE NOT public.season_sections.enabled;
$$;
REVOKE ALL ON FUNCTION public.enable_registration_section(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.season_link_mode_enables_registration()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.visibility = 'registration' AND NEW.archived_at IS NULL
     AND (TG_OP = 'INSERT' OR OLD.visibility IS DISTINCT FROM NEW.visibility) THEN
    PERFORM public.enable_registration_section(NEW.id);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER seasons_link_mode_enables_registration
  AFTER INSERT OR UPDATE OF visibility ON public.seasons
  FOR EACH ROW EXECUTE FUNCTION public.season_link_mode_enables_registration();

CREATE OR REPLACE FUNCTION public.division_link_mode_enables_registration()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.visibility = 'registration' AND (TG_OP = 'INSERT' OR OLD.visibility IS DISTINCT FROM NEW.visibility) THEN
    PERFORM public.enable_registration_section(s.id) FROM public.seasons s
    WHERE s.division_id = NEW.id AND s.archived_at IS NULL AND s.visibility <> 'hidden' AND s.status <> 'completed';
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER divisions_link_mode_enables_registration
  AFTER INSERT OR UPDATE OF visibility ON public.divisions
  FOR EACH ROW EXECUTE FUNCTION public.division_link_mode_enables_registration();

-- Seasons already in link mode get the section now.
SELECT public.enable_registration_section(s.id)
FROM public.seasons s JOIN public.divisions d ON d.id = s.division_id
WHERE s.archived_at IS NULL AND s.status <> 'completed'
  AND (s.visibility = 'registration' OR (d.visibility = 'registration' AND s.visibility <> 'hidden'));

-- With no season named, a division's current season is used as before; a season in link mode is never current, so
-- failing that the season reachable by its registration link is named (newest first). This lets /<division> of a
-- registration-only division be told apart from a division that does not exist. Otherwise unchanged.
CREATE OR REPLACE FUNCTION public.registration_scope(p_division text, p_season text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object(
    'division', jsonb_build_object('id', d.id, 'slug', d.slug, 'name', d.name, 'short_name', d.short_name,
      'logo_url', d.logo_url, 'primary_color', d.primary_color),
    'season', jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_current', s.is_current, 'status', s.status,
      'starts_on', s.starts_on, 'ends_on', s.ends_on, 'format', s.format, 'sort_order', s.sort_order,
      'season_sections', (SELECT COALESCE(jsonb_agg(jsonb_build_object('section_key', t.key, 'label', NULL, 'nav_visible', false,
          'sort_order', t.default_sort_order,
          'enabled', t.key IN ('registration', 'rules', 'teams') AND COALESCE(ss.enabled, t.default_enabled))), '[]'::jsonb)
        FROM public.section_types t
        LEFT JOIN public.season_sections ss ON ss.season_id = s.id AND ss.section_key = t.key)),
    'section_flags', public.section_flags(s))
  FROM public.divisions d
  JOIN public.seasons s ON s.division_id = d.id AND s.archived_at IS NULL AND s.visibility IN ('public', 'registration')
  WHERE d.slug = p_division AND d.archived_at IS NULL AND d.visibility IN ('public', 'registration')
    AND CASE WHEN p_season IS NULL THEN s.is_current OR s.visibility = 'registration' OR d.visibility = 'registration'
             ELSE s.slug = p_season END
  ORDER BY s.is_current DESC, s.sort_order, s.starts_on DESC NULLS LAST, s.slug DESC
  LIMIT 1;
$$;
