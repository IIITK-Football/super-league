-- Porting stored media into the organised buckets (D-06). Every existing file is copied, never moved: the old
-- buckets and their addresses stay untouched, so the port can be undone at any point.
--
-- media_moves holds one row per reference: the object in an old bucket, the key it gets in the new bucket, and the
-- single cell (table, column, row) whose address changes. An object nothing refers to gets a row without a cell, so it
-- is still copied (to archive/). media_rewrite_log keeps every cell's exact old and new text, which makes
-- undo_media_moves() exact. Only a dictator can read or write any of it.

CREATE TABLE public.media_moves (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('players', 'logos', 'news', 'playstyles', 'video', 'screenshots')),
  old_bucket text NOT NULL,
  old_key text NOT NULL,
  old_url text,
  new_key text NOT NULL,
  new_url text,
  rewrite_table text,
  rewrite_column text,
  rewrite_row_id text,
  content_type text,
  size bigint,
  sha256 text,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'verified', 'failed')),
  error text,
  planned_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz,
  applied_at timestamptz,
  CONSTRAINT media_moves_cell CHECK ((rewrite_table IS NULL) = (rewrite_column IS NULL) AND (rewrite_table IS NULL) = (rewrite_row_id IS NULL)
    AND (rewrite_table IS NULL) = (old_url IS NULL) AND (rewrite_table IS NULL) = (new_url IS NULL))
);
CREATE UNIQUE INDEX media_moves_reference ON public.media_moves (old_bucket, old_key, coalesce(rewrite_table, ''), coalesce(rewrite_column, ''), coalesce(rewrite_row_id, ''));
CREATE INDEX media_moves_status ON public.media_moves (purpose, status);

CREATE TABLE public.media_rewrite_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  move_id bigint NOT NULL REFERENCES public.media_moves (id) ON DELETE CASCADE,
  table_name text NOT NULL,
  column_name text NOT NULL,
  row_id text NOT NULL,
  old_value text NOT NULL,
  new_value text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz
);
CREATE INDEX media_rewrite_log_open ON public.media_rewrite_log (move_id) WHERE undone_at IS NULL;

ALTER TABLE public.media_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_rewrite_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.media_moves, public.media_rewrite_log FROM anon, authenticated;
CREATE POLICY media_moves_dictator_read ON public.media_moves FOR SELECT TO authenticated USING (public.is_dictator());
CREATE POLICY media_rewrite_log_dictator_read ON public.media_rewrite_log FOR SELECT TO authenticated USING (public.is_dictator());
GRANT SELECT ON public.media_moves, public.media_rewrite_log TO authenticated;

-- The columns a media address can be rewritten in: every text or jsonb column of an ordinary public table that has an
-- id, except the audit trail and this port's own tables.
CREATE FUNCTION public.media_cells()
RETURNS TABLE (table_name text, column_name text, data_type text)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT col.table_name::text, col.column_name::text, col.data_type::text
  FROM information_schema.columns col
  JOIN information_schema.tables tab ON tab.table_schema = col.table_schema AND tab.table_name = col.table_name
  WHERE col.table_schema = 'public' AND tab.table_type = 'BASE TABLE'
    AND col.table_name NOT IN ('audit_log', 'media_moves', 'media_rewrite_log')
    AND col.data_type IN ('text', 'character varying', 'jsonb')
    AND EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_schema = 'public' AND k.table_name = col.table_name AND k.column_name = 'id')
$$;

