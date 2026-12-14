-- The deadline belongs to the match, so a new half, pause or correction cannot extend it.
ALTER TABLE public.matches ADD COLUMN live_deadline_at timestamptz;
CREATE INDEX matches_live_deadline_idx ON public.matches (live_deadline_at) WHERE status = 'live';

CREATE OR REPLACE FUNCTION public.matches_clock_cache()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  at integer[];
BEGIN
  IF NEW.status = 'live' AND NEW.live_deadline_at IS NULL THEN
    NEW.live_deadline_at := coalesce(NEW.period_started_at, statement_timestamp()) + interval '150 minutes';
  END IF;
  IF NEW.status = 'live' AND NEW.live_deadline_at <= statement_timestamp() THEN
    NEW.status := 'awaiting_result';
  END IF;
  IF NEW.status = 'awaiting_result' AND NEW.period_started_at IS NOT NULL THEN
    NEW.period_elapsed_seconds := least(35999.999, public.clock_elapsed(NEW.period_started_at,
      NEW.period_elapsed_seconds, coalesce(NEW.live_deadline_at, statement_timestamp())));
    NEW.period_started_at := NULL;
  END IF;
  IF NEW.status = 'completed' AND NEW.period <> 'finished' THEN
    NEW.period_elapsed_seconds := least(35999.999, public.clock_elapsed(NEW.period_started_at, NEW.period_elapsed_seconds, least(now(), coalesce(NEW.live_deadline_at, now()))));
    NEW.period_started_at := NULL;
    NEW.period := 'finished';
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'completed' AND NEW.status <> 'completed' AND NEW.period = 'finished' THEN
    NEW.period := 'full_time_pending';
  END IF;

  IF NEW.period = 'not_started' THEN
    RETURN NEW;
  END IF;
  NEW.minute := CASE NEW.period
    WHEN 'half_time' THEN 'HT'
    WHEN 'extra_break' THEN 'ET HT'
    WHEN 'penalties' THEN 'Pens'
    WHEN 'full_time_pending' THEN 'FT'
    WHEN 'finished' THEN 'FT'
    ELSE NULL END;
  IF NEW.minute IS NULL THEN
    at := public.clock_minute(NEW.period, NEW.half_minutes, NEW.extra_half_minutes,
            public.clock_elapsed(NEW.period_started_at, NEW.period_elapsed_seconds, now()));
    NEW.minute := at[1] || coalesce('+' || at[2], '') || '''';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.match_clock(p_match uuid, p_action text, p_args jsonb DEFAULT '{}'::jsonb, p_at timestamptz DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  m public.matches%ROWTYPE;
  at timestamptz;
  elapsed numeric;
  mins integer[];
  n integer;
  playing boolean;
  level boolean;
  choice text;
BEGIN
  IF NOT (public.can_score(p_match) OR public.can_referee(p_match)) THEN
    RAISE EXCEPTION 'Only a dictator or this match''s scorer or referee runs its clock' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO m FROM public.matches WHERE id = p_match FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found' USING ERRCODE = 'P0002';
  END IF;
  IF m.result_kind <> 'played' THEN
    RAISE EXCEPTION 'This match has an awarded result and no clock' USING ERRCODE = '23514';
  END IF;

  IF m.status = 'awaiting_result' OR m.live_deadline_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'The match clock has expired. The scorer can confirm the result.' USING ERRCODE = '22023';
  END IF;

  at := least(now(), greatest(coalesce(p_at, now()), now() - interval '6 hours', coalesce(m.period_started_at, '-infinity')));
  elapsed := least(35999.999, public.clock_elapsed(m.period_started_at, m.period_elapsed_seconds, at));
  playing := m.period IN ('first_half', 'second_half', 'extra_first', 'extra_second');
  level := m.home_score IS NOT DISTINCT FROM m.away_score;

  CASE p_action
  WHEN 'start' THEN
    IF m.period = 'not_started' THEN
      n := coalesce((p_args->>'half_minutes')::integer, m.half_minutes);
      IF n NOT BETWEEN 1 AND 60 THEN
        RAISE EXCEPTION 'A half is from 1 to 60 minutes' USING ERRCODE = '22023';
      END IF;
      UPDATE public.matches SET period = 'first_half', half_minutes = n, period_started_at = at,
        period_elapsed_seconds = 0, added_minutes = NULL, status = 'live' WHERE id = p_match;
    ELSIF m.period IN ('half_time', 'extra_break') THEN
      UPDATE public.matches SET period = CASE m.period WHEN 'half_time' THEN 'second_half' ELSE 'extra_second' END,
        period_started_at = at, period_elapsed_seconds = 0, added_minutes = NULL, status = 'live' WHERE id = p_match;
    ELSE
      RAISE EXCEPTION 'There is no period to start now' USING ERRCODE = '22023';
    END IF;

  WHEN 'pause' THEN
    IF NOT playing OR m.period_started_at IS NULL THEN
      RAISE EXCEPTION 'The clock is not running' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET period_started_at = NULL, period_elapsed_seconds = elapsed WHERE id = p_match;

  WHEN 'resume' THEN
    IF NOT playing OR m.period_started_at IS NOT NULL THEN
      RAISE EXCEPTION 'The clock is not paused' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET period_started_at = at, status = 'live' WHERE id = p_match;

  WHEN 'set_clock' THEN
    n := (p_args->>'seconds')::integer;
    IF NOT playing THEN
      RAISE EXCEPTION 'The clock can be corrected only during a period' USING ERRCODE = '22023';
    END IF;
    IF n IS NULL OR n < 0 OR n >= 36000 THEN
      RAISE EXCEPTION 'Enter the seconds played in this period' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET period_elapsed_seconds = n,
      period_started_at = CASE WHEN m.period_started_at IS NULL THEN NULL ELSE at END WHERE id = p_match;

  WHEN 'end' THEN
    IF NOT playing THEN
      RAISE EXCEPTION 'There is no period to end now' USING ERRCODE = '22023';
    END IF;
    IF m.period = 'first_half' AND NOT EXISTS (SELECT 1 FROM public.match_events e
         WHERE e.match_id = p_match AND e.kind = 'half_time' AND e.voided_at IS NULL) THEN
      mins := public.clock_minute(m.period, m.half_minutes, m.extra_half_minutes, elapsed);
      INSERT INTO public.match_events (id, match_id, team_id, kind, minute, added_minute)
        VALUES (gen_random_uuid(), p_match, NULL, 'half_time', mins[1], mins[2]);
    END IF;
    UPDATE public.matches SET period_started_at = NULL, period_elapsed_seconds = elapsed, added_minutes = NULL,
      period = CASE m.period
        WHEN 'first_half' THEN 'half_time'
        WHEN 'extra_first' THEN 'extra_break'
        WHEN 'extra_second' THEN CASE WHEN level AND m.after_level = 'extra_time_then_penalties' THEN 'penalties'
                                      ELSE 'full_time_pending' END
        ELSE 'full_time_pending' END
      WHERE id = p_match;

  WHEN 'choose' THEN
    choice := p_args->>'choice';
    IF m.period <> 'full_time_pending' THEN
      RAISE EXCEPTION 'Extra time or penalties are chosen at full time' USING ERRCODE = '22023';
    END IF;
    IF NOT level THEN
      RAISE EXCEPTION 'The score is not level; finish the match instead' USING ERRCODE = '23514';
    END IF;
    IF choice IN ('extra_time', 'extra_time_then_penalties') THEN
      IF m.after_level IN ('extra_time', 'extra_time_then_penalties') THEN
        RAISE EXCEPTION 'Extra time was already played; go to penalties or finish' USING ERRCODE = '23514';
      END IF;
      n := coalesce((p_args->>'extra_half_minutes')::integer, m.extra_half_minutes, 15);
      IF n NOT BETWEEN 1 AND 30 THEN
        RAISE EXCEPTION 'A half of extra time is from 1 to 30 minutes' USING ERRCODE = '22023';
      END IF;
      UPDATE public.matches SET period = 'extra_first', extra_half_minutes = n, after_level = choice,
        period_started_at = NULL, period_elapsed_seconds = 0, added_minutes = NULL WHERE id = p_match;
    ELSIF choice = 'penalties' THEN
      UPDATE public.matches SET period = 'penalties', after_level = coalesce(m.after_level, 'penalties'),
        period_started_at = NULL WHERE id = p_match;
    ELSE
      RAISE EXCEPTION 'Choose extra_time, extra_time_then_penalties or penalties' USING ERRCODE = '22023';
    END IF;

  WHEN 'added' THEN
    n := (p_args->>'minutes')::integer;
    IF NOT playing THEN
      RAISE EXCEPTION 'Added time is announced during a period' USING ERRCODE = '22023';
    END IF;
    IF n IS NOT NULL AND n NOT BETWEEN 0 AND 30 THEN
      RAISE EXCEPTION 'Added time is from 0 to 30 minutes' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET added_minutes = n WHERE id = p_match;

  WHEN 'half_minutes' THEN
    n := (p_args->>'minutes')::integer;
    IF n IS NULL OR n NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'A half is from 1 to 60 minutes' USING ERRCODE = '22023';
    END IF;
    UPDATE public.matches SET half_minutes = n WHERE id = p_match;

  ELSE
    RAISE EXCEPTION 'Unknown clock action %', p_action USING ERRCODE = '22023';
  END CASE;
END;
$$;
-- Restore the first recorded kick-off where possible. Unknown old clocks require a scorer's review.
WITH evidence AS (
  SELECT m.id, min((a.changes #>> '{period_started_at,to}')::timestamptz) AS kicked_off
  FROM public.matches m
  LEFT JOIN public.audit_log a ON a.table_name = 'matches' AND a.record_id = m.id::text
    AND a.changes #>> '{period,to}' = 'first_half'
  WHERE m.status = 'live'
  GROUP BY m.id
)
UPDATE public.matches m
SET live_deadline_at = coalesce(e.kicked_off + interval '150 minutes',
      least(m.date + interval '150 minutes', statement_timestamp()))
FROM evidence e WHERE e.id = m.id;

CREATE FUNCTION public.expire_match_clocks()
RETURNS integer LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.matches SET status = 'awaiting_result'
  WHERE status = 'live' AND live_deadline_at <= statement_timestamp();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$$;
REVOKE ALL ON FUNCTION public.expire_match_clocks() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_match_clocks() TO service_role;
