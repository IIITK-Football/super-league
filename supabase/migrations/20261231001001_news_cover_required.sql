-- A news article needs a cover image (owner, 2026-12-13). Signed-in writers (editors and dictators, through the API or
-- the Data API) cannot insert or edit an article without one; articles already stored stay as they are until edited.
-- It runs after the row-level security check, so a refused role is still told 42501. The 1024x512 size is checked by the upload route; the database only requires that a cover exists.
CREATE FUNCTION public.newsletter_require_cover()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NULLIF(btrim(COALESCE(NEW.image_url, '')), '') IS NULL THEN
    RAISE EXCEPTION 'An article needs a cover image' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER newsletter_require_cover AFTER INSERT OR UPDATE ON public.newsletter
  FOR EACH ROW EXECUTE FUNCTION public.newsletter_require_cover();