-- Every stored address that starts with one of the given prefixes (e.g. https://pub-abc.r2.dev), with the cell it is in.
CREATE FUNCTION public.media_references(p_prefixes text[])
RETURNS TABLE (table_name text, column_name text, row_id text, url text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c record;
  pattern text;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can read media references.' USING ERRCODE = '42501';
  END IF;
  IF p_prefixes IS NULL OR cardinality(p_prefixes) = 0 THEN RETURN; END IF;
  SELECT '((?:' || string_agg(regexp_replace(p, '([.\\/?+*(){}|\[\]^$])', '\\\1', 'g'), '|') || ')/[^"''\s<>)\\]+)' INTO pattern
  FROM unnest(p_prefixes) AS p;
  FOR c IN SELECT * FROM public.media_cells() LOOP
    RETURN QUERY EXECUTE format(
      'SELECT DISTINCT %L::text, %L::text, t.id::text, g.m[1] FROM public.%I t, LATERAL regexp_matches(t.%I::text, %L, ''g'') AS g(m)',
      c.table_name, c.column_name, c.table_name, c.column_name, pattern);
  END LOOP;
END
$$;

-- Records the plan in chunks. The first chunk clears the rows not yet verified or applied; every chunk then adds its
-- moves. A move already verified for the same key is kept as it is, so a re-plan never repeats a verified copy.
CREATE FUNCTION public.media_save_plan_chunk(p_moves jsonb, p_first boolean)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can plan a media port.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_moves) <> 'array' THEN
    RAISE EXCEPTION 'The plan must be a list of moves.' USING ERRCODE = '22023';
  END IF;
  IF p_first THEN
    DELETE FROM public.media_moves WHERE status <> 'verified' AND applied_at IS NULL;
  END IF;
  INSERT INTO public.media_moves (purpose, old_bucket, old_key, old_url, new_key, new_url, rewrite_table, rewrite_column, rewrite_row_id, content_type, size)
  SELECT x.purpose, x.old_bucket, x.old_key, x.old_url, x.new_key, x.new_url, x.rewrite_table, x.rewrite_column, x.rewrite_row_id, x.content_type, x.size
  FROM jsonb_to_recordset(p_moves) AS x (purpose text, old_bucket text, old_key text, old_url text, new_key text, new_url text,
    rewrite_table text, rewrite_column text, rewrite_row_id text, content_type text, size bigint)
  ON CONFLICT (old_bucket, old_key, coalesce(rewrite_table, ''), coalesce(rewrite_column, ''), coalesce(rewrite_row_id, ''))
  DO UPDATE SET new_key = excluded.new_key, new_url = excluded.new_url, purpose = excluded.purpose, status = 'planned', sha256 = NULL, verified_at = NULL
    WHERE public.media_moves.applied_at IS NULL AND public.media_moves.new_key <> excluded.new_key;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;

-- The next moves still to copy.
CREATE FUNCTION public.media_next_moves(p_limit integer DEFAULT 10)
RETURNS SETOF public.media_moves
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can copy media.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT * FROM public.media_moves WHERE status <> 'verified' ORDER BY id LIMIT greatest(1, least(coalesce(p_limit, 10), 50));
END
$$;

-- The copy is read back and compared before a move is marked verified.
CREATE FUNCTION public.media_finish_move(p_id bigint, p_status text, p_sha256 text, p_size bigint, p_type text, p_error text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can copy media.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('verified', 'failed') THEN
    RAISE EXCEPTION 'A finished move is verified or failed.' USING ERRCODE = '22023';
  END IF;
  IF p_status = 'verified' AND (p_sha256 IS NULL OR p_size IS NULL) THEN
    RAISE EXCEPTION 'A verified move needs its checksum and size.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.media_moves SET status = p_status, sha256 = p_sha256, size = coalesce(p_size, size), content_type = coalesce(p_type, content_type),
    error = left(p_error, 300), verified_at = CASE WHEN p_status = 'verified' THEN now() END
  WHERE id = p_id AND applied_at IS NULL;
END
$$;

-- Counts per purpose for the dictator's screen.
CREATE FUNCTION public.media_port_status()
RETURNS TABLE (purpose text, planned bigint, verified bigint, failed bigint, applied bigint, to_rewrite bigint, bytes bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can read the media port.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT m.purpose, count(*) FILTER (WHERE m.status = 'planned'), count(*) FILTER (WHERE m.status = 'verified'),
    count(*) FILTER (WHERE m.status = 'failed'), count(*) FILTER (WHERE m.applied_at IS NOT NULL),
    count(*) FILTER (WHERE m.rewrite_table IS NOT NULL), coalesce(sum(m.size), 0)::bigint
  FROM public.media_moves m GROUP BY m.purpose ORDER BY m.purpose;
END
$$;

-- Points every referenced cell at the new address, only when every referencing move is verified.
CREATE FUNCTION public.apply_media_moves()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  m record;
  kind text;
  before text;
  n integer := 0;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can apply a media port.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.media_moves WHERE status <> 'verified') THEN
    RAISE EXCEPTION 'Every file must be copied and verified before the addresses change.' USING ERRCODE = '55000';
  END IF;
  FOR m IN SELECT * FROM public.media_moves WHERE rewrite_table IS NOT NULL AND applied_at IS NULL ORDER BY id LOOP
    SELECT c.data_type INTO kind FROM public.media_cells() c WHERE c.table_name = m.rewrite_table AND c.column_name = m.rewrite_column;
    IF kind IS NULL THEN
      RAISE EXCEPTION 'Cannot rewrite %.%: not a media column.', m.rewrite_table, m.rewrite_column USING ERRCODE = '22023';
    END IF;
    EXECUTE format('SELECT %I::text FROM public.%I WHERE id::text = %L', m.rewrite_column, m.rewrite_table, m.rewrite_row_id) INTO before;
    IF before IS NOT NULL AND position(m.old_url IN before) > 0 THEN
      IF kind = 'jsonb' THEN
        EXECUTE format('UPDATE public.%I SET %I = replace(%I::text, %L, %L)::jsonb WHERE id::text = %L', m.rewrite_table, m.rewrite_column, m.rewrite_column, m.old_url, m.new_url, m.rewrite_row_id);
      ELSE
        EXECUTE format('UPDATE public.%I SET %I = replace(%I, %L, %L) WHERE id::text = %L', m.rewrite_table, m.rewrite_column, m.rewrite_column, m.old_url, m.new_url, m.rewrite_row_id);
      END IF;
      INSERT INTO public.media_rewrite_log (move_id, table_name, column_name, row_id, old_value, new_value)
      VALUES (m.id, m.rewrite_table, m.rewrite_column, m.rewrite_row_id, before, replace(before, m.old_url, m.new_url));
      n := n + 1;
    END IF;
    UPDATE public.media_moves SET applied_at = now() WHERE id = m.id;
  END LOOP;
  RETURN n;
END
$$;

-- Puts every rewritten cell back exactly as it was (newest first), and re-opens the moves.
CREATE FUNCTION public.undo_media_moves()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  l record;
  kind text;
  n integer := 0;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can undo a media port.' USING ERRCODE = '42501';
  END IF;
  FOR l IN SELECT * FROM public.media_rewrite_log WHERE undone_at IS NULL ORDER BY id DESC LOOP
    SELECT c.data_type INTO kind FROM public.media_cells() c WHERE c.table_name = l.table_name AND c.column_name = l.column_name;
    IF kind = 'jsonb' THEN
      EXECUTE format('UPDATE public.%I SET %I = %L::jsonb WHERE id::text = %L', l.table_name, l.column_name, l.old_value, l.row_id);
    ELSE
      EXECUTE format('UPDATE public.%I SET %I = %L WHERE id::text = %L', l.table_name, l.column_name, l.old_value, l.row_id);
    END IF;
    UPDATE public.media_rewrite_log SET undone_at = now() WHERE id = l.id;
    n := n + 1;
  END LOOP;
  UPDATE public.media_moves SET applied_at = NULL WHERE applied_at IS NOT NULL;
  RETURN n;
END
$$;

REVOKE ALL ON FUNCTION public.media_cells(), public.media_references(text[]), public.media_save_plan_chunk(jsonb, boolean), public.media_next_moves(integer),
  public.media_finish_move(bigint, text, text, bigint, text, text), public.media_port_status(), public.apply_media_moves(), public.undo_media_moves()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.media_references(text[]), public.media_save_plan_chunk(jsonb, boolean), public.media_next_moves(integer),
  public.media_finish_move(bigint, text, text, bigint, text, text), public.media_port_status(), public.apply_media_moves(), public.undo_media_moves()
  TO authenticated;

CREATE TRIGGER audit_media_moves AFTER INSERT OR UPDATE OR DELETE ON public.media_moves
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('purpose,old_bucket,old_key');
