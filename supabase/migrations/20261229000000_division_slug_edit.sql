-- A dictator can change a division's slug (its address) as well as its other details. The slug is the division's
-- only stored address: everything else refers to the division by id, and the lookups by slug that remain are
-- one-time backfills, so a rename moves every page with it. Links shared with the old address stop working, which
-- the dashboard says before it saves. The format and uniqueness checks are the table's own (divisions_slug_format,
-- the unique slug), so a bad slug fails with 23514 and a taken one with 23505.
CREATE OR REPLACE FUNCTION public.update_division(p_division uuid, p_fields jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can update a division' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_fields) IS DISTINCT FROM 'object'
    OR p_fields - ARRAY['slug','name','short_name','description','logo_url','primary_color','secondary_color','visibility','archived'] <> '{}'::jsonb
    OR (p_fields ? 'slug' AND jsonb_typeof(p_fields->'slug') <> 'string')
    OR (p_fields ? 'name' AND jsonb_typeof(p_fields->'name') <> 'string')
    OR (p_fields ? 'visibility' AND jsonb_typeof(p_fields->'visibility') <> 'string')
    OR (p_fields ? 'archived' AND jsonb_typeof(p_fields->'archived') <> 'boolean') THEN
    RAISE EXCEPTION 'Invalid division fields' USING ERRCODE = '22023';
  END IF;
  UPDATE public.divisions d SET
    slug = COALESCE(btrim(p_fields->>'slug'), d.slug),
    name = COALESCE(btrim(p_fields->>'name'), d.name),
    short_name = CASE WHEN p_fields ? 'short_name' THEN p_fields->>'short_name' ELSE d.short_name END,
    description = CASE WHEN p_fields ? 'description' THEN p_fields->>'description' ELSE d.description END,
    logo_url = CASE WHEN p_fields ? 'logo_url' THEN p_fields->>'logo_url' ELSE d.logo_url END,
    primary_color = CASE WHEN p_fields ? 'primary_color' THEN p_fields->>'primary_color' ELSE d.primary_color END,
    secondary_color = CASE WHEN p_fields ? 'secondary_color' THEN p_fields->>'secondary_color' ELSE d.secondary_color END,
    visibility = CASE WHEN p_fields ? 'archived' THEN 'hidden' ELSE COALESCE(p_fields->>'visibility', d.visibility) END,
    archived_at = CASE p_fields->>'archived' WHEN 'true' THEN COALESCE(d.archived_at, now()) WHEN 'false' THEN NULL ELSE d.archived_at END
  WHERE d.id = p_division;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Division not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;
