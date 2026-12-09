-- Media moves from the buckets' r2.dev addresses to their custom domains on superleague.dpdns.org (SL-073; the site
-- itself stays on pages.dev). Stored rows hold full media addresses (team crests, news images and the images inside
-- news bodies, and any other text or JSON column), so each old host is replaced by the new one wherever it appears.
-- r2.dev stays switched on until the owner has verified the new addresses, so nothing breaks in between.
--
-- public.rewrite_media_host(old, new) does the replacement and returns the rows changed per column. It is reversible by
-- swapping the arguments, never callable by any API role, and refuses anything but a bare host name.

CREATE FUNCTION public.rewrite_media_host(p_old text, p_new text)
RETURNS TABLE (table_name text, column_name text, rows_changed bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c record;
  n bigint;
BEGIN
  IF p_old !~ '^[a-z0-9.-]+$' OR p_new !~ '^[a-z0-9.-]+$' OR p_old = p_new THEN
    RAISE EXCEPTION 'rewrite_media_host takes two different bare host names' USING ERRCODE = '22023';
  END IF;
  FOR c IN
    SELECT col.table_name AS t, col.column_name AS k, col.data_type AS d
    FROM information_schema.columns col
    JOIN information_schema.tables tab ON tab.table_schema = col.table_schema AND tab.table_name = col.table_name
    WHERE col.table_schema = 'public' AND tab.table_type = 'BASE TABLE' AND col.table_name <> 'audit_log'
      AND col.data_type IN ('text', 'character varying', 'jsonb')
  LOOP
    IF c.d = 'jsonb' THEN
      EXECUTE format('UPDATE public.%I SET %I = replace(%I::text, %L, %L)::jsonb WHERE %I::text LIKE %L',
        c.t, c.k, c.k, 'https://' || p_old, 'https://' || p_new, c.k, '%https://' || p_old || '%');
    ELSE
      EXECUTE format('UPDATE public.%I SET %I = replace(%I, %L, %L) WHERE %I LIKE %L',
        c.t, c.k, c.k, 'https://' || p_old, 'https://' || p_new, c.k, '%https://' || p_old || '%');
    END IF;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN table_name := c.t; column_name := c.k; rows_changed := n; RETURN NEXT; END IF;
  END LOOP;
END
$$;
REVOKE ALL ON FUNCTION public.rewrite_media_host(text, text) FROM PUBLIC, anon, authenticated, service_role;

-- Production buckets (their r2.dev hosts are in api/src/lib/storage.ts) and the staging buckets browsers read.
-- A host that a database does not hold changes nothing, so the same list is safe everywhere.
DO $$
DECLARE pair text[];
BEGIN
  FOREACH pair SLICE 1 IN ARRAY ARRAY[
    ['pub-07c808f42c4640ceb3db8a0ef856e898.r2.dev', 'news-img.superleague.dpdns.org'],
    ['pub-2120148333e34c86923298628f99f20f.r2.dev', 'player-img.superleague.dpdns.org'],
    ['pub-faaac762b0254fb88c3967f021ced499.r2.dev', 'logos.superleague.dpdns.org'],
    ['pub-b7d837d92cb644838cb24feef9b3329e.r2.dev', 'video.superleague.dpdns.org'],
    ['pub-44b1a3890e2b40c4836f3a3c8e18f090.r2.dev', 'playstyles.superleague.dpdns.org'],
    ['pub-5fcbf3326b604a8284068a24252f1585.r2.dev', 'shots.superleague.dpdns.org'],
    ['pub-156b66d0ff7841bc9601620610a8ebd3.r2.dev', 'fresher-img.superleague.dpdns.org'],
    ['pub-c999a250934d4712a25333ceff10c73b.r2.dev', 'stg-news.superleague.dpdns.org'],
    ['pub-b62195e579bd4e96b5b0c15cb5e55bb7.r2.dev', 'stg-players.superleague.dpdns.org'],
    ['pub-489c77c12df044fc9c0f0ce27758deca.r2.dev', 'stg-logos.superleague.dpdns.org']
  ]
  LOOP
    PERFORM public.rewrite_media_host(pair[1], pair[2]);
  END LOOP;
END $$;
