ALTER TABLE public.stage_rank_overrides ADD COLUMN enabled boolean NOT NULL DEFAULT true;

ALTER POLICY "Read hand orders of visible stages" ON public.stage_rank_overrides
  USING (enabled AND EXISTS (SELECT 1 FROM public.competition_stages st WHERE st.id = stage_id));

CREATE POLICY "Dictators read paused hand orders" ON public.stage_rank_overrides FOR SELECT TO authenticated
  USING (public.is_dictator() AND EXISTS (SELECT 1 FROM public.competition_stages st WHERE st.id = stage_id));

CREATE OR REPLACE FUNCTION public.save_stage_overrides(p_stage uuid, p_scope text, p_team_ids uuid[], p_reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_group uuid;
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can order a table by hand' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.competition_stages WHERE id = p_stage AND kind = 'groups' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pools stage not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_scope IS NULL OR p_scope !~ '^([A-Z][A-Z0-9]?|best)$' THEN
    RAISE EXCEPTION 'Name a pool or best' USING ERRCODE = '22023';
  END IF;
  IF p_team_ids IS NULL OR cardinality(p_team_ids) = 0 THEN
    DELETE FROM public.stage_rank_overrides WHERE stage_id = p_stage AND scope = p_scope;
    RETURN;
  END IF;
  IF (SELECT count(DISTINCT t) FROM unnest(p_team_ids) t) <> cardinality(p_team_ids) THEN
    RAISE EXCEPTION 'A team appears once in an order' USING ERRCODE = '22023';
  END IF;
  IF p_scope = 'best' THEN
    IF EXISTS (SELECT 1 FROM unnest(p_team_ids) t WHERE NOT EXISTS (SELECT 1 FROM public.group_entries WHERE stage_id = p_stage AND team_id = t)) THEN
      RAISE EXCEPTION 'Only teams of this stage can be ordered' USING ERRCODE = '22023';
    END IF;
  ELSE
    SELECT id INTO v_group FROM public.competition_groups WHERE stage_id = p_stage AND code = p_scope;
    IF v_group IS NULL THEN
      RAISE EXCEPTION 'There is no pool %', p_scope USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(p_team_ids) t WHERE NOT EXISTS (SELECT 1 FROM public.group_entries WHERE group_id = v_group AND team_id = t)) THEN
      RAISE EXCEPTION 'Only teams of pool % can be ordered here', p_scope USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO public.stage_rank_overrides (stage_id, scope, team_ids, reason, enabled)
  VALUES (p_stage, p_scope, p_team_ids, nullif(btrim(p_reason), ''), true)
  ON CONFLICT (stage_id, scope) DO UPDATE SET team_ids = EXCLUDED.team_ids, reason = EXCLUDED.reason, enabled = true, updated_at = now();
END;
$$;

CREATE FUNCTION public.pause_stage_override(p_stage uuid, p_scope text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public.is_dictator() THEN
    RAISE EXCEPTION 'Only a dictator can change the order mode' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.competition_stages WHERE id = p_stage AND kind = 'groups' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pools stage not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_scope IS DISTINCT FROM 'best' AND NOT EXISTS (
    SELECT 1 FROM public.competition_groups WHERE stage_id = p_stage AND code = p_scope
  ) THEN
    RAISE EXCEPTION 'Name a pool or best' USING ERRCODE = '22023';
  END IF;
  UPDATE public.stage_rank_overrides SET enabled = false, updated_at = now()
    WHERE stage_id = p_stage AND scope = p_scope AND enabled;
END;
$$;

REVOKE ALL ON FUNCTION public.pause_stage_override(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pause_stage_override(uuid, text) TO authenticated, service_role;
